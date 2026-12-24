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
    "M2_missing_method": 80.0,
    "M5_not_callable": 80.0,
    "M6_not_constructor": 80.0,
    "M7_operator_crash": 80.0,
    "M8_const_tdz_throw": 80.0,
}
OVERALL_FLOOR: float = 75.0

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
    r"^(?P<indent>[ \t]*)(?:const|let|var)\s+(?P<name>[A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*"
    r"(?P<rhs>(?:-?\d+(?:\.\d+)?|\"[^\"\\]*\"|'[^'\\]*'|\[[^\]]*\]|\{[^{}]*\}))\s*;\s*$"
)
IMPORT_NAMED_RE = re.compile(
    r"""^\s*import\s*\{(?P<names>[^}]+)\}\s*from\s*['"](?P<mod>\.\.?/[^'"]+)['"]""",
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
    # 1. BUDGET_TRUNCATED
    if "BudgetTruncated" in explain_text:
        return "BUDGET_TRUNCATED"
    for metric in ("constrain_calls=", "deferred_cap="):
        m = re.search(rf"{re.escape(metric)}(\d+)", explain_text)
        if m and int(m.group(1)) > 0:
            return "BUDGET_TRUNCATED"

    # 2. UNRESOLVED_IMPORT
    if "UnresolvedImport" in explain_text or "require(" in source_line:
        return "UNRESOLVED_IMPORT"

    # 3. DYNAMIC_RUNTIME
    if "RuntimeDynamic" in explain_text or "positive: dynamic" in explain_text:
        return "DYNAMIC_RUNTIME"

    # 4. OPEN_OBJECT_OR_CLASS
    if "open=true" in explain_text:
        return "OPEN_OBJECT_OR_CLASS"

    # 5. UNCALLED_OR_UNKNOWN
    if "positive: unknown" in explain_text or re.search(r"\blower=0\b", explain_text):
        return "UNCALLED_OR_UNKNOWN"

    # 6. ANALYZER_FALSE_NEGATIVE
    return "ANALYZER_FALSE_NEGATIVE"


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

        # --- M1_null_deref ---
        # (a) guard_removed: remove null guard immediately preceding `x.prop`
        for i in range(len(lines) - 1):
            gm = NULL_GUARD_RE.match(lines[i])
            if not gm:
                continue
            var = gm.group("v1") or gm.group("v2") or gm.group("v3")
            if not var:
                continue
            # Look ahead up to 3 lines for a direct dereference of `var.`
            deref_idx: Optional[int] = None
            for j in range(i + 1, min(i + 4, len(lines))):
                if re.search(rf"\b{re.escape(var)}\.[A-Za-z_$]", lines[j]):
                    deref_idx = j
                    break
            if deref_idx is not None:
                mut_src = replace_line_range(lines, i, i + 1, [])
                deref_line_after = deref_idx  # 1-based after deleting line i
                col = lines[deref_idx].find(f"{var}.") + 1
                by_cat["M1_null_deref"].append(
                    MutationCandidate(
                        repo=repo_name,
                        category="M1_null_deref",
                        sub_kind="guard_removed",
                        rel_path=rel,
                        line=max(1, deref_line_after),
                        col=max(1, col),
                        description=f"remove null guard on `{var}` before `{var}.*`",
                        new_source=mut_src,
                        original_line=lines[deref_idx].rstrip("\n"),
                    )
                )

        # (b) seeded_null_deref inside real function bodies
        for idx, (hdr_i, indent, fn_name) in enumerate(func_entries):
            body_indent = indent + "  "
            if idx % 2 == 0:
                stmt = f"{body_indent}const __bs_m = null; __bs_m.prop;\n"
                col = len(body_indent) + stmt.lstrip().find("__bs_m.prop") + 1
                sub = "seeded_null_deref"
                desc = f"seed null deref in `{fn_name}`"
            else:
                stmt = f"{body_indent}const __bs_u = undefined; __bs_u.prop;\n"
                col = len(body_indent) + stmt.lstrip().find("__bs_u.prop") + 1
                sub = "seeded_undef_deref"
                desc = f"seed undefined deref in `{fn_name}`"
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

        # --- M2_missing_method & M5_not_callable & M8_const_tdz_throw (const_reassign) ---
        func_line_set = {hdr_i for hdr_i, _, _ in func_entries}
        in_func_depth = 0
        for i, line in enumerate(lines):
            # Lightweight heuristic: only inject after lines inside top-level/function bodies
            # when the line is indented (avoids module-header declarations).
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

            # M4: return null pollution inside helpers whose return is used in same file
            rm = RETURN_EXPR_RE.match(line)
            if rm and rm.group("indent"):
                expr = rm.group("expr").strip()
                if expr not in ("null", "undefined", "this", "true", "false", "0", "''", '""'):
                    # Find nearest enclosing function header above line i
                    enc_fn: Optional[str] = None
                    for hdr_i, _, fn_name in reversed(func_entries):
                        if hdr_i < i:
                            enc_fn = fn_name if fn_name != "<anon>" else None
                            break
                    if enc_fn and re.search(
                        rf"\b{re.escape(enc_fn)}\s*\([^)]*\)\s*\.|\b([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*{re.escape(enc_fn)}\s*\(",
                        text,
                    ):
                        indent = rm.group("indent")
                        rep = f"{indent}return null;\n"
                        mut_src_r = replace_line_range(lines, i, i + 1, [rep])
                        by_cat["M4_return_null_pollution"].append(
                            MutationCandidate(
                                repo=repo_name,
                                category="M4_return_null_pollution",
                                sub_kind="return_null",
                                rel_path=rel,
                                line=i + 1,
                                col=len(indent) + 1,
                                description=f"replace `return {expr[:24]}` in `{enc_fn}` with `return null`",
                                new_source=mut_src_r,
                                original_line=rep.rstrip("\n"),
                            )
                        )

        # Fallback M2 / M5 / M6 / M7 / M8 (uncaught_throw) inside real function bodies
        for idx, (hdr_i, indent, fn_name) in enumerate(func_entries):
            body_indent = indent + "  "

            # M2 literal fallback (only useful if repo has few concrete locals)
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

            # M8 uncaught throw in real function body
            if idx % 3 == 0:
                m8_stmt = f'{body_indent}throw new Error("__bs_mut");\n'
                by_cat["M8_const_tdz_throw"].append(
                    MutationCandidate(
                        repo=repo_name,
                        category="M8_const_tdz_throw",
                        sub_kind="uncaught_throw",
                        rel_path=rel,
                        line=hdr_i + 2,
                        col=len(body_indent) + 1,
                        description=f"inject uncaught throw in `{fn_name}`",
                        new_source=replace_line_range(lines, hdr_i + 1, hdr_i + 1, [m8_stmt]),
                        original_line=m8_stmt.rstrip("\n"),
                    )
                )

        # --- M3_cross_module_bad_arg ---
        imported_fns: List[Tuple[str, str]] = []
        for im in IMPORT_NAMED_RE.finditer(text):
            mod_spec = im.group("mod")
            for raw_item in im.group("names").split(","):
                item = raw_item.strip()
                if not item or item.startswith("type "):
                    continue
                if " as " in item:
                    local = item.split(" as ", 1)[1].strip()
                else:
                    local = item
                if re.fullmatch(r"[A-Za-z_$][A-Za-z0-9_$]*", local):
                    imported_fns.append((local, mod_spec))
        if imported_fns:
            for local, mod_spec in imported_fns:
                call_pat = re.compile(rf"\b{re.escape(local)}\(\s*(?P<arg>[^,)\n]+)")
                for i, line in enumerate(lines):
                    if line.lstrip().startswith(("import ", "//", "*", "/*")):
                        continue
                    cm = call_pat.search(line)
                    if not cm:
                        continue
                    bad_arg = "null" if (i % 2 == 0) else "42"
                    if cm.group("arg").strip() == bad_arg:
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
                            col=cm.start("arg") + 1,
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
        "M1_null_deref": ("guard_removed", "seeded_null_deref", "seeded_undef_deref"),
        "M2_missing_method": ("local_missing_method", "literal_missing_method"),
        "M5_not_callable": ("call_concrete_local", "call_number_literal"),
        "M8_const_tdz_throw": ("const_reassign", "uncaught_throw"),
    }

    for cat in CATEGORIES:
        pool = list(all_by_cat.get(cat, []))
        if not pool:
            continue
        rng.shuffle(pool)
        prefs = preferred_sub_kinds.get(cat)
        if prefs and max_per_cat >= len(prefs):
            chosen: List[MutationCandidate] = []
            used_ids = set()
            # First pass: round-robin up to half budget across preferred sub-kinds.
            buckets: Dict[str, List[MutationCandidate]] = defaultdict(list)
            for c in pool:
                buckets[c.sub_kind].append(c)
            per_bucket = max(1, max_per_cat // len(prefs))
            for sk in prefs:
                for c in buckets.get(sk, [])[:per_bucket]:
                    if len(chosen) < max_per_cat:
                        chosen.append(c)
                        used_ids.add(id(c))
            # Fill remaining slots from shuffled pool.
            for c in pool:
                if len(chosen) >= max_per_cat:
                    break
                if id(c) not in used_ids:
                    chosen.append(c)
                    used_ids.add(id(c))
            selected.extend(chosen)
        else:
            selected.extend(pool[:max_per_cat])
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
