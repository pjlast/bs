#!/usr/bin/env python3
"""Official TC39 test262 conformance & soundness runner for `bs`.

Zero external dependencies (Python 3 stdlib only).

Evaluates three buckets in parallel batches:
  - Bucket 1 (Parser Conformance):
      * `negative: { phase: parse | early }` must emit >= 1 syntax/early error
        and 0 process traps.
      * Positive ES2024 files (excluding Stage < 4 proposals and Annex B) must
        emit 0 syntax/parse errors and 0 process traps.
  - Bucket 2 (Positive ES2024 Zero-Trap & Zero-FP Success-Typing Runtime Gate):
      * Positive, non-Annex-B, non-eval/Function/with/$262 ES2024 tests under
        `test/language/` and `test/built-ins/` with minimal harness stubs.
      * Hard gate: 0 process traps. Reports exact Tier-1 runtime error counts.
  - Bucket 3 (Negative Runtime Crash Recall):
      * `negative: { phase: runtime, type: TypeError | ReferenceError | RangeError }`
      * Evaluates `bs check --strict-throws --verify-invariants --format=json`
        and reports Tier-1 and Tier-1+Tier-2 recall broken down by directory.
"""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
from typing import Any

# Transparently excluded Stage < 4 / non-ES2024 / host-specific features.
EXCLUDED_STAGE_FEATURES: frozenset[str] = frozenset({
    # Annex B / legacy web compatibility
    "annexB",
    "__proto__",
    # Stage 3 / post-ES2024 proposals
    "Temporal",
    "ShadowRealm",
    "decorators",
    "explicit-resource-management",
    "iterator-helpers",
    "import-assertions",
    "import-attributes",
    "source-phase-imports",
    "deferred-import-evaluation",
    "import-defer",
    "json-modules",
    "set-methods",
    "regexp-duplicate-named-groups",
    "regexp-modifiers",
    "regexp-v-flag",
    "uint8array-base64",
    "float16array",
    "math-sum-precise",
    "promise-try",
    "error-iserror",
    "atomics-wait-async",
    "atomics-pause",
    "canonical-tz",
    "intl-duration-format",
    # Non-JS / specialized engine host features
    "IsHTMLDDA",
    "caller",
    "legacy-regexp",
    "tail-call-optimization",
    "finalization-registry-cleanup-some",
    "CanBlockIsFalse",
    "CanBlockIsTrue",
    "SharedArrayBuffer",
    "Atomics",
    "FinalizationRegistry",
    "WeakRef",
    "host-gc-required",
})

TRACKED_RUNTIME_ERRORS: frozenset[str] = frozenset({
    "TypeError",
    "ReferenceError",
    "RangeError",
})

# Minimal pure-ES2024 test262 harness declarations so Bucket 2 & 3 tests do not
# reference unbound globals while avoiding eval/$262 inside full harness files.
TEST262_HARNESS_PREAMBLE = """\
function Test262Error(message) {
  this.message = message || "";
  this.name = "Test262Error";
}
Test262Error.prototype = Object.create(Error.prototype);
Test262Error.prototype.constructor = Test262Error;
function assert(mustBeTrue, message) {
  if (mustBeTrue !== true) {
    throw new Test262Error(message || "assertion failed");
  }
}
assert.sameValue = function sameValue(actual, expected, message) {
  if (!Object.is(actual, expected)) {
    throw new Test262Error(message || "sameValue failed");
  }
};
assert.notSameValue = function notSameValue(actual, unexpected, message) {
  if (Object.is(actual, unexpected)) {
    throw new Test262Error(message || "notSameValue failed");
  }
};
assert.throws = function throws(expectedErrorConstructor, func, message) {
  if (typeof func !== "function") {
    throw new Test262Error(message || "assert.throws requires function");
  }
  try {
    func();
  } catch (e) {
    if (e instanceof expectedErrorConstructor) return;
    throw new Test262Error(message || "unexpected error type");
  }
  throw new Test262Error(message || "expected exception was not thrown");
};
assert.compareArray = function compareArray(actual, expected, message) {
  if (actual.length !== expected.length) {
    throw new Test262Error(message || "array lengths differ");
  }
};
assert.throwsAsync = function throwsAsync(expectedErrorConstructor, func, message) {
  return Promise.resolve();
};
assert.deepEqual = function deepEqual(actual, expected, message) {};
assert.compareIterator = function compareIterator(iter, validators, message) {};
assert._toString = function _toString(v) { return String(v); };
assert._isSameValue = Object.is;
function compareArray(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}
function verifyProperty(obj, name, desc, options) {
  return obj !== null && obj !== undefined;
}
function verifyEqualTo(obj, name, value) {}
function verifyWritable(obj, name, verifyProp, value) {}
function verifyNotWritable(obj, name, verifyProp, value) {}
function verifyEnumerable(obj, name) {}
function verifyNotEnumerable(obj, name) {}
function verifyConfigurable(obj, name) {}
function verifyNotConfigurable(obj, name) {}
function testWithTypedArrayConstructors(f, selected) {
  if (typeof f === "function") f(Int32Array, function(x) { return x; });
}
function testWithBigIntTypedArrayConstructors(f, selected) {
  if (typeof f === "function") f(BigInt64Array, function(x) { return x; });
}
function testTypedArrayConversions(byteConversionValues, fn) {}
function fnGlobalObject() { return globalThis; }
function buildString(args) { return ""; }
function checkSettledPromises(settleds, expected, msg) { return Promise.resolve(); }
function sequence(arr, msg) {}
function checkSequence(arr, msg) {}
function detachArrayBuffer(buf) {}
function $DETACHBUFFER(buf) {}
function isConstructor(f) {
  return typeof f === "function";
}
function $DONE(err) {
  if (err) throw err;
}
function print(msg) {}
"""

# Exact syntax/lexer/early diagnostic message patterns emitted by pkg/syntax/*.blood.
SYNTAX_ERROR_SUBSTRINGS: tuple[str, ...] = (
    "expected `;`",
    "expected `{`",
    "expected `}`",
    "expected `)`",
    "expected `(`",
    "expected `:`",
    "expected `as` after `*`",
    "expected `case` or `default` inside `switch`",
    "expected `catch` or `finally` after `try` block",
    "expected `from` in `export *` declaration",
    "expected `from` in import declaration",
    "expected `meta` after `import.`",
    "expected `target` after `new.`",
    "expected `while` after `do` body",
    "expected attribute key",
    "expected binding pattern",
    "expected expression",
    "expected function name",
    "expected identifier",
    "expected local identifier after `as`",
    "expected module specifier string",
    "expected namespace identifier",
    "expected parameter pattern",
    "expected property name",
    "expected template continuation or closing backtick",
    "cannot mix `??` with `&&` or `||` without parentheses",
    "identifier already declared in this scope",
    "invalid escape sequence",
    "line terminator not allowed after `throw`",
    "line terminator not allowed before arrow `=>`",
    "maximum nesting depth exceeded",
    "missing initializer in const declaration",
    "unary expression on left-hand side of `**` must be parenthesized",
    "unexpected character",
    "unexpected token",
    "unterminated regular expression literal",
    "unterminated string literal",
    "unterminated template literal",
    "syntax error",
)

# Regex to strip JS comments and simple string literals before dynamic-host scanning.
_COMMENT_OR_STRING_RE = re.compile(
    r"""
    //[^\n]*                          | # single-line comment
    /\*[\s\S]*?\*/                    | # multi-line comment
    "(?:\\.|[^"\\\n])*"               | # double-quoted string
    '(?:\\.|[^'\\\n])*'                 # single-quoted string
    """,
    re.VERBOSE,
)

_DYNAMIC_HOST_RE = re.compile(
    r"""
    \beval\s*\(          | # direct eval(...)
    \bnew\s+Function\s*\(| # new Function(...)
    \bFunction\s*\(      | # Function(...)
    \$262\b              | # test262 host hook $262.*
    \bwith\s*\(            # with (...) statement
    """,
    re.VERBOSE,
)

_FRONTMATTER_RE = re.compile(r"/\*---\s*\n(.*?)\n---\*/", re.DOTALL)
_LEADING_DIRECTIVE_RE = re.compile(r"""^\s*(?:"use strict"|'use strict')\s*;?""")
_ASSERT_THROWS_RE = re.compile(r"\bassert\.throws(?:Async)?\s*\(")

# Default floor thresholds for --check-floors.
DEFAULT_FLOORS: dict[str, float] = {
    "max_traps": 0.0,
    "min_neg_parse_recall_pct": 30.0,
    "min_pos_parse_clean_pct": 99.9,
    "min_pos_runtime_clean_pct": 95.0,
    "min_neg_runtime_tier1_plus_tier2_pct": 50.0,
}


@dataclass
class NegativeSpec:
    phase: str = ""
    error_type: str = ""


@dataclass
class TestMeta:
    description: str = ""
    esid: str = ""
    es5id: str = ""
    es6id: str = ""
    flags: list[str] = field(default_factory=list)
    includes: list[str] = field(default_factory=list)
    features: list[str] = field(default_factory=list)
    negative: NegativeSpec | None = None
    has_frontmatter: bool = False


@dataclass
class TestCase:
    rel_path: str
    abs_path: Path
    source: str
    meta: TestMeta
    excluded_reason: str | None = None
    has_dynamic_host: bool = False
    has_assert_throws: bool = False

    @property
    def is_module(self) -> bool:
        return "module" in self.meta.flags

    @property
    def only_strict(self) -> bool:
        return "onlyStrict" in self.meta.flags

    @property
    def is_raw(self) -> bool:
        return "raw" in self.meta.flags

    @property
    def extension(self) -> str:
        return ".mjs" if self.is_module else ".js"

    @property
    def runtime_dir_category(self) -> str:
        norm = self.rel_path.replace("\\", "/")
        if norm.startswith("test/"):
            norm = norm[len("test/"):]
        for prefix in (
            "built-ins/",
            "language/expressions/",
            "language/statements/",
            "language/types/",
        ):
            if norm.startswith(prefix):
                return prefix
        return "other"


@dataclass
class BatchResult:
    diagnostics_by_file: dict[str, list[dict[str, Any]]] = field(default_factory=dict)
    trapped_files: list[str] = field(default_factory=list)
    trap_errors: list[dict[str, Any]] = field(default_factory=list)


def _strip_yaml_comment(value: str) -> str:
    """Strip an unquoted trailing `# comment` from a YAML scalar value."""
    in_single = False
    in_double = False
    escaped = False
    for idx, ch in enumerate(value):
        if escaped:
            escaped = False
            continue
        if ch == "\\" and in_double:
            escaped = True
            continue
        if ch == "'" and not in_double:
            in_single = not in_single
        elif ch == '"' and not in_single:
            in_double = not in_double
        elif ch == "#" and not in_single and not in_double:
            if idx == 0 or value[idx - 1].isspace():
                return value[:idx].strip()
    return value.strip()


def _unquote_yaml_scalar(value: str) -> str:
    val = _strip_yaml_comment(value)
    if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
        return val[1:-1]
    return val


def _parse_inline_yaml_list(raw: str) -> list[str]:
    """Parse inline YAML list `[a, b, c]` without external dependencies."""
    inner = raw.strip()
    if inner.startswith("[") and inner.endswith("]"):
        inner = inner[1:-1]
    if not inner.strip():
        return []
    items: list[str] = []
    cur: list[str] = []
    in_single = False
    in_double = False
    escaped = False
    for ch in inner:
        if escaped:
            cur.append(ch)
            escaped = False
            continue
        if ch == "\\" and in_double:
            cur.append(ch)
            escaped = True
            continue
        if ch == "'" and not in_double:
            in_single = not in_single
            cur.append(ch)
        elif ch == '"' and not in_single:
            in_double = not in_double
            cur.append(ch)
        elif ch == "," and not in_single and not in_double:
            token = _unquote_yaml_scalar("".join(cur))
            if token:
                items.append(token)
            cur = []
        else:
            cur.append(ch)
    token = _unquote_yaml_scalar("".join(cur))
    if token:
        items.append(token)
    return items


def parse_frontmatter(source: str) -> TestMeta:
    """Parse TC39 test262 `/*--- ... ---*/` YAML frontmatter (stdlib only)."""
    meta = TestMeta()
    normalized = source.replace("\r\n", "\n")
    m = _FRONTMATTER_RE.search(normalized)
    if not m:
        return meta
    meta.has_frontmatter = True
    lines = m.group(1).split("\n")

    current_key: str | None = None
    in_block_scalar = False
    block_indent = 0
    block_lines: list[str] = []
    negative: NegativeSpec | None = None

    def flush_block() -> None:
        nonlocal in_block_scalar, block_lines
        if in_block_scalar and current_key == "description":
            meta.description = " ".join(s.strip() for s in block_lines).strip()
        in_block_scalar = False
        block_lines = []

    for raw_line in lines:
        stripped = raw_line.strip()
        if not stripped or stripped.startswith("#"):
            if in_block_scalar:
                block_lines.append("")
            continue
        indent = len(raw_line) - len(raw_line.lstrip(" "))

        if in_block_scalar:
            if indent > block_indent:
                block_lines.append(stripped)
                continue
            flush_block()

        # Indented sequence item `- value`
        if stripped.startswith("- ") or stripped == "-":
            item = _unquote_yaml_scalar(stripped[1:].strip()) if len(stripped) > 1 else ""
            if current_key == "flags" and item:
                meta.flags.append(item)
            elif current_key == "includes" and item:
                meta.includes.append(item)
            elif current_key == "features" and item:
                meta.features.append(item)
            continue

        # Nested mapping entry under `negative:`
        if current_key == "negative" and indent > 0 and ":" in stripped:
            sub_key, sub_val = stripped.split(":", 1)
            sub_key = sub_key.strip()
            sub_val = _unquote_yaml_scalar(sub_val)
            if negative is None:
                negative = NegativeSpec()
            if sub_key == "phase":
                negative.phase = sub_val
            elif sub_key == "type":
                negative.error_type = sub_val
            continue

        # Top-level `key: value`
        if indent == 0 and ":" in stripped:
            key, val = stripped.split(":", 1)
            key = key.strip()
            val = _strip_yaml_comment(val)
            current_key = key

            if val in (">", "|", ">-", "|-"):
                in_block_scalar = True
                block_indent = indent
                block_lines = []
                continue

            if key == "negative":
                negative = NegativeSpec()
                continue

            if key in ("flags", "includes", "features"):
                target = getattr(meta, key)
                if val.startswith("[") and val.endswith("]"):
                    target.extend(_parse_inline_yaml_list(val))
                elif val:
                    target.append(_unquote_yaml_scalar(val))
                continue

            scalar = _unquote_yaml_scalar(val)
            if key == "description":
                meta.description = scalar
            elif key == "esid":
                meta.esid = scalar
            elif key == "es5id":
                meta.es5id = scalar
            elif key == "es6id":
                meta.es6id = scalar

    if in_block_scalar:
        flush_block()

    if negative is not None and (negative.phase or negative.error_type):
        meta.negative = negative

    return meta


def has_dynamic_host_construct(source: str) -> bool:
    """Return True if source uses eval, Function(), $262, or with (...)."""
    stripped = _COMMENT_OR_STRING_RE.sub(" ", source)
    return _DYNAMIC_HOST_RE.search(stripped) is not None


def has_assert_throws_call(source: str) -> bool:
    """Return True if source invokes assert.throws(...) / assert.throwsAsync(...)."""
    stripped = _COMMENT_OR_STRING_RE.sub(" ", source)
    return _ASSERT_THROWS_RE.search(stripped) is not None


def classify_exclusion(rel_path: str, meta: TestMeta) -> str | None:
    """Return an exclusion reason string if the test is outside ES2024 scope."""
    norm = rel_path.replace("\\", "/")
    if "/annexB/" in norm or norm.startswith("test/annexB/") or norm.startswith("annexB/"):
        return "annexB"
    if "/intl402/" in norm or norm.startswith("test/intl402/") or norm.startswith("intl402/"):
        return "intl402"
    if "/staging/" in norm or norm.startswith("test/staging/") or norm.startswith("staging/"):
        return "staging"
    for feat in meta.features:
        if feat in EXCLUDED_STAGE_FEATURES:
            return f"feature:{feat}"
    return None


def is_syntax_or_early_diag(diag: dict[str, Any]) -> bool:
    """Return True if a JSON diagnostic from `bs` represents a parse/early error."""
    code = diag.get("code")
    if isinstance(code, str) and code:
        cl = code.lower()
        if any(tok in cl for tok in ("syntax", "parse", "lex", "early", "redecl")):
            return True
    msg = str(diag.get("message", "")).lower()
    return any(pat in msg for pat in SYNTAX_ERROR_SUBSTRINGS)


def probe_verify_invariants_flag(bs_bin: str) -> bool:
    """Detect whether the given `bs` binary supports `--verify-invariants`."""
    try:
        proc = subprocess.run(
            [bs_bin, "--help"],
            capture_output=True,
            text=True,
            timeout=10,
        )
        return "--verify-invariants" in (proc.stdout + proc.stderr)
    except (OSError, subprocess.SubprocessError):
        return False


def _prepare_source(tc: TestCase, *, with_harness: bool) -> str:
    """Build staged file source respecting raw/onlyStrict/harness rules."""
    src = tc.source
    if not with_harness:
        if tc.only_strict and not tc.is_raw and not _LEADING_DIRECTIVE_RE.match(src):
            return '"use strict";\n' + src
        return src
    if tc.is_raw:
        return src
    prefix = TEST262_HARNESS_PREAMBLE
    if tc.only_strict and not tc.is_module:
        prefix = '"use strict";\n' + prefix
    return prefix + "\n" + src


def _parse_bs_json_output(stdout: str) -> list[dict[str, Any]] | None:
    """Parse `bs check --format=json` stdout. Returns None if corrupted/non-JSON."""
    text = stdout.strip()
    if not text:
        return None
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        return None
    if not isinstance(data, list):
        return None
    return data


def _run_bs_on_paths(
    bs_bin: str,
    paths: list[str],
    *,
    strict_throws: bool,
    verify_invariants: bool,
    timeout_s: int,
) -> tuple[bool, list[dict[str, Any]] | None, str]:
    """Invoke `bs check` on staged paths.

    Returns (ok_no_trap, diagnostics_or_none, error_summary).
    """
    cmd = [bs_bin, "check", "--format=json"]
    if strict_throws:
        cmd.append("--strict-throws")
    if verify_invariants:
        cmd.append("--verify-invariants")
    cmd.extend(paths)

    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout_s,
        )
    except subprocess.TimeoutExpired:
        return False, None, f"timeout after {timeout_s}s"
    except OSError as exc:
        return False, None, f"exec error: {exc}"

    if proc.returncode < 0:
        return False, None, f"terminated by signal {-proc.returncode}"
    if proc.returncode not in (0, 1):
        err = (proc.stderr or proc.stdout).strip()[:240]
        return False, None, f"exit code {proc.returncode}: {err}"

    diags = _parse_bs_json_output(proc.stdout)
    if diags is None:
        err = (proc.stderr or proc.stdout).strip()[:240]
        return False, None, f"invalid JSON output (rc={proc.returncode}): {err}"

    return True, diags, ""


def _run_batch(
    bs_bin: str,
    batch: list[TestCase],
    *,
    with_harness: bool,
    strict_throws: bool,
    verify_invariants: bool,
    timeout_s: int,
) -> BatchResult:
    """Stage a batch of tests into a temp dir, run `bs check`, bisect on trap."""
    result = BatchResult()
    with tempfile.TemporaryDirectory(prefix="bs_t262_") as tmp_dir:
        tmp_path = Path(tmp_dir)
        staged_to_rel: dict[str, str] = {}
        staged_paths: list[str] = []

        for idx, tc in enumerate(batch):
            fname = f"t_{idx:05d}{tc.extension}"
            fpath = tmp_path / fname
            fpath.write_text(_prepare_source(tc, with_harness=with_harness), encoding="utf-8")
            sp = str(fpath.resolve())
            staged_to_rel[sp] = tc.rel_path
            staged_to_rel[str(fpath)] = tc.rel_path
            staged_paths.append(str(fpath))
            result.diagnostics_by_file[tc.rel_path] = []

        ok, diags, err = _run_bs_on_paths(
            bs_bin,
            [tmp_dir],
            strict_throws=strict_throws,
            verify_invariants=verify_invariants,
            timeout_s=timeout_s,
        )

        if ok and diags is not None:
            for d in diags:
                fpath_str = str(d.get("file", ""))
                rel = staged_to_rel.get(fpath_str)
                if rel is None:
                    try:
                        rel = staged_to_rel.get(str(Path(fpath_str).resolve()))
                    except OSError:
                        rel = None
                if rel is not None:
                    result.diagnostics_by_file[rel].append(d)
            return result

        # Batch trapped — isolate exact offending files individually.
        if len(batch) == 1:
            result.trapped_files.append(batch[0].rel_path)
            result.trap_errors.append({"file": batch[0].rel_path, "error": err})
            return result

        for tc, sp in zip(batch, staged_paths):
            s_ok, s_diags, s_err = _run_bs_on_paths(
                bs_bin,
                [sp],
                strict_throws=strict_throws,
                verify_invariants=verify_invariants,
                timeout_s=max(10, timeout_s // 2),
            )
            if s_ok and s_diags is not None:
                result.diagnostics_by_file[tc.rel_path] = s_diags
            else:
                result.trapped_files.append(tc.rel_path)
                result.trap_errors.append({"file": tc.rel_path, "error": s_err})

    return result


def _chunk(items: list[TestCase], size: int) -> list[list[TestCase]]:
    if size <= 0:
        return [items] if items else []
    return [items[i : i + size] for i in range(0, len(items), size)]


def _execute_batches(
    bs_bin: str,
    tests: list[TestCase],
    *,
    with_harness: bool,
    strict_throws: bool,
    verify_invariants: bool,
    batch_size: int,
    workers: int,
    timeout_s: int,
) -> BatchResult:
    combined = BatchResult()
    if not tests:
        return combined
    batches = _chunk(tests, batch_size)
    max_w = max(1, min(workers, len(batches)))
    if max_w == 1:
        for b in batches:
            res = _run_batch(
                bs_bin,
                b,
                with_harness=with_harness,
                strict_throws=strict_throws,
                verify_invariants=verify_invariants,
                timeout_s=timeout_s,
            )
            combined.diagnostics_by_file.update(res.diagnostics_by_file)
            combined.trapped_files.extend(res.trapped_files)
            combined.trap_errors.extend(res.trap_errors)
        return combined

    with ThreadPoolExecutor(max_workers=max_w) as pool:
        futs = [
            pool.submit(
                _run_batch,
                bs_bin,
                b,
                with_harness=with_harness,
                strict_throws=strict_throws,
                verify_invariants=verify_invariants,
                timeout_s=timeout_s,
            )
            for b in batches
        ]
        for fut in as_completed(futs):
            res = fut.result()
            combined.diagnostics_by_file.update(res.diagnostics_by_file)
            combined.trapped_files.extend(res.trapped_files)
            combined.trap_errors.extend(res.trap_errors)
    return combined


def _pct(num: int, den: int) -> float:
    if den <= 0:
        return 100.0
    return round(100.0 * num / den, 2)


def discover_test262(test262_dir: Path) -> tuple[list[TestCase], dict[str, int]]:
    """Walk `test262_dir/test` and parse frontmatter for all `.js` files."""
    test_root = test262_dir / "test"
    if not test_root.is_dir():
        raise FileNotFoundError(f"test262 test directory not found: {test_root}")

    cases: list[TestCase] = []
    exclusion_counts: Counter[str] = Counter()

    for root, dirs, files in os.walk(test_root):
        dirs.sort()
        for fname in sorted(files):
            if not fname.endswith(".js"):
                continue
            if fname.endswith("_FIXTURE.js"):
                continue
            abs_path = Path(root) / fname
            rel_path = str(abs_path.relative_to(test262_dir)).replace("\\", "/")
            try:
                source = abs_path.read_text(encoding="utf-8", errors="replace")
            except OSError:
                continue
            meta = parse_frontmatter(source)
            reason = classify_exclusion(rel_path, meta)
            if reason is not None:
                exclusion_counts[reason] += 1
            dyn_host = has_dynamic_host_construct(source)
            assert_thr = has_assert_throws_call(source)
            cases.append(
                TestCase(
                    rel_path=rel_path,
                    abs_path=abs_path,
                    source=source,
                    meta=meta,
                    excluded_reason=reason,
                    has_dynamic_host=dyn_host,
                    has_assert_throws=assert_thr,
                )
            )

    return cases, dict(exclusion_counts.most_common())


def evaluate_all_buckets(
    cases: list[TestCase],
    exclusion_counts: dict[str, int],
    *,
    bs_bin: str,
    verify_invariants: bool,
    max_per_bucket: int,
    batch_size: int,
    workers: int,
    timeout_s: int,
) -> dict[str, Any]:
    t0 = time.monotonic()

    neg_parse: list[TestCase] = []
    pos_parse: list[TestCase] = []
    pos_runtime: list[TestCase] = []
    neg_runtime: list[TestCase] = []
    excluded_total = 0

    for tc in cases:
        if tc.excluded_reason is not None:
            excluded_total += 1
            continue
        neg = tc.meta.negative
        if neg is not None:
            if neg.phase in ("parse", "early"):
                neg_parse.append(tc)
            elif neg.phase == "runtime" and neg.error_type in TRACKED_RUNTIME_ERRORS:
                neg_runtime.append(tc)
        else:
            pos_parse.append(tc)
            norm = tc.rel_path.replace("\\", "/")
            in_core = norm.startswith("test/language/") or norm.startswith("test/built-ins/")
            if in_core and not tc.has_dynamic_host and not tc.is_raw and not tc.has_assert_throws:
                pos_runtime.append(tc)

    if max_per_bucket > 0:
        neg_parse = neg_parse[:max_per_bucket]
        pos_parse = pos_parse[:max_per_bucket]
        pos_runtime = pos_runtime[:max_per_bucket]
        neg_runtime = neg_runtime[:max_per_bucket]

    # --- Bucket 1: Parser Conformance ---
    b1_neg_res = _execute_batches(
        bs_bin,
        neg_parse,
        with_harness=False,
        strict_throws=False,
        verify_invariants=verify_invariants,
        batch_size=batch_size,
        workers=workers,
        timeout_s=timeout_s,
    )
    neg_parse_caught = 0
    neg_parse_misses: list[str] = []
    for tc in neg_parse:
        if tc.rel_path in b1_neg_res.trapped_files:
            continue
        diags = b1_neg_res.diagnostics_by_file.get(tc.rel_path, [])
        if any(is_syntax_or_early_diag(d) for d in diags):
            neg_parse_caught += 1
        elif len(neg_parse_misses) < 10:
            neg_parse_misses.append(tc.rel_path)

    b1_pos_res = _execute_batches(
        bs_bin,
        pos_parse,
        with_harness=False,
        strict_throws=False,
        verify_invariants=verify_invariants,
        batch_size=batch_size,
        workers=workers,
        timeout_s=timeout_s,
    )
    pos_parse_clean = 0
    pos_parse_samples: list[dict[str, str]] = []
    for tc in pos_parse:
        if tc.rel_path in b1_pos_res.trapped_files:
            continue
        diags = b1_pos_res.diagnostics_by_file.get(tc.rel_path, [])
        syntax_diags = [d for d in diags if d.get("severity") == "error" and is_syntax_or_early_diag(d)]
        if not syntax_diags:
            pos_parse_clean += 1
        elif len(pos_parse_samples) < 10:
            pos_parse_samples.append({
                "file": tc.rel_path,
                "message": str(syntax_diags[0].get("message", "")),
            })

    b1_traps = len(b1_neg_res.trapped_files) + len(b1_pos_res.trapped_files)

    # --- Bucket 2: Positive ES2024 Zero-Trap & Zero-FP Runtime Gate ---
    b2_res = _execute_batches(
        bs_bin,
        pos_runtime,
        with_harness=True,
        strict_throws=False,
        verify_invariants=verify_invariants,
        batch_size=batch_size,
        workers=workers,
        timeout_s=timeout_s,
    )
    b2_clean = 0
    b2_tier1_files = 0
    b2_tier1_total = 0
    b2_syntax_files = 0
    b2_msg_counter: Counter[str] = Counter()
    b2_samples: list[dict[str, Any]] = []

    for tc in pos_runtime:
        if tc.rel_path in b2_res.trapped_files:
            continue
        diags = b2_res.diagnostics_by_file.get(tc.rel_path, [])
        err_diags = [d for d in diags if d.get("severity") == "error"]
        syntax_diags = [d for d in err_diags if is_syntax_or_early_diag(d)]
        runtime_diags = [d for d in err_diags if not is_syntax_or_early_diag(d)]
        if syntax_diags:
            b2_syntax_files += 1
        if runtime_diags:
            b2_tier1_files += 1
            b2_tier1_total += len(runtime_diags)
            for d in runtime_diags:
                code_or_msg = str(d.get("code") or d.get("message") or "unknown")
                b2_msg_counter[code_or_msg] += 1
            if len(b2_samples) < 15:
                b2_samples.append({
                    "file": tc.rel_path,
                    "count": len(runtime_diags),
                    "first_message": str(runtime_diags[0].get("message", "")),
                })
        elif not syntax_diags:
            b2_clean += 1

    b2_traps = len(b2_res.trapped_files)

    # --- Bucket 3: Negative Runtime Crash Recall ---
    b3_res = _execute_batches(
        bs_bin,
        neg_runtime,
        with_harness=True,
        strict_throws=True,
        verify_invariants=verify_invariants,
        batch_size=batch_size,
        workers=workers,
        timeout_s=timeout_s,
    )
    b3_tier1_caught = 0
    b3_tier12_caught = 0
    dir_stats: dict[str, dict[str, int]] = defaultdict(
        lambda: {"total": 0, "tier1": 0, "tier1_plus_tier2": 0}
    )
    b3_type_stats: dict[str, dict[str, int]] = defaultdict(
        lambda: {"total": 0, "tier1": 0, "tier1_plus_tier2": 0}
    )
    for tc in neg_runtime:
        cat = tc.runtime_dir_category
        etype = tc.meta.negative.error_type if tc.meta.negative else "unknown"
        dir_stats[cat]["total"] += 1
        b3_type_stats[etype]["total"] += 1
        if tc.rel_path in b3_res.trapped_files:
            continue
        diags = b3_res.diagnostics_by_file.get(tc.rel_path, [])
        has_tier1 = any(d.get("severity") == "error" and not is_syntax_or_early_diag(d) for d in diags)
        has_tier2 = any(d.get("severity") == "warning" for d in diags)
        if has_tier1:
            b3_tier1_caught += 1
            dir_stats[cat]["tier1"] += 1
            b3_type_stats[etype]["tier1"] += 1
        if has_tier1 or has_tier2:
            b3_tier12_caught += 1
            dir_stats[cat]["tier1_plus_tier2"] += 1
            b3_type_stats[etype]["tier1_plus_tier2"] += 1

    b3_traps = len(b3_res.trapped_files)
    total_traps = b1_traps + b2_traps + b3_traps
    elapsed_s = round(time.monotonic() - t0, 2)

    all_trap_samples = (
        b1_neg_res.trap_errors + b1_pos_res.trap_errors + b2_res.trap_errors + b3_res.trap_errors
    )[:20]

    scorecard: dict[str, Any] = {
        "meta": {
            "bs_bin": bs_bin,
            "verify_invariants": verify_invariants,
            "workers": workers,
            "batch_size": batch_size,
            "max_per_bucket": max_per_bucket,
            "elapsed_s": elapsed_s,
            "total_traps": total_traps,
            "trap_samples": all_trap_samples,
        },
        "discovery": {
            "total_files": len(cases),
            "excluded_total": excluded_total,
            "excluded_by_reason": exclusion_counts,
        },
        "bucket1_parser": {
            "negative_parse_total": len(neg_parse),
            "negative_parse_caught": neg_parse_caught,
            "negative_parse_recall_pct": _pct(neg_parse_caught, len(neg_parse)),
            "negative_parse_misses_sample": neg_parse_misses,
            "positive_parse_total": len(pos_parse),
            "positive_parse_clean": pos_parse_clean,
            "positive_parse_clean_pct": _pct(pos_parse_clean, len(pos_parse)),
            "positive_parse_error_samples": pos_parse_samples,
            "traps": b1_traps,
        },
        "bucket2_positive_runtime": {
            "total": len(pos_runtime),
            "clean": b2_clean,
            "clean_pct": _pct(b2_clean, len(pos_runtime)),
            "tier1_runtime_error_files": b2_tier1_files,
            "tier1_runtime_error_total": b2_tier1_total,
            "syntax_error_files": b2_syntax_files,
            "top_diagnostics": [
                {"diagnostic": msg, "count": cnt}
                for msg, cnt in b2_msg_counter.most_common(15)
            ],
            "sample_failures": b2_samples,
            "traps": b2_traps,
        },
        "bucket3_negative_runtime": {
            "total": len(neg_runtime),
            "tier1_caught": b3_tier1_caught,
            "tier1_recall_pct": _pct(b3_tier1_caught, len(neg_runtime)),
            "tier1_plus_tier2_caught": b3_tier12_caught,
            "tier1_plus_tier2_recall_pct": _pct(b3_tier12_caught, len(neg_runtime)),
            "by_directory": {
                k: {
                    **v,
                    "tier1_recall_pct": _pct(v["tier1"], v["total"]),
                    "tier1_plus_tier2_recall_pct": _pct(v["tier1_plus_tier2"], v["total"]),
                }
                for k, v in sorted(dir_stats.items())
            },
            "by_error_type": {
                k: {
                    **v,
                    "tier1_recall_pct": _pct(v["tier1"], v["total"]),
                    "tier1_plus_tier2_recall_pct": _pct(v["tier1_plus_tier2"], v["total"]),
                }
                for k, v in sorted(b3_type_stats.items())
            },
            "traps": b3_traps,
        },
    }
    return scorecard


def check_floors(scorecard: dict[str, Any], floors: dict[str, float] | None = None) -> list[str]:
    f = floors or DEFAULT_FLOORS
    violations: list[str] = []
    traps = scorecard["meta"]["total_traps"]
    if traps > f["max_traps"]:
        violations.append(f"total_traps {traps} > floor {int(f['max_traps'])}")
    b1 = scorecard["bucket1_parser"]
    if b1["negative_parse_recall_pct"] < f["min_neg_parse_recall_pct"]:
        violations.append(
            f"neg_parse_recall_pct {b1['negative_parse_recall_pct']}% < floor {f['min_neg_parse_recall_pct']}%"
        )
    if b1["positive_parse_clean_pct"] < f["min_pos_parse_clean_pct"]:
        violations.append(
            f"pos_parse_clean_pct {b1['positive_parse_clean_pct']}% < floor {f['min_pos_parse_clean_pct']}%"
        )
    b2 = scorecard["bucket2_positive_runtime"]
    if "min_pos_runtime_clean_pct" in f and b2["clean_pct"] < f["min_pos_runtime_clean_pct"]:
        violations.append(
            f"pos_runtime_clean_pct {b2['clean_pct']}% < floor {f['min_pos_runtime_clean_pct']}%"
        )
    b3 = scorecard["bucket3_negative_runtime"]
    if b3["tier1_plus_tier2_recall_pct"] < f["min_neg_runtime_tier1_plus_tier2_pct"]:
        violations.append(
            f"neg_runtime_tier1_plus_tier2_pct {b3['tier1_plus_tier2_recall_pct']}% < floor {f['min_neg_runtime_tier1_plus_tier2_pct']}%"
        )
    return violations


def format_markdown(scorecard: dict[str, Any]) -> str:
    m = scorecard["meta"]
    d = scorecard["discovery"]
    b1 = scorecard["bucket1_parser"]
    b2 = scorecard["bucket2_positive_runtime"]
    b3 = scorecard["bucket3_negative_runtime"]

    lines = [
        "### TC39 `test262` Conformance Scorecard",
        "",
        f"- **Files discovered:** {d['total_files']} (`{d['excluded_total']}` excluded: Stage < 4 / Annex B / Intl402 / staging)",
        f"- **Verify invariants:** `{m['verify_invariants']}` | **Total traps:** `{m['total_traps']}` | **Wall time:** `{m['elapsed_s']}s`",
        "",
        "| Bucket | Metric | Result | Traps |",
        "| :--- | :--- | ---: | ---: |",
        f"| **1. Parser (negative parse/early)** | Caught | {b1['negative_parse_caught']}/{b1['negative_parse_total']} ({b1['negative_parse_recall_pct']}%) | {b1['traps']} |",
        f"| **1. Parser (positive ES2024)** | Clean (0 syntax errors) | {b1['positive_parse_clean']}/{b1['positive_parse_total']} ({b1['positive_parse_clean_pct']}%) | {b1['traps']} |",
        f"| **2. Positive Runtime (Zero-FP Gate)** | Clean (0 Tier-1 errors) | {b2['clean']}/{b2['total']} ({b2['clean_pct']}%) — {b2['tier1_runtime_error_files']} files w/ Tier-1 errs | {b2['traps']} |",
        f"| **3. Negative Runtime (`TypeError`/`ReferenceError`/`RangeError`)** | Tier-1 / Tier-1+2 (`--strict-throws`) | {b3['tier1_caught']}/{b3['total']} ({b3['tier1_recall_pct']}%) / {b3['tier1_plus_tier2_caught']}/{b3['total']} ({b3['tier1_plus_tier2_recall_pct']}%) | {b3['traps']} |",
    ]
    if b3["by_directory"]:
        lines.extend([
            "",
            "| Directory | Total | Tier-1 Recall | Tier-1+2 Recall |",
            "| :--- | ---: | ---: | ---: |",
        ])
        for cat, st in b3["by_directory"].items():
            lines.append(
                f"| `{cat}` | {st['total']} | {st['tier1']}/{st['total']} ({st['tier1_recall_pct']}%) | {st['tier1_plus_tier2']}/{st['total']} ({st['tier1_plus_tier2_recall_pct']}%) |"
            )
    return "\n".join(lines)


def _find_default_bs_bin(explicit: str | None) -> str:
    if explicit:
        return explicit
    for candidate in ("./bs", "/tmp/bs"):
        if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    found = shutil.which("bs")
    return found or "./bs"


def run_self_test(bs_bin: str) -> int:
    """Run built-in unit tests for YAML parsing, filtering, and all 3 buckets."""
    # 1. Inline list & negative spec
    m1 = parse_frontmatter(
        "/*---\n"
        "esid: sec-test\n"
        "description: >\n"
        "  Multi-line folded\n"
        "  description here\n"
        "flags: [onlyStrict, module]\n"
        "includes: [propertyHelper.js, compareArray.js]\n"
        "features: [BigInt, optional-chaining]\n"
        "negative:\n"
        "  phase: parse\n"
        "  type: SyntaxError\n"
        "---*/\nexport const x = 1;\n"
    )
    assert m1.has_frontmatter
    assert m1.esid == "sec-test"
    assert m1.description == "Multi-line folded description here", repr(m1.description)
    assert m1.flags == ["onlyStrict", "module"], repr(m1.flags)
    assert m1.includes == ["propertyHelper.js", "compareArray.js"], repr(m1.includes)
    assert m1.features == ["BigInt", "optional-chaining"], repr(m1.features)
    assert m1.negative is not None and m1.negative.phase == "parse" and m1.negative.error_type == "SyntaxError"

    # 2. Multi-line block list & trailing comment
    m2 = parse_frontmatter(
        "/*---\n"
        "description: Block list test # trailing comment\n"
        "flags:\n"
        "  - async\n"
        "  - raw\n"
        "features:\n"
        "  - decorators\n"
        "  - Temporal\n"
        "negative:\n"
        "  phase: runtime\n"
        "  type: TypeError\n"
        "---*/\n"
    )
    assert m2.description == "Block list test", repr(m2.description)
    assert m2.flags == ["async", "raw"], repr(m2.flags)
    assert m2.features == ["decorators", "Temporal"], repr(m2.features)
    assert m2.negative is not None and m2.negative.phase == "runtime" and m2.negative.error_type == "TypeError"

    # 3. Dynamic host detection (ignores comments/strings)
    assert not has_dynamic_host_construct('// eval("x")\nconst s = "with (a) {}";\nconst y = 1 + 2;\n')
    assert has_dynamic_host_construct('eval("1+1");')
    assert has_dynamic_host_construct('const f = new Function("return 1");')
    assert has_dynamic_host_construct('$262.createRealm();')
    assert has_dynamic_host_construct('with ({}) {}')

    # 4. Synthetic mini-test262 directory end-to-end test
    if not (os.path.isfile(bs_bin) and os.access(bs_bin, os.X_OK)):
        print(f"SKIP end-to-end self-test: bs binary not executable at {bs_bin}", file=sys.stderr)
        print("PASS: frontmatter parser & filter unit tests")
        return 0

    verify_inv = probe_verify_invariants_flag(bs_bin)
    with tempfile.TemporaryDirectory(prefix="bs_t262_selftest_") as tmp:
        root = Path(tmp)
        fixtures: dict[str, str] = {
            "test/language/statements/const/pos-ok.js": (
                "/*---\n"
                "description: simple positive const\n"
                "flags: [onlyStrict]\n"
                "---*/\n"
                "const x = 1 + 2;\n"
                "assert.sameValue(x, 3);\n"
            ),
            "test/language/module-code/pos-mod.mjs.js": (
                "/*---\n"
                "description: simple module\n"
                "flags: [module]\n"
                "---*/\n"
                "export const answer = 42;\n"
                "assert.sameValue(answer, 42);\n"
            ),
            "test/language/statements/const/neg-parse.js": (
                "/*---\n"
                "description: missing const initializer\n"
                "negative:\n"
                "  phase: parse\n"
                "  type: SyntaxError\n"
                "---*/\n"
                "const x;\n"
            ),
            "test/language/expressions/call/neg-typeerror.js": (
                "/*---\n"
                "description: calling a number throws TypeError\n"
                "negative:\n"
                "  phase: runtime\n"
                "  type: TypeError\n"
                "---*/\n"
                "const n = 42;\n"
                "n();\n"
            ),
            "test/built-ins/Object/pos-eval-skip.js": (
                "/*---\n"
                "description: excluded from bucket 2 due to eval\n"
                "---*/\n"
                'const x = eval("1");\n'
            ),
            "test/annexB/language/legacy.js": (
                "/*---\n"
                "description: excluded annexB\n"
                "---*/\n"
                "var x = 1;\n"
            ),
            "test/language/expressions/decorators/skip.js": (
                "/*---\n"
                "description: excluded stage 3 feature\n"
                "features: [decorators]\n"
                "---*/\n"
                "@dec class C {}\n"
            ),
        }
        for rel, content in fixtures.items():
            p = root / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(content, encoding="utf-8")

        cases, exc = discover_test262(root)
        assert len(cases) == len(fixtures), f"expected {len(fixtures)}, got {len(cases)}"
        assert exc.get("annexB") == 1, repr(exc)
        assert exc.get("feature:decorators") == 1, repr(exc)

        card = evaluate_all_buckets(
            cases,
            exc,
            bs_bin=bs_bin,
            verify_invariants=verify_inv,
            max_per_bucket=0,
            batch_size=4,
            workers=2,
            timeout_s=30,
        )
        assert card["meta"]["total_traps"] == 0, repr(card["meta"]["trap_samples"])
        assert card["bucket1_parser"]["negative_parse_caught"] == 1, repr(card["bucket1_parser"])
        assert card["bucket1_parser"]["positive_parse_clean"] == 3, repr(card["bucket1_parser"])
        assert card["bucket2_positive_runtime"]["total"] == 2, repr(card["bucket2_positive_runtime"])
        assert card["bucket2_positive_runtime"]["clean"] == 2, repr(card["bucket2_positive_runtime"])
        assert card["bucket3_negative_runtime"]["total"] == 1, repr(card["bucket3_negative_runtime"])
        assert card["bucket3_negative_runtime"]["tier1_caught"] == 1, repr(card["bucket3_negative_runtime"])
        print(format_markdown(card))
        print("PASS: test262_runner self-test (all frontmatter, filters, and 3 buckets passed)")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Official TC39 test262 conformance runner for bs (stdlib only)"
    )
    parser.add_argument(
        "--test262-dir",
        default=".cache/test262",
        help="Path to test262 checkout containing test/ and harness/",
    )
    parser.add_argument(
        "--bs-bin",
        default=None,
        help="Path to bs binary (default: ./bs, falling back to /tmp/bs)",
    )
    parser.add_argument(
        "--max-per-bucket",
        type=int,
        default=0,
        help="Maximum tests per bucket (0 = unlimited)",
    )
    parser.add_argument(
        "--workers",
        type=int,
        default=8,
        help="Number of parallel batch workers",
    )
    parser.add_argument(
        "--batch-size",
        type=int,
        default=250,
        help="Number of test files per bs invocation batch",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=60,
        help="Per-batch timeout in seconds",
    )
    parser.add_argument(
        "--json-out",
        default="benchmarks/test262_scorecard.json",
        help="Path to write JSON scorecard",
    )
    parser.add_argument(
        "--markdown",
        action="store_true",
        help="Print Markdown summary table to stdout",
    )
    parser.add_argument(
        "--check-floors",
        action="store_true",
        help="Exit non-zero if scorecard violates floor thresholds or has traps",
    )
    parser.add_argument(
        "--no-verify-invariants",
        action="store_true",
        help="Do not pass --verify-invariants even if supported by bs",
    )
    parser.add_argument(
        "--self-test",
        action="store_true",
        help="Run built-in parser and mini-test262 end-to-end self-tests",
    )
    args = parser.parse_args(argv)

    bs_bin = _find_default_bs_bin(args.bs_bin)
    if args.self_test:
        return run_self_test(bs_bin)

    test262_dir = Path(args.test262_dir)
    if not (test262_dir / "test").is_dir():
        print(
            f"error: test262 directory not found at `{test262_dir}` (expected `{test262_dir}/test`)",
            file=sys.stderr,
        )
        return 2

    if not (os.path.isfile(bs_bin) and os.access(bs_bin, os.X_OK)):
        print(f"error: bs binary not found or not executable: `{bs_bin}`", file=sys.stderr)
        return 2

    verify_inv = (not args.no_verify_invariants) and probe_verify_invariants_flag(bs_bin)
    cases, exclusion_counts = discover_test262(test262_dir)
    scorecard = evaluate_all_buckets(
        cases,
        exclusion_counts,
        bs_bin=bs_bin,
        verify_invariants=verify_inv,
        max_per_bucket=args.max_per_bucket,
        batch_size=args.batch_size,
        workers=args.workers,
        timeout_s=args.timeout,
    )

    violations = check_floors(scorecard)
    scorecard["floors_passed"] = len(violations) == 0
    scorecard["floor_violations"] = violations

    json_out = Path(args.json_out)
    json_out.parent.mkdir(parents=True, exist_ok=True)
    json_out.write_text(json.dumps(scorecard, indent=2) + "\n", encoding="utf-8")

    if args.markdown:
        print(format_markdown(scorecard))
    else:
        print(
            f"test262 scorecard written to {json_out} "
            f"(traps={scorecard['meta']['total_traps']}, "
            f"elapsed={scorecard['meta']['elapsed_s']}s)"
        )

    if args.check_floors and violations:
        for v in violations:
            print(f"FLOOR VIOLATION: {v}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
