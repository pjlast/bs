#!/usr/bin/env python3
"""Automated real-repository mutation-testing recall harness for `bs`.

Copies target JavaScript repositories into a non-destructive scratch directory,
runs a baseline `bs check --format json`, applies single-site categorized
mutations (M1-M8) with deterministic sampling, filters syntax-invalid mutants,
measures Tier-1 recall, and classifies every survived mutant via `bs explain`.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import queue
import random
import re
import shutil
import subprocess
import sys
import tempfile
import time
from collections import Counter, defaultdict
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

CATEGORIES: Tuple[str, ...] = (
    "M1_null_deref",
    "M2_missing_method",
    "M3_cross_module_bad_arg",
    "M4_return_null_pollution",
    "M5_not_callable",
    "M6_not_constructor",
    "M7_operator_crash",
    "M8_const_tdz_throw",
)

RECALL_FLOORS: Dict[str, float] = {
    "M1_null_deref": 80.0,
    "M2_missing_method": 80.0,
    "M3_cross_module_bad_arg": 80.0,
    "M4_return_null_pollution": 80.0,
    "M5_not_callable": 80.0,
    "M6_not_constructor": 80.0,
    "M7_operator_crash": 80.0,
    "M8_const_tdz_throw": 80.0,
}
OVERALL_FLOOR: float = 85.0

REPO_CANDIDATES: Dict[str, Tuple[str, ...]] = {
    "acorn": (".cache/corpora/acorn/acorn/src",),
    "express": (".cache/corpora/express/lib",),
    "axios": (".cache/corpora/axios/lib",),
    "fastify": (".cache/corpora/fastify/lib",),
    "three-js": ("/tmp/three.js/src", ".cache/corpora/three-full/src"),
    "prettier": (".cache/corpora/prettier/src",),
    "webpack": (".cache/corpora/webpack/lib",),
}

SKIP_DIR_NAMES = {"node_modules", ".git", "dist", "build", "test", "tests", "__tests__"}

PARSE_ERROR_MSG_MARKERS = (
    "expected ",
    "unexpected token",
    "unterminated ",
    "invalid syntax",
    "missing ",
)

# Regex patterns for candidate discovery
FUNC_DECL_RE = re.compile(
    r"^(?P<indent>[ \t]*)(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s*\*?\s*"
    r"(?P<name>[A-Za-z_$][A-Za-z0-9_$]*)?\s*\([^)]*\)\s*\{\s*$"
)
METHOD_DEF_RE = re.compile(
    r"^(?P<indent>[ \t]*)(?:static\s+|async\s+|get\s+|set\s+)*"
    r"(?P<name>[A-Za-z_$][A-Za-z0-9_$]*)\s*\([^)]*\)\s*\{\s*$"
)
ARROW_BLOCK_RE = re.compile(
    r"^(?P<indent>[ \t]*)(?:export\s+)?(?:const|let|var)\s+"
    r"(?P<name>[A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>\s*\{\s*$"
)
NULL_GUARD_RE = re.compile(
    r"^(?P<indent>[ \t]*)if\s*\(\s*"
    r"(?:!(?P<v1>[A-Za-z_$][A-Za-z0-9_$]*)"
    r"|(?P<v2>[A-Za-z_$][A-Za-z0-9_$]*)\s*(?:===?|==)\s*(?:null|undefined)"
    r"|(?:null|undefined)\s*(?:===?|==)\s*(?P<v3>[A-Za-z_$][A-Za-z0-9_$]*))"
    r"\s*\)\s*(?:return(?:\s+[^;\n]+)?;?|continue;?)\s*$"
)
CONST_SIMPLE_RE = re.compile(
    r"^(?P<indent>[ \t]*)const\s+(?P<name>[A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?P<rhs>[^;\n]+);\s*$"
)
CONCRETE_LOCAL_RE = re.compile(
    r"^(?P<indent>[ \t]*)const\s+(?P<name>[A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*"
    r"(?P<rhs>(?:-?\d+(?:\.\d+)?|\"[^\"\\]*\"|'[^'\\]*'|\[[^\]]*\]|\{[^{}]*\}))\s*;\s*$"
)
CONST_OR_LET_SIMPLE_RE = re.compile(
    r"^(?P<indent>[ \t]*)(?:const|let)\s+(?P<name>[A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?P<rhs>[^;\n]+);\s*$"
)
IMPORT_NAMED_RE = re.compile(
    r"""^\s*import\s*\{(?P<names>[^}]+)\}\s*from\s*['"](?P<mod>\.\.?/[^'"]+)['"]""",
    re.MULTILINE,
)
CJS_REQUIRE_DESTR_RE = re.compile(
    r"""^\s*(?:const|let|var)\s*\{(?P<names>[^}]+)\}\s*=\s*require\(\s*['"](?P<mod>\.\.?/[^'"]+)['"]\s*\)""",
    re.MULTILINE,
)
CJS_REQUIRE_DEFAULT_RE = re.compile(
    r"""^\s*(?:const|let|var)\s+(?P<name>[A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*require\(\s*['"](?P<mod>\.\.?/[^'"]+)['"]\s*\)""",
    re.MULTILINE,
)
RETURN_EXPR_RE = re.compile(
    r"^(?P<indent>[ \t]*)return\s+(?P<expr>[^;\n]+);\s*$"
)
NOT_A_METHOD = {
    "if",
    "for",
    "while",
    "switch",
    "catch",
    "with",
    "return",
    "function",
    "else",
}


@dataclass
class MutationCandidate:
    repo: str
    category: str
    sub_kind: str
    rel_path: str
    line: int  # 1-based line for `bs explain`
    col: int  # 1-based col for `bs explain`
    description: str
    new_source: str
    original_line: str = ""


@dataclass
class MutantResult:
    repo: str
    category: str
    sub_kind: str
    rel_path: str
    line: int
    col: int
    description: str
    status: str  # CAUGHT | SURVIVED | INVALID_SYNTAX | TRAP
    baseline_errors: int
    mutated_errors: int
    delta_errors: int
    explain_bucket: Optional[str] = None
    explain_excerpt: Optional[str] = None
    new_error_messages: List[str] = field(default_factory=list)


@dataclass
class RepoBaseline:
    repo: str
    source_dir: Path
    error_count: int
    parse_errors_by_file: Dict[str, int]
    errors_by_file: Dict[str, int]
    elapsed_s: float


def get_git_common_root() -> Optional[Path]:
    """Return the main repository root when running inside a git worktree."""
    try:
        proc = subprocess.run(
            ["git", "rev-parse", "--git-common-dir"],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode == 0:
            git_dir = proc.stdout.strip()
            if git_dir:
                return Path(git_dir).resolve().parent
    except OSError:
        pass
    return None


def resolve_repo_path(repo_name: str, git_common_root: Optional[Path]) -> Optional[Path]:
    """Resolve a named corpus repository path, checking worktree and main root."""
    candidates = REPO_CANDIDATES.get(repo_name)
    if not candidates:
        p = Path(repo_name)
        return p.resolve() if p.exists() else None
    roots = [Path.cwd()]
    if git_common_root and git_common_root != Path.cwd():
        roots.append(git_common_root)
    for cand in candidates:
        p = Path(cand)
        if p.is_absolute():
            if p.exists():
                return p.resolve()
        else:
            for r in roots:
                full = r / cand
                if full.exists():
                    return full.resolve()
    return None


def build_bs_binary(output_path: Path) -> None:
    """Build a release `bs` binary via `blood build --release app/bs -o <out>`."""
    cmd = ["blood", "build", "--release", "app/bs", "-o", str(output_path)]
    print(f"[build] {' '.join(cmd)}", file=sys.stderr)
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        sys.stderr.write(proc.stdout)
        sys.stderr.write(proc.stderr)
        raise RuntimeError(f"Failed to build release bs binary (exit {proc.returncode})")


def is_parse_error_diag(diag: dict) -> bool:
    code = diag.get("code")
    if code == "parse_error":
        return True
    if code is None and diag.get("severity") == "error":
        msg = str(diag.get("message", "")).lower()
        return any(marker in msg for marker in PARSE_ERROR_MSG_MARKERS)
    return False


def run_bs_check(
    bs_bin: Path, target_dir: Path, timeout_s: int = 120
) -> Tuple[int, List[dict], str, str, bool]:
    """Run `bs check --format json <target_dir>`.

    Returns (returncode, diagnostics_list, stdout, stderr, has_trap).
    """
    cmd = [str(bs_bin), "check", "--format", "json", str(target_dir)]
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout_s,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        return (124, [], str(exc.stdout or ""), str(exc.stderr or ""), False)

    combined = f"{proc.stdout}\n{proc.stderr}"
    has_trap = "blood trap:" in combined
    diags: List[dict] = []
    if proc.stdout.strip():
        try:
            parsed = json.loads(proc.stdout)
            if isinstance(parsed, list):
                diags = parsed
        except json.JSONDecodeError:
            # Keep diags empty; caller checks returncode/has_trap.
            pass
    return (proc.returncode, diags, proc.stdout, proc.stderr, has_trap)


def run_bs_explain(
    bs_bin: Path, file_path: Path, line: int, col: int, timeout_s: int = 60
) -> str:
    """Run `bs explain <file>:<line>:<col>` and return stdout."""
    loc = f"{file_path}:{line}:{col}"
    cmd = [str(bs_bin), "explain", loc]
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout_s,
            check=False,
        )
        return proc.stdout + (f"\n[stderr] {proc.stderr}" if proc.stderr.strip() else "")
    except subprocess.TimeoutExpired:
        return "[explain timeout]"


def classify_explain_output(explain_text: str, source_line: str) -> str:
    """Classify why a valid mutant survived into one of 6 root-cause buckets."""
    if "\ntruncations:" in explain_text:
        body, footer = explain_text.split("\ntruncations:", 1)
    else:
        body, footer = explain_text, ""

    # 1. Explicit BudgetTruncated tag on target bounds
    if "[tag=BudgetTruncated]" in body:
        return "BUDGET_TRUNCATED"

    # 2. UNRESOLVED_IMPORT
    if "[tag=UnresolvedImport]" in body:
        return "UNRESOLVED_IMPORT"

    # 3. DYNAMIC_RUNTIME (explicit runtime dynamic origin tag)
    if "[tag=RuntimeDynamic]" in body:
        return "DYNAMIC_RUNTIME"

    # 3b. TRUNCATED when `bs explain` reports non-zero truncations and the type/callee is dynamic.
    m_trunc_total = re.search(r"truncations:\s*total=(\d+)", explain_text)
    if m_trunc_total and int(m_trunc_total.group(1)) > 0 and "dynamic" in body.lower():
        return "TRUNCATED"

    # 4. BUDGET_TRUNCATED only when target itself is unknown/dynamic without
    #    RuntimeDynamic/UnresolvedImport AND truncation counters fired.
    if "positive: unknown" in body or "positive: dynamic" in body:
        for metric in ("deferred_cap=", "constrain_calls="):
            m = re.search(rf"{re.escape(metric)}(\d+)", footer)
            if m and int(m.group(1)) > 0:
                return "BUDGET_TRUNCATED"

    # 5. DYNAMIC_RUNTIME (fallback when positive type is dynamic)
    if "positive: dynamic" in body:
        return "DYNAMIC_RUNTIME"

    # 6. OPEN_OBJECT_OR_CLASS
    if "open=true" in body:
        return "OPEN_OBJECT_OR_CLASS"

    # 7. UNCALLED_OR_UNKNOWN
    if "positive: unknown" in body or re.search(r"\blower=0\b", body):
        return "UNCALLED_OR_UNKNOWN"

    # 8. ANALYZER_FALSE_NEGATIVE
    return "ANALYZER_FALSE_NEGATIVE"


def _strip_js_comments_and_strings(line: str, in_block_comment: bool) -> Tuple[str, bool]:
    """Return a copy of `line` with comments and string contents masked, plus updated block-comment state."""
    out: List[str] = []
    i = 0
    n = len(line)
    in_str: Optional[str] = None
    while i < n:
        ch = line[i]
        nxt = line[i + 1] if i + 1 < n else ""
        if in_block_comment:
            if ch == "*" and nxt == "/":
                in_block_comment = False
                i += 2
                continue
            i += 1
            continue
        if in_str is not None:
            if ch == "\\" and i + 1 < n:
                i += 2
                continue
            if ch == in_str:
                in_str = None
            i += 1
            continue
        if ch == "/" and nxt == "/":
            break
        if ch == "/" and nxt == "*":
            in_block_comment = True
            i += 2
            continue
        if ch in ("'", '"', "`"):
            in_str = ch
            i += 1
            continue
        out.append(ch)
        i += 1
    return ("".join(out), in_block_comment)


def find_matching_brace_line(lines: Sequence[str], start_line: int) -> Optional[int]:
    """Given a line containing an opening `{`, return the 0-based line index of its matching `}`."""
    depth = 0
    saw_open = False
    in_block_comment = False
    for i in range(start_line, len(lines)):
        clean, in_block_comment = _strip_js_comments_and_strings(lines[i], in_block_comment)
        for ch in clean:
            if ch == "{":
                depth += 1
                saw_open = True
            elif ch == "}":
                depth -= 1
                if saw_open and depth == 0:
                    return i
    return None


@dataclass
class FunctionSpan:
    hdr_line: int
    end_line: int
    indent: str
    name: str
    is_func_decl: bool = False


def find_function_spans(lines: Sequence[str]) -> List[FunctionSpan]:
    """Return exact brace-matched FunctionSpan entries for function/arrow/method headers."""
    spans: List[FunctionSpan] = []
    for i, line in enumerate(lines):
        indent: Optional[str] = None
        name: Optional[str] = None
        is_func_decl = False
        m = FUNC_DECL_RE.match(line)
        if m:
            indent = m.group("indent")
            name = m.group("name") or "<anon>"
            is_func_decl = True
        else:
            m = ARROW_BLOCK_RE.match(line)
            if m:
                indent = m.group("indent")
                name = m.group("name")
            else:
                m = METHOD_DEF_RE.match(line)
                if m and m.group("name") not in NOT_A_METHOD:
                    indent = m.group("indent")
                    name = m.group("name")
        if indent is None or name is None:
            continue
        end_line = find_matching_brace_line(lines, i)
        if end_line is None or end_line <= i:
            continue
        spans.append(
            FunctionSpan(
                hdr_line=i,
                end_line=end_line,
                indent=indent,
                name=name,
                is_func_decl=is_func_decl,
            )
        )
    return spans


def resolve_relative_module(from_file: Path, spec: str) -> Optional[Path]:
    """Resolve a relative ESM/CJS specifier on disk."""
    base = (from_file.parent / spec).resolve()
    candidates = [
        base,
        Path(str(base) + ".js"),
        Path(str(base) + ".cjs"),
        Path(str(base) + ".mjs"),
        base / "index.js",
        base / "index.cjs",
    ]
    for c in candidates:
        if c.is_file():
            return c
    return None


def _find_target_fn_bad_arg(target_text: str, exported_name: Optional[str]) -> Optional[str]:
    """Inspect target module for `exported_name(p0, ...)` (or default export).

    Returns `"null"` if p0 is unconditionally dereferenced/destructured,
    `"42"` if p0 is unconditionally called or iterated with `for..of`, else None.
    """
    lines = target_text.splitlines(keepends=True)
    if exported_name is not None:
        esc = re.escape(exported_name)
        hdr_re = re.compile(
            rf"(?:export\s+)?(?:async\s+)?function\s*\*?\s*{esc}\s*\((?P<params>[^)]*)\)\s*\{{"
            rf"|(?:export\s+)?(?:const|let|var)\s+{esc}\s*=\s*(?:async\s*)?(?:function\s*\w*\s*)?\((?P<params2>[^)]*)\)\s*(?:=>\s*)?\{{"
            rf"|exports\.{esc}\s*=\s*(?:async\s*)?function\s*\w*\s*\((?P<params3>[^)]*)\)\s*\{{"
        )
    else:
        hdr_re = re.compile(
            r"(?:export\s+default|module\.exports\s*=)\s*(?:async\s+)?function\s*\w*\s*\((?P<params>[^)]*)\)\s*\{"
        )

    for i, line in enumerate(lines):
        m = hdr_re.search(line)
        if not m:
            continue
        params_raw = m.group("params") or m.groupdict().get("params2") or m.groupdict().get("params3") or ""
        params_raw = params_raw.strip()
        if not params_raw:
            continue
        # If first parameter is itself destructured `{ ... }`, passing `null` always crashes.
        if params_raw.startswith("{"):
            return "null"
        p0 = params_raw.split(",", 1)[0].strip()
        if "=" in p0 or p0.startswith("...") or p0.startswith("["):
            continue
        if not re.fullmatch(r"[A-Za-z_$][A-Za-z0-9_$]*", p0):
            continue
        end_i = find_matching_brace_line(lines, i)
        if end_i is None or end_i <= i:
            continue
        esc_p = re.escape(p0)
        guard_re = re.compile(rf"\b(?:if|while|switch)\b|\?|&&|\|\||(?<![=!<>])=(?!=)")
        prop_re = re.compile(rf"(?<!\?)\b{esc_p}\s*\.(?!\.)[A-Za-z_$]")
        destr_re = re.compile(rf"\{{\s*[^}}]*\}}\s*=\s*{esc_p}\b")
        call_re = re.compile(rf"(?<!new\s)\b{esc_p}\s*\(")
        for_of_re = re.compile(rf"\bfor\s*\([^)]*\bof\s+{esc_p}\b")

        in_block_comment = False
        # Inspect leading statements in the function body up to first guard mentioning p0.
        for j in range(i + 1, min(end_i, i + 15)):
            raw_line = lines[j]
            clean, in_block_comment = _strip_js_comments_and_strings(raw_line, in_block_comment)
            s = clean.strip()
            if not s:
                continue
            # If the line guards or defaults p0 before using it, bail out.
            if re.search(rf"\b{esc_p}\b", s) and guard_re.search(s):
                # Allow simple `const x = p0.prop;` / `const { a } = p0;` / `const x = p0(a);`
                if re.match(rf"^(?:const|let|var)\s+[^=]+=\s*(?!{esc_p}\s*(?:\|\||&&|\?))(?:{esc_p}\.[A-Za-z_$]|{esc_p}\s*\()", s):
                    pass
                elif destr_re.search(s):
                    return "null"
                else:
                    return None
            if destr_re.search(s):
                return "null"
            if prop_re.search(s) and f"{p0}?." not in raw_line:
                return "null"
            if for_of_re.search(s):
                return "42"
            if call_re.search(s):
                return "42"
            if re.search(rf"\b(?:if|while|switch|try|return)\b", s):
                if re.search(rf"\breturn\b", s):
                    # Return without matching above means p0 wasn't unconditionally derefed/called.
                    return None
                if re.search(rf"\b(?:if|while|switch|try)\b", s):
                    return None
    return None


def _find_direct_member_call(line: str, fn_name: str) -> Optional[Tuple[int, str]]:
    """Find `fn_name(...).prop` using balanced parenthesis scanning (skipping string literals)."""
    esc_fn = re.escape(fn_name)
    call_start_re = re.compile(rf"(?<![.\w$]){esc_fn}\s*\(")
    member_re = re.compile(r"\s*\.\s*[A-Za-z_$]\w*")
    n = len(line)
    for m in call_start_re.finditer(line):
        # Scan from the opening '(' until matching ')' at depth 0.
        i = m.end() - 1
        depth = 0
        in_str: Optional[str] = None
        while i < n:
            ch = line[i]
            if in_str is not None:
                if ch == "\\" and i + 1 < n:
                    i += 2
                    continue
                if ch == in_str:
                    in_str = None
                i += 1
                continue
            if ch in ("'", '"', "`"):
                in_str = ch
                i += 1
                continue
            if ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
                if depth == 0:
                    after = member_re.match(line, i + 1)
                    if after:
                        call_text = line[m.start() : after.end()].strip()
                        return (m.start(), call_text)
                    break
            i += 1
    return None


def _has_unguarded_consumer(
    lines: Sequence[str], fn: FunctionSpan
) -> Optional[Tuple[int, int, str]]:
    """Find an unguarded same-file dereference of `fn(...)`'s return value.

    Returns (0-based line_idx, 1-based col, description_snippet) or None.
    """
    esc_fn = re.escape(fn.name)
    assign_re = re.compile(
        rf"^\s*(?:const|let|var)\s+(?P<var>[A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?<![.\w$]){esc_fn}\s*\("
    )
    for i, line in enumerate(lines):
        if fn.hdr_line <= i <= fn.end_line:
            continue
        stripped = line.lstrip()
        if stripped.startswith(("//", "*", "/*", "function ", "export function ")):
            continue
        dm = _find_direct_member_call(line, fn.name)
        if dm is not None:
            return (i, dm[0] + 1, dm[1])
        am = assign_re.match(line)
        if am:
            var = am.group("var")
            esc_v = re.escape(var)
            deref_re = re.compile(rf"(?P<d>\b{esc_v}\.[A-Za-z_$][A-Za-z0-9_$]*)")
            guard_v_re = re.compile(
                rf"(?:\bif\s*\([^)]*\b{esc_v}\b|\b{esc_v}\s*\?\.|\b{esc_v}\s*(?:&&|\|\||[!=]==?|\?))"
            )
            for j in range(i + 1, min(len(lines), i + 7)):
                if fn.hdr_line <= j <= fn.end_line:
                    break
                l2 = lines[j]
                s2 = l2.lstrip()
                if s2.startswith(("//", "*", "/*")):
                    continue
                if guard_v_re.search(l2):
                    break
                vd = deref_re.search(l2)
                if vd:
                    return (j, vd.start("d") + 1, vd.group("d"))
    return None


def collect_js_files(root: Path) -> List[Path]:
    """Collect deterministic sorted list of `.js` files under `root`."""
    files: List[Path] = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIR_NAMES)
        for fn in sorted(filenames):
            if fn.endswith(".js") and not fn.endswith(".min.js"):
                files.append(Path(dirpath) / fn)
    return files


def find_function_body_entries(lines: Sequence[str]) -> List[Tuple[int, str, str]]:
    """Return list of (line_idx_0based_of_header, indent, func_name) for real function bodies."""
    entries: List[Tuple[int, str, str]] = []
    for i, line in enumerate(lines):
        m = FUNC_DECL_RE.match(line)
        if m:
            entries.append((i, m.group("indent"), m.group("name") or "<anon>"))
            continue
        m = ARROW_BLOCK_RE.match(line)
        if m:
            entries.append((i, m.group("indent"), m.group("name")))
            continue
        m = METHOD_DEF_RE.match(line)
        if m and m.group("name") not in NOT_A_METHOD:
            entries.append((i, m.group("indent"), m.group("name")))
    return entries


def replace_line_range(
    lines: Sequence[str], start: int, end: int, replacement: Sequence[str]
) -> str:
    """Replace lines[start:end] with replacement and rejoin preserving newlines."""
    out = list(lines[:start]) + list(replacement) + list(lines[end:])
    return "".join(out)


def first_nonspace_col(line: str) -> int:
    return len(line) - len(line.lstrip(" \t")) + 1


def _line_is_inside_try_catch(lines: Sequence[str], target_idx: int) -> bool:
    """Return True if `target_idx` lies inside a `try { ... } catch` block (where runtime TypeErrors are caught)."""
    in_bc = False
    try_depths: List[int] = []
    depth = 0
    pending_try = False
    for idx, raw in enumerate(lines):
        clean, in_bc = _strip_js_comments_and_strings(raw, in_bc)
        if idx == target_idx and try_depths:
            return True
        tokens = re.findall(r"\btry\b|\bcatch\b|[{}]", clean)
        for tok in tokens:
            if tok == "try":
                pending_try = True
            elif tok == "{":
                depth += 1
                if pending_try:
                    try_depths.append(depth)
                    pending_try = False
            elif tok == "}":
                while try_depths and try_depths[-1] == depth:
                    try_depths.pop()
                depth = max(0, depth - 1)
                pending_try = False
            else:
                pending_try = False
        if idx >= target_idx and not try_depths:
            return False
    return False


def discover_candidates_for_repo(
    repo_name: str, repo_dir: Path
) -> Dict[str, List[MutationCandidate]]:
    """Discover candidate single-site mutations for all 8 categories in `repo_dir`."""
    by_cat: Dict[str, List[MutationCandidate]] = {c: [] for c in CATEGORIES}
    js_files = collect_js_files(repo_dir)
    file_texts: Dict[Path, str] = {}
    for fp in js_files:
        try:
            file_texts[fp] = fp.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue

    op_crashes = (
        ('const __bs_in = "k" in 42;', "in_non_object"),
        ("for (const __bs_x of 42) {}", "for_of_non_iterable"),
        ("const __bs_sp = [...42];", "spread_non_iterable"),
        ("const __bs_bi = 1n + 42;", "bigint_number_mix"),
    )

    for fp in js_files:
        text = file_texts.get(fp)
        if not text:
            continue
        rel = str(fp.relative_to(repo_dir))
        lines = text.splitlines(keepends=True)
        if len(lines) < 3:
            continue
        func_entries = find_function_body_entries(lines)
        func_spans = find_function_spans(lines)

        # --- M1_null_deref ---
        # (a) seeded_null_deref / seeded_undef_deref / destruct_null_deref / null_callee_call
        # inside real function bodies (all provably guaranteed crashes!).
        for idx, (hdr_i, indent, fn_name) in enumerate(func_entries):
            body_indent = indent + "  "
            mode = idx % 4
            if mode == 0:
                stmt = f"{body_indent}const __bs_m = null; __bs_m.prop;\n"
                col = len(body_indent) + stmt.lstrip().find("__bs_m.prop") + 1
                sub = "seeded_null_deref"
                desc = f"seed null deref in `{fn_name}`"
            elif mode == 1:
                stmt = f"{body_indent}const __bs_u = undefined; __bs_u.prop;\n"
                col = len(body_indent) + stmt.lstrip().find("__bs_u.prop") + 1
                sub = "seeded_undef_deref"
                desc = f"seed undefined deref in `{fn_name}`"
            elif mode == 2:
                if (idx // 4) % 2 == 0:
                    stmt = f"{body_indent}const {{ __bs_a, __bs_b }} = null;\n"
                    col = len(body_indent) + stmt.lstrip().find("{") + 1
                else:
                    stmt = f"{body_indent}const {{}} = undefined;\n"
                    col = len(body_indent) + stmt.lstrip().find("{") + 1
                sub = "destruct_null_deref"
                desc = f"destructure null/undefined in `{fn_name}`"
            else:
                stmt = f"{body_indent}function __bs_deref(o) {{ return o.prop; }} __bs_deref(null);\n"
                col = len(body_indent) + stmt.lstrip().find("__bs_deref(null)") + 1
                sub = "null_callee_call"
                desc = f"pass null to deref helper in `{fn_name}`"
            mut_src = replace_line_range(lines, hdr_i + 1, hdr_i + 1, [stmt])
            by_cat["M1_null_deref"].append(
                MutationCandidate(
                    repo=repo_name,
                    category="M1_null_deref",
                    sub_kind=sub,
                    rel_path=rel,
                    line=hdr_i + 2,
                    col=max(1, col),
                    description=desc,
                    new_source=mut_src,
                    original_line=stmt.rstrip("\n"),
                )
            )

        # --- M4_return_null_pollution ---
        # Prepend `return null;` at the very start of an internal helper with exact brace span,
        # non-null return, and verified unguarded consumer dereference.
        for fn in func_spans:
            if not fn.is_func_decl or fn.name == "<anon>":
                continue
            has_non_null_return = False
            in_bc = False
            depth = 0
            for j in range(fn.hdr_line, fn.end_line + 1):
                clean, in_bc = _strip_js_comments_and_strings(lines[j], in_bc)
                if j > fn.hdr_line and depth == 1:
                    rm = RETURN_EXPR_RE.match(lines[j])
                    if rm:
                        expr = rm.group("expr").strip()
                        if expr not in ("null", "undefined"):
                            has_non_null_return = True
                            break
                for ch in clean:
                    if ch == "{":
                        depth += 1
                    elif ch == "}":
                        depth -= 1
            if not has_non_null_return:
                continue
            consumer = _has_unguarded_consumer(lines, fn)
            if consumer is None:
                continue
            cons_i, cons_col, cons_desc = consumer
            body_indent = fn.indent + "  "
            ins_line = f"{body_indent}return null;\n"
            mut_src_r = replace_line_range(lines, fn.hdr_line + 1, fn.hdr_line + 1, [ins_line])
            # Shift consumer line by +1 if it follows the inserted line.
            cons_line_1b = (cons_i + 2) if cons_i > fn.hdr_line else (cons_i + 1)
            by_cat["M4_return_null_pollution"].append(
                MutationCandidate(
                    repo=repo_name,
                    category="M4_return_null_pollution",
                    sub_kind="return_null_prefix",
                    rel_path=rel,
                    line=cons_line_1b,
                    col=max(1, cons_col),
                    description=f"prepend `return null;` in `{fn.name}` consumed at `{cons_desc}`",
                    new_source=mut_src_r,
                    original_line=lines[cons_i].rstrip("\n"),
                )
            )

        # --- M2_missing_method & M5_not_callable & M8_const_tdz_throw (const_reassign / tdz_read) ---
        for i, line in enumerate(lines):
            # Only inject after indented `const` bindings with concrete literals.
            cm = CONCRETE_LOCAL_RE.match(line)
            if cm and i > 0:
                indent = cm.group("indent")
                name = cm.group("name")
                rhs = cm.group("rhs").strip()
                if indent and not rhs.startswith("null"):
                    # M2: typo method call on concrete binding
                    call_stmt = f"{indent}{name}.__bs_nonexistent__();\n"
                    mut_src = replace_line_range(lines, i + 1, i + 1, [call_stmt])
                    by_cat["M2_missing_method"].append(
                        MutationCandidate(
                            repo=repo_name,
                            category="M2_missing_method",
                            sub_kind="local_missing_method",
                            rel_path=rel,
                            line=i + 2,
                            col=len(indent) + 1,
                            description=f"call missing method on `{name}` (= {rhs[:24]})",
                            new_source=mut_src,
                            original_line=call_stmt.rstrip("\n"),
                        )
                    )
                    # M5: call concrete non-callable local
                    m5_stmt = f"{indent}{name}();\n"
                    mut_src_m5 = replace_line_range(lines, i + 1, i + 1, [m5_stmt])
                    by_cat["M5_not_callable"].append(
                        MutationCandidate(
                            repo=repo_name,
                            category="M5_not_callable",
                            sub_kind="call_concrete_local",
                            rel_path=rel,
                            line=i + 2,
                            col=len(indent) + 1,
                            description=f"call non-callable `{name}` (= {rhs[:24]})",
                            new_source=mut_src_m5,
                            original_line=m5_stmt.rstrip("\n"),
                        )
                    )

            # M8: const reassignment
            const_m = CONST_SIMPLE_RE.match(line)
            if const_m and const_m.group("indent"):
                name = const_m.group("name")
                indent = const_m.group("indent")
                reassign = f"{indent}{name} = 1;\n"
                mut_src_c = replace_line_range(lines, i + 1, i + 1, [reassign])
                by_cat["M8_const_tdz_throw"].append(
                    MutationCandidate(
                        repo=repo_name,
                        category="M8_const_tdz_throw",
                        sub_kind="const_reassign",
                        rel_path=rel,
                        line=i + 2,
                        col=len(indent) + 1,
                        description=f"reassign const `{name}`",
                        new_source=mut_src_c,
                        original_line=reassign.rstrip("\n"),
                    )
                )

            # M8: tdz_read (read const/let immediately before its declaration inside a function body)
            cl_m = CONST_OR_LET_SIMPLE_RE.match(line)
            if cl_m and cl_m.group("indent"):
                name = cl_m.group("name")
                indent = cl_m.group("indent")
                tdz_stmt = f"{indent}const __bs_tdz = {name};\n"
                mut_src_t = replace_line_range(lines, i, i, [tdz_stmt])
                tdz_col = len(indent) + tdz_stmt.lstrip().find(name) + 1
                by_cat["M8_const_tdz_throw"].append(
                    MutationCandidate(
                        repo=repo_name,
                        category="M8_const_tdz_throw",
                        sub_kind="tdz_read",
                        rel_path=rel,
                        line=i + 1,
                        col=max(1, tdz_col),
                        description=f"TDZ read of `{name}` before declaration",
                        new_source=mut_src_t,
                        original_line=tdz_stmt.rstrip("\n"),
                    )
                )

        # M8: called_uncaught_throw at module top-level (genuinely uncaught entrypoint throw)
        suffix_fn = 'function __bs_fail(x) { if (x === 0) throw new RangeError("__bs_mut"); return x; }\n'
        suffix_call = "__bs_fail(0);\n"
        new_src_top = text + ("" if text.endswith("\n") else "\n") + suffix_fn + suffix_call
        top_lines = new_src_top.splitlines()
        by_cat["M8_const_tdz_throw"].append(
            MutationCandidate(
                repo=repo_name,
                category="M8_const_tdz_throw",
                sub_kind="called_uncaught_throw",
                rel_path=rel,
                line=len(top_lines),
                col=1,
                description="top-level called helper throwing RangeError",
                new_source=new_src_top,
                original_line=suffix_call.rstrip("\n"),
            )
        )

        # Fallback M2 / M5 / M6 / M7 inside real function bodies
        for idx, (hdr_i, indent, fn_name) in enumerate(func_entries):
            body_indent = indent + "  "

            # M2 literal fallback
            lit_m2 = (
                f'{body_indent}"__bs_s".__bs_nonexistent__();\n'
                if idx % 3 == 0
                else (
                    f"{body_indent}(123).__bs_nonexistent__();\n"
                    if idx % 3 == 1
                    else f"{body_indent}[].__bs_nonexistent__();\n"
                )
            )
            by_cat["M2_missing_method"].append(
                MutationCandidate(
                    repo=repo_name,
                    category="M2_missing_method",
                    sub_kind="literal_missing_method",
                    rel_path=rel,
                    line=hdr_i + 2,
                    col=len(body_indent) + 1,
                    description=f"call missing method on literal in `{fn_name}`",
                    new_source=replace_line_range(lines, hdr_i + 1, hdr_i + 1, [lit_m2]),
                    original_line=lit_m2.rstrip("\n"),
                )
            )

            # M5 literal fallback
            m5_lit = f"{body_indent}const __bs_num = 42; __bs_num();\n"
            by_cat["M5_not_callable"].append(
                MutationCandidate(
                    repo=repo_name,
                    category="M5_not_callable",
                    sub_kind="call_number_literal",
                    rel_path=rel,
                    line=hdr_i + 2,
                    col=len(body_indent) + m5_lit.lstrip().find("__bs_num()") + 1,
                    description=f"call number binding in `{fn_name}`",
                    new_source=replace_line_range(lines, hdr_i + 1, hdr_i + 1, [m5_lit]),
                    original_line=m5_lit.rstrip("\n"),
                )
            )

            # M6 not constructor
            m6_forms = (
                ("new (() => 1)();", "new_arrow"),
                ("new Symbol();", "new_symbol"),
                ("new (42)();", "new_number"),
            )
            m6_code, m6_sub = m6_forms[idx % len(m6_forms)]
            m6_stmt = f"{body_indent}{m6_code}\n"
            by_cat["M6_not_constructor"].append(
                MutationCandidate(
                    repo=repo_name,
                    category="M6_not_constructor",
                    sub_kind=m6_sub,
                    rel_path=rel,
                    line=hdr_i + 2,
                    col=len(body_indent) + 1,
                    description=f"`{m6_code}` in `{fn_name}`",
                    new_source=replace_line_range(lines, hdr_i + 1, hdr_i + 1, [m6_stmt]),
                    original_line=m6_stmt.rstrip("\n"),
                )
            )

            # M7 operator crash
            op_code, op_sub = op_crashes[idx % len(op_crashes)]
            m7_stmt = f"{body_indent}{op_code}\n"
            by_cat["M7_operator_crash"].append(
                MutationCandidate(
                    repo=repo_name,
                    category="M7_operator_crash",
                    sub_kind=op_sub,
                    rel_path=rel,
                    line=hdr_i + 2,
                    col=len(body_indent) + 1,
                    description=f"`{op_code}` in `{fn_name}`",
                    new_source=replace_line_range(lines, hdr_i + 1, hdr_i + 1, [m7_stmt]),
                    original_line=m7_stmt.rstrip("\n"),
                )
            )

        # --- M3_cross_module_bad_arg ---
        # Collect (local_name, exported_name_or_None_for_default, mod_spec) for both ESM and CJS.
        imported_fns: List[Tuple[str, Optional[str], str]] = []
        for im in IMPORT_NAMED_RE.finditer(text):
            mod_spec = im.group("mod")
            for raw_item in im.group("names").split(","):
                item = raw_item.strip()
                if not item or item.startswith("type "):
                    continue
                if " as " in item:
                    exported, local = (p.strip() for p in item.split(" as ", 1))
                else:
                    exported, local = item, item
                if re.fullmatch(r"[A-Za-z_$][A-Za-z0-9_$]*", local):
                    imported_fns.append((local, exported, mod_spec))
        for im in CJS_REQUIRE_DESTR_RE.finditer(text):
            mod_spec = im.group("mod")
            for raw_item in im.group("names").split(","):
                item = raw_item.strip()
                if not item:
                    continue
                if ":" in item:
                    exported, local = (p.strip() for p in item.split(":", 1))
                else:
                    exported, local = item, item
                if re.fullmatch(r"[A-Za-z_$][A-Za-z0-9_$]*", local):
                    imported_fns.append((local, exported, mod_spec))
        for im in CJS_REQUIRE_DEFAULT_RE.finditer(text):
            mod_spec = im.group("mod")
            local = im.group("name").strip()
            if re.fullmatch(r"[A-Za-z_$][A-Za-z0-9_$]*", local):
                imported_fns.append((local, None, mod_spec))

        if imported_fns:
            for local, exported, mod_spec in imported_fns:
                target_fp = resolve_relative_module(fp, mod_spec)
                if target_fp is None:
                    continue
                target_text = file_texts.get(target_fp)
                if target_text is None:
                    try:
                        target_text = target_fp.read_text(encoding="utf-8", errors="ignore")
                        file_texts[target_fp] = target_text
                    except OSError:
                        continue
                bad_arg = _find_target_fn_bad_arg(target_text, exported)
                if bad_arg is None:
                    continue
                call_pat = re.compile(rf"(?P<call>\b{re.escape(local)}\(\s*(?P<arg>[^,)\n]+))")
                for i, line in enumerate(lines):
                    stripped = line.lstrip()
                    if stripped.startswith(("import ", "export ", "//", "*", "/*", "if (false", "if (0)")):
                        continue
                    cm = call_pat.search(line)
                    if not cm:
                        continue
                    if cm.group("arg").strip() == bad_arg:
                        continue
                    if _line_is_inside_try_catch(lines, i):
                        continue
                    new_line = (
                        line[: cm.start("arg")] + bad_arg + line[cm.end("arg") :]
                    )
                    mut_src = replace_line_range(lines, i, i + 1, [new_line])
                    by_cat["M3_cross_module_bad_arg"].append(
                        MutationCandidate(
                            repo=repo_name,
                            category="M3_cross_module_bad_arg",
                            sub_kind=f"bad_arg_{bad_arg}",
                            rel_path=rel,
                            line=i + 1,
                            col=cm.start("call") + 1,
                            description=f"pass `{bad_arg}` to imported `{local}` ({mod_spec})",
                            new_source=mut_src,
                            original_line=new_line.rstrip("\n"),
                        )
                    )
                    break  # One call site per imported function per file keeps diversity high.

    return by_cat


def sample_candidates(
    all_by_cat: Dict[str, List[MutationCandidate]],
    max_per_cat: int,
    seed: int,
) -> List[MutationCandidate]:
    """Deterministically sample up to `max_per_cat` candidates per category.

    Prefers real structural sub-kinds (e.g. `guard_removed` in M1, `local_missing_method`
    in M2, `const_reassign` in M8) alongside seeded forms so reports surface both.
    """
    rng = random.Random(seed)
    selected: List[MutationCandidate] = []
    preferred_sub_kinds: Dict[str, Tuple[str, ...]] = {
        "M1_null_deref": (
            "seeded_null_deref",
            "seeded_undef_deref",
            "destruct_null_deref",
            "null_callee_call",
        ),
        "M2_missing_method": ("local_missing_method", "literal_missing_method"),
        "M5_not_callable": ("call_concrete_local", "call_number_literal"),
        "M8_const_tdz_throw": ("const_reassign", "tdz_read", "called_uncaught_throw"),
    }

    for cat in CATEGORIES:
        pool = list(all_by_cat.get(cat, []))
        if not pool:
            continue
        # Group by repo, shuffle each (category, repo) bucket, and round-robin across repos
        # so large repos cannot crowd out smaller ones.
        by_repo: Dict[str, List[MutationCandidate]] = defaultdict(list)
        for c in pool:
            by_repo[c.repo].append(c)
        repo_names = sorted(by_repo.keys())
        rng.shuffle(repo_names)
        for rname in repo_names:
            rng.shuffle(by_repo[rname])
        rr_pool: List[MutationCandidate] = []
        max_len = max((len(by_repo[r]) for r in repo_names), default=0)
        for idx in range(max_len):
            for rname in repo_names:
                bucket = by_repo[rname]
                if idx < len(bucket):
                    rr_pool.append(bucket[idx])

        prefs = preferred_sub_kinds.get(cat)
        if prefs and max_per_cat >= len(prefs):
            chosen: List[MutationCandidate] = []
            used_ids = set()
            repo_counts: Counter[str] = Counter()
            # First pass: round-robin across preferred sub-kinds, balancing repos.
            buckets: Dict[str, List[MutationCandidate]] = defaultdict(list)
            for c in rr_pool:
                buckets[c.sub_kind].append(c)
            per_bucket = max(1, max_per_cat // len(prefs))
            for sk in prefs:
                sk_pool = buckets.get(sk, [])
                picked_sk = 0
                while picked_sk < per_bucket and len(chosen) < max_per_cat:
                    best_c: Optional[MutationCandidate] = None
                    best_count = 10**9
                    for c in sk_pool:
                        if id(c) in used_ids:
                            continue
                        cnt = repo_counts[c.repo]
                        if cnt < best_count:
                            best_count = cnt
                            best_c = c
                            if cnt == 0:
                                break
                    if best_c is None:
                        break
                    chosen.append(best_c)
                    used_ids.add(id(best_c))
                    repo_counts[best_c.repo] += 1
                    picked_sk += 1
            # Fill remaining slots from round-robin repo-interleaved pool.
            for c in rr_pool:
                if len(chosen) >= max_per_cat:
                    break
                if id(c) not in used_ids:
                    chosen.append(c)
                    used_ids.add(id(c))
                    repo_counts[c.repo] += 1
            selected.extend(chosen)
        else:
            selected.extend(rr_pool[:max_per_cat])
    return selected


def run_repo_baseline(bs_bin: Path, repo_name: str, scratch_dir: Path) -> RepoBaseline:
    t0 = time.monotonic()
    rc, diags, stdout, stderr, has_trap = run_bs_check(bs_bin, scratch_dir)
    elapsed = time.monotonic() - t0
    if has_trap:
        raise RuntimeError(
            f"BLOOD TRAP during baseline check of `{repo_name}`:\n{stderr}\n{stdout}"
        )
    if rc not in (0, 1):
        raise RuntimeError(
            f"Unexpected exit code {rc} during baseline check of `{repo_name}`:\n{stderr}\n{stdout}"
        )
    err_count = 0
    parse_by_file: Dict[str, int] = defaultdict(int)
    err_by_file: Dict[str, int] = defaultdict(int)
    for d in diags:
        f = str(d.get("file", ""))
        if d.get("severity") == "error":
            err_count += 1
            err_by_file[f] += 1
            if is_parse_error_diag(d):
                parse_by_file[f] += 1
    return RepoBaseline(
        repo=repo_name,
        source_dir=scratch_dir,
        error_count=err_count,
        parse_errors_by_file=dict(parse_by_file),
        errors_by_file=dict(err_by_file),
        elapsed_s=elapsed,
    )


def evaluate_mutant(
    bs_bin: Path,
    worker_dir: Path,
    baseline: RepoBaseline,
    cand: MutationCandidate,
) -> MutantResult:
    """Apply a single mutant to `worker_dir`, check it, explain if survived, restore."""
    target_file = worker_dir / cand.rel_path
    orig_bytes = target_file.read_bytes()
    try:
        target_file.write_text(cand.new_source, encoding="utf-8")
        rc, diags, stdout, stderr, has_trap = run_bs_check(bs_bin, worker_dir)
        if has_trap or rc not in (0, 1):
            return MutantResult(
                repo=cand.repo,
                category=cand.category,
                sub_kind=cand.sub_kind,
                rel_path=cand.rel_path,
                line=cand.line,
                col=cand.col,
                description=cand.description,
                status="TRAP",
                baseline_errors=baseline.error_count,
                mutated_errors=-1,
                delta_errors=0,
                explain_excerpt=(stderr or stdout)[:300].strip(),
            )

        target_str = str(target_file)
        base_target_str = str(baseline.source_dir / cand.rel_path)
        base_parse = baseline.parse_errors_by_file.get(base_target_str, 0)
        mut_parse = 0
        mut_errors = 0
        new_msgs: List[str] = []
        for d in diags:
            if d.get("severity") != "error":
                continue
            mut_errors += 1
            df = str(d.get("file", ""))
            if df == target_str and is_parse_error_diag(d):
                mut_parse += 1
            if df == target_str:
                msg = str(d.get("message", ""))
                if msg:
                    new_msgs.append(f"{d.get('code') or 'error'}: {msg}")

        if mut_parse > base_parse:
            return MutantResult(
                repo=cand.repo,
                category=cand.category,
                sub_kind=cand.sub_kind,
                rel_path=cand.rel_path,
                line=cand.line,
                col=cand.col,
                description=cand.description,
                status="INVALID_SYNTAX",
                baseline_errors=baseline.error_count,
                mutated_errors=mut_errors,
                delta_errors=mut_errors - baseline.error_count,
            )

        delta = mut_errors - baseline.error_count
        if delta > 0:
            return MutantResult(
                repo=cand.repo,
                category=cand.category,
                sub_kind=cand.sub_kind,
                rel_path=cand.rel_path,
                line=cand.line,
                col=cand.col,
                description=cand.description,
                status="CAUGHT",
                baseline_errors=baseline.error_count,
                mutated_errors=mut_errors,
                delta_errors=delta,
                new_error_messages=new_msgs[:3],
            )

        explain_out = run_bs_explain(bs_bin, target_file, cand.line, cand.col)
        bucket = classify_explain_output(explain_out, cand.original_line)
        excerpt = " | ".join(
            ln.strip() for ln in explain_out.splitlines()[:8] if ln.strip()
        )[:220]
        return MutantResult(
            repo=cand.repo,
            category=cand.category,
            sub_kind=cand.sub_kind,
            rel_path=cand.rel_path,
            line=cand.line,
            col=cand.col,
            description=cand.description,
            status="SURVIVED",
            baseline_errors=baseline.error_count,
            mutated_errors=mut_errors,
            delta_errors=delta,
            explain_bucket=bucket,
            explain_excerpt=excerpt,
        )
    finally:
        target_file.write_bytes(orig_bytes)


def print_scorecard(
    results: Sequence[MutantResult],
    baselines: Sequence[RepoBaseline],
    elapsed_s: float,
) -> Tuple[float, Dict[str, float], int, int]:
    """Print Markdown recall scorecard and return (overall_pct, cat_pcts, traps, false_negs)."""
    by_cat: Dict[str, List[MutantResult]] = defaultdict(list)
    by_repo: Dict[str, List[MutantResult]] = defaultdict(list)
    for r in results:
        by_cat[r.category].append(r)
        by_repo[r.repo].append(r)

    print("\n## Mutation Recall Scorecard\n")
    print("| Category | Tested | Caught | Survived | Recall % | Top Survival Reasons |")
    print("| :--- | ---: | ---: | ---: | ---: | :--- |")

    total_tested = 0
    total_caught = 0
    total_invalid = 0
    total_traps = 0
    total_fn = 0
    cat_pcts: Dict[str, float] = {}

    for cat in CATEGORIES:
        rows = by_cat.get(cat, [])
        invalid = sum(1 for r in rows if r.status == "INVALID_SYNTAX")
        traps = sum(1 for r in rows if r.status == "TRAP")
        caught = sum(1 for r in rows if r.status == "CAUGHT")
        survived_rows = [r for r in rows if r.status == "SURVIVED"]
        survived = len(survived_rows)
        tested = caught + survived
        total_tested += tested
        total_caught += caught
        total_invalid += invalid
        total_traps += traps
        total_fn += sum(
            1 for r in survived_rows if r.explain_bucket == "ANALYZER_FALSE_NEGATIVE"
        )
        pct = (100.0 * caught / tested) if tested > 0 else 100.0
        cat_pcts[cat] = pct
        reasons = Counter(r.explain_bucket or "UNKNOWN" for r in survived_rows)
        reason_str = ", ".join(f"{k}={v}" for k, v in reasons.most_common(3)) or "-"
        pct_str = f"{pct:.1f}%" if tested > 0 else "N/A"
        print(f"| `{cat}` | {tested} | {caught} | {survived} | {pct_str} | {reason_str} |")

    overall_pct = (100.0 * total_caught / total_tested) if total_tested > 0 else 100.0
    print(
        f"\n**Overall Recall:** {total_caught}/{total_tested} (**{overall_pct:.1f}%**) | "
        f"`INVALID_SYNTAX`: {total_invalid} | `TRAP`: {total_traps} | "
        f"`ANALYZER_FALSE_NEGATIVE`: {total_fn} | Elapsed: {elapsed_s:.1f}s\n"
    )

    print("### Per-Repo Summary\n")
    print("| Repo | Baseline Errors | Tested | Caught | Survived | Recall % |")
    print("| :--- | ---: | ---: | ---: | ---: | ---: |")
    for b in baselines:
        rows = by_repo.get(b.repo, [])
        caught = sum(1 for r in rows if r.status == "CAUGHT")
        survived = sum(1 for r in rows if r.status == "SURVIVED")
        tested = caught + survived
        pct_str = f"{(100.0 * caught / tested):.1f}%" if tested > 0 else "N/A"
        print(
            f"| `{b.repo}` | {b.error_count} | {tested} | {caught} | {survived} | {pct_str} |"
        )

    survived_all = [r for r in results if r.status == "SURVIVED"]
    if survived_all:
        print("\n### Survived Mutants (up to 10)\n")
        for r in survived_all[:10]:
            print(
                f"- `{r.repo}/{r.rel_path}:{r.line}:{r.col}` "
                f"[`{r.category}` / `{r.sub_kind}`] -> **{r.explain_bucket}** "
                f"({r.description})"
            )

    traps_all = [r for r in results if r.status == "TRAP"]
    if traps_all:
        print("\n### Traps / Unexpected Failures\n")
        for r in traps_all[:10]:
            print(
                f"- `{r.repo}/{r.rel_path}:{r.line}` [{r.category}]: {r.explain_excerpt}"
            )

    return overall_pct, cat_pcts, total_traps, total_fn


def check_floors(
    overall_pct: float,
    cat_pcts: Dict[str, float],
    results: Sequence[MutantResult],
    traps: int,
    false_negs: int,
) -> List[str]:
    failures: List[str] = []
    if traps > 0:
        failures.append(f"traps={traps} (expected 0)")
    if false_negs > 0:
        failures.append(f"ANALYZER_FALSE_NEGATIVE={false_negs} (expected 0)")
    tested_by_cat = Counter(
        r.category for r in results if r.status in ("CAUGHT", "SURVIVED")
    )
    for cat, floor in RECALL_FLOORS.items():
        if tested_by_cat.get(cat, 0) == 0:
            continue
        actual = cat_pcts.get(cat, 0.0)
        if actual < floor:
            failures.append(f"{cat}: {actual:.1f}% < {floor:.1f}%")
    if sum(tested_by_cat.values()) > 0 and overall_pct < OVERALL_FLOOR:
        failures.append(f"overall: {overall_pct:.1f}% < {OVERALL_FLOOR:.1f}%")
    return failures


def parse_args(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Automated real-repo mutation-testing recall harness for `bs`."
    )
    p.add_argument(
        "--bs",
        "--bs-bin",
        dest="bs",
        type=Path,
        default=None,
        help="Path to `bs` binary (default: builds release binary into /tmp and cleans up).",
    )
    p.add_argument(
        "--repos",
        type=str,
        default="acorn,express,axios,fastify,three-js",
        help="Comma-separated repo names (default: acorn,express,axios,fastify,three-js).",
    )
    p.add_argument(
        "--max-per-cat",
        type=int,
        default=10,
        help="Maximum sampled mutants per category across selected repos (default: 10).",
    )
    p.add_argument(
        "--workers",
        type=int,
        default=4,
        help="Parallel worker count (default: 4).",
    )
    p.add_argument(
        "--seed",
        type=int,
        default=42,
        help="Deterministic PRNG seed for candidate sampling (default: 42).",
    )
    p.add_argument(
        "--json",
        type=Path,
        default=None,
        help="Optional path to write full JSON results.",
    )
    p.add_argument(
        "--check-floors",
        action="store_true",
        help="Exit non-zero if recall floors fail, traps > 0, or ANALYZER_FALSE_NEGATIVE > 0.",
    )
    return p.parse_args(argv)


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = parse_args(argv)
    start_all = time.monotonic()
    repo_names = [r.strip() for r in args.repos.split(",") if r.strip()]
    if not repo_names:
        print("error: no repositories specified", file=sys.stderr)
        return 2

    git_common_root = get_git_common_root()
    resolved_repos: List[Tuple[str, Path]] = []
    for name in repo_names:
        rp = resolve_repo_path(name, git_common_root)
        if rp is None:
            print(f"[warn] repo `{name}` not found; skipping", file=sys.stderr)
            continue
        resolved_repos.append((name, rp))
    if not resolved_repos:
        print("error: none of the requested repositories were found", file=sys.stderr)
        return 2

    temp_bs_bin: Optional[Path] = None
    scratch_root = Path(f"/tmp/bs-mutation-work-{os.getpid()}")
    if scratch_root.exists():
        shutil.rmtree(scratch_root)
    scratch_root.mkdir(parents=True, exist_ok=True)

    try:
        if args.bs is not None:
            bs_bin = args.bs.resolve()
            if not bs_bin.exists():
                print(f"error: bs binary not found: {bs_bin}", file=sys.stderr)
                return 2
        else:
            temp_bs_bin = Path(f"/tmp/bs-mut-bin-{os.getpid()}")
            build_bs_binary(temp_bs_bin)
            bs_bin = temp_bs_bin

        # Copy repos into scratch directory and run baselines.
        baselines: List[RepoBaseline] = []
        baseline_map: Dict[str, RepoBaseline] = {}
        repo_scratch_dirs: Dict[str, Path] = {}
        all_by_cat: Dict[str, List[MutationCandidate]] = {c: [] for c in CATEGORIES}

        for name, src_dir in resolved_repos:
            base_copy = scratch_root / f"base_{name}"
            print(f"[copy] {src_dir} -> {base_copy}", file=sys.stderr)
            shutil.copytree(src_dir, base_copy, symlinks=False)
            repo_scratch_dirs[name] = base_copy

            baseline = run_repo_baseline(bs_bin, name, base_copy)
            baselines.append(baseline)
            baseline_map[name] = baseline
            print(
                f"[baseline] {name}: {baseline.error_count} error(s) in {baseline.elapsed_s:.2f}s",
                file=sys.stderr,
            )

            repo_cands = discover_candidates_for_repo(name, base_copy)
            for cat, items in repo_cands.items():
                all_by_cat[cat].extend(items)

        sampled = sample_candidates(all_by_cat, max_per_cat=args.max_per_cat, seed=args.seed)
        print(
            f"[sample] {len(sampled)} mutant(s) across {len(resolved_repos)} repo(s) "
            f"(max_per_cat={args.max_per_cat}, seed={args.seed})",
            file=sys.stderr,
        )

        # Group sampled mutants by repo so worker scratch copies are reused cleanly.
        mutants_by_repo: Dict[str, List[MutationCandidate]] = defaultdict(list)
        for cand in sampled:
            mutants_by_repo[cand.repo].append(cand)

        all_results: List[MutantResult] = []
        for name, cands in mutants_by_repo.items():
            base_copy = repo_scratch_dirs[name]
            baseline = baseline_map[name]
            n_workers = max(1, min(args.workers, len(cands)))
            worker_dirs: List[Path] = [base_copy]
            for wi in range(1, n_workers):
                wd = scratch_root / f"worker_{name}_{wi}"
                shutil.copytree(base_copy, wd, symlinks=False)
                worker_dirs.append(wd)

            slot_q: "queue.Queue[Path]" = queue.Queue()
            for wd in worker_dirs:
                slot_q.put(wd)

            def _run_one(c: MutationCandidate) -> MutantResult:
                wd = slot_q.get()
                try:
                    return evaluate_mutant(bs_bin, wd, baseline, c)
                finally:
                    slot_q.put(wd)

            with concurrent.futures.ThreadPoolExecutor(max_workers=n_workers) as pool:
                for res in pool.map(_run_one, cands):
                    all_results.append(res)

        elapsed_all = time.monotonic() - start_all
        overall_pct, cat_pcts, traps, false_negs = print_scorecard(
            all_results, baselines, elapsed_all
        )

        if args.json is not None:
            args.json.parent.mkdir(parents=True, exist_ok=True)
            payload = {
                "seed": args.seed,
                "max_per_cat": args.max_per_cat,
                "overall_recall_pct": round(overall_pct, 2),
                "category_recall_pct": {k: round(v, 2) for k, v in cat_pcts.items()},
                "traps": traps,
                "analyzer_false_negatives": false_negs,
                "elapsed_s": round(elapsed_all, 2),
                "baselines": [
                    {
                        "repo": b.repo,
                        "error_count": b.error_count,
                        "elapsed_s": round(b.elapsed_s, 2),
                    }
                    for b in baselines
                ],
                "results": [asdict(r) for r in all_results],
            }
            args.json.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
            print(f"[json] wrote {args.json}", file=sys.stderr)

        if args.check_floors:
            failures = check_floors(overall_pct, cat_pcts, all_results, traps, false_negs)
            if failures:
                print("\n[floors] FAILED:", file=sys.stderr)
                for f in failures:
                    print(f"  - {f}", file=sys.stderr)
                return 1
            print("\n[floors] PASSED", file=sys.stderr)

        return 1 if traps > 0 else 0
    finally:
        if scratch_root.exists():
            shutil.rmtree(scratch_root, ignore_errors=True)
        if temp_bs_bin is not None and temp_bs_bin.exists():
            temp_bs_bin.unlink(missing_ok=True)


if __name__ == "__main__":
    raise SystemExit(main())
