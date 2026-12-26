#!/usr/bin/env python3
"""Historical open-source JS bug-fix recall benchmark for `bs`.

Runs bi-directional checks across paired `buggy/` and `fixed/` snapshots under
`benchmarks/historical_bugs/<NN>_<slug>/`:

1. Optional V8 ground-truth verification (`--verify-v8`, default on):
   - `throws_<ErrorType>`: `node buggy/<entry>` must exit non-zero and stderr
     must mention `<ErrorType>`.
   - `returns_nan`: `node buggy/<entry>` must exit non-zero.
   - `static_contract`: V8 check skipped on `buggy/`, still required on `fixed/`.
   - For ALL cases: `node fixed/<entry>` must exit 0 cleanly.

2. Bi-directional `bs` verification:
   - Runs `<bs-bin> check --verify-invariants --format=json` (plus
     `--strict-throws` when `meta.strict_throws` is true) on both `buggy/`
     and `fixed/`.
   - A case is SOLVED iff:
     - `bs` flags `buggy/` (`errors >= 1`, or `warnings >= 1` when
       `strict_throws: true`), AND
     - `bs` reports `0` Tier-1 errors on `fixed/` (and `0` warnings when
       `strict_throws: true`).
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from collections import defaultdict
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

CATEGORIES: Tuple[str, ...] = (
    "null_deref_partial_return",
    "unhandled_builtin_throw",
    "cross_module_contract",
    "unbound_method_this_loss",
    "readonly_config_mutation",
    "state_invalidation_across_call",
    "nan_propagation",
    "tdz_and_const_mutation",
    "es6_class_ctor_super",
)

DEFAULT_BENCHMARK_DIR = Path("benchmarks/historical_bugs")
DEFAULT_SOLVED_FLOOR = 42


@dataclass
class CaseResult:
    id: str
    category: str
    project_inspiration: str
    entry: str
    v8_check: str
    strict_throws: bool
    v8_ok: bool
    v8_detail: str
    buggy_errors: int
    buggy_warnings: int
    buggy_flagged: bool
    fixed_errors: int
    fixed_warnings: int
    fixed_clean: bool
    solved: bool
    bs_error_sample: Optional[str] = None
    fixed_fp_sample: Optional[str] = None


def parse_bs_json(stdout: str) -> Tuple[Optional[List[dict]], Optional[str]]:
    text = stdout.strip()
    if not text:
        return [], None
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        return None, f"invalid JSON from bs: {exc}: {text[:200]}"
    if isinstance(data, list):
        return data, None
    if isinstance(data, dict) and isinstance(data.get("diagnostics"), list):
        return data["diagnostics"], None
    return None, f"unexpected JSON schema from bs: {text[:200]}"


def run_bs(
    bs_bin: Path,
    target_dir: Path,
    strict_throws: bool,
    timeout_s: float,
) -> Tuple[int, int, Optional[str], Optional[str]]:
    cmd = [
        str(bs_bin),
        "check",
        "--verify-invariants",
        "--format=json",
    ]
    if strict_throws:
        cmd.append("--strict-throws")
    cmd.append(str(target_dir))

    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout_s,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return 0, 0, f"timeout after {timeout_s}s", "bs timeout"
    except OSError as exc:
        return 0, 0, f"exec error: {exc}", str(exc)

    diags, parse_err = parse_bs_json(proc.stdout)
    if parse_err is not None:
        stderr_hint = proc.stderr.strip()[:200]
        return 0, 0, f"{parse_err} (stderr={stderr_hint})", parse_err

    errors = 0
    warnings = 0
    first_err_msg: Optional[str] = None
    first_warn_msg: Optional[str] = None
    for d in diags:
        sev = str(d.get("severity", "")).lower()
        msg = str(d.get("message", "")).strip()
        if sev == "error":
            errors += 1
            if first_err_msg is None:
                first_err_msg = msg
        elif sev == "warning":
            warnings += 1
            if first_warn_msg is None:
                first_warn_msg = msg

    sample = first_err_msg if first_err_msg is not None else first_warn_msg
    return errors, warnings, sample, None


def verify_v8_pair(case_dir: Path, meta: dict, timeout_s: float) -> Tuple[bool, str]:
    entry = str(meta["entry"])
    v8_check = str(meta["v8_check"])
    buggy_entry = case_dir / "buggy" / entry
    fixed_entry = case_dir / "fixed" / entry

    if not buggy_entry.is_file():
        return False, f"missing buggy entry: {buggy_entry}"
    if not fixed_entry.is_file():
        return False, f"missing fixed entry: {fixed_entry}"

    # Verify fixed/ exits 0 cleanly for ALL cases.
    try:
        fixed_proc = subprocess.run(
            ["node", str(fixed_entry)],
            capture_output=True,
            text=True,
            timeout=timeout_s,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return False, f"fixed/ timed out after {timeout_s}s"
    except OSError as exc:
        return False, f"node exec failed on fixed/: {exc}"

    if fixed_proc.returncode != 0:
        err = (fixed_proc.stderr or fixed_proc.stdout).strip().splitlines()
        msg = err[-1] if err else f"exit={fixed_proc.returncode}"
        return False, f"fixed/ exited {fixed_proc.returncode}: {msg}"

    if v8_check == "static_contract":
        return True, "fixed exit=0 (static_contract)"

    try:
        buggy_proc = subprocess.run(
            ["node", str(buggy_entry)],
            capture_output=True,
            text=True,
            timeout=timeout_s,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return False, f"buggy/ timed out after {timeout_s}s"
    except OSError as exc:
        return False, f"node exec failed on buggy/: {exc}"

    if v8_check == "returns_nan":
        if buggy_proc.returncode == 0:
            return False, "buggy/ exited 0 (expected non-zero for returns_nan)"
        return True, f"buggy exit={buggy_proc.returncode} (NaN), fixed exit=0"

    if v8_check.startswith("throws_"):
        expected_err = v8_check[len("throws_") :]
        if buggy_proc.returncode == 0:
            return False, f"buggy/ exited 0 (expected {expected_err})"
        combined = f"{buggy_proc.stderr}\n{buggy_proc.stdout}"
        if expected_err not in combined:
            first_line = combined.strip().splitlines()[0] if combined.strip() else "no output"
            return False, f"buggy/ threw wrong error (expected {expected_err}): {first_line}"
        return True, f"buggy threw {expected_err}, fixed exit=0"

    return False, f"unknown v8_check mode: {v8_check}"


def evaluate_case(
    case_dir: Path,
    bs_bin: Path,
    verify_v8: bool,
    timeout_s: float,
) -> CaseResult:
    meta = json.loads((case_dir / "meta.json").read_text(encoding="utf-8"))
    case_id = str(meta["id"])
    category = str(meta["category"])
    project_inspiration = str(meta.get("project_inspiration", ""))
    entry = str(meta["entry"])
    strict_throws = bool(meta.get("strict_throws", False))
    v8_check = str(meta["v8_check"])

    if verify_v8:
        v8_ok, v8_detail = verify_v8_pair(case_dir, meta, timeout_s)
    else:
        v8_ok, v8_detail = True, "skipped"

    buggy_errors, buggy_warnings, buggy_sample, buggy_sys_err = run_bs(
        bs_bin, case_dir / "buggy", strict_throws, timeout_s
    )
    fixed_errors, fixed_warnings, fixed_sample, fixed_sys_err = run_bs(
        bs_bin, case_dir / "fixed", strict_throws, timeout_s
    )

    if buggy_sys_err is not None:
        buggy_flagged = False
    elif strict_throws:
        buggy_flagged = (buggy_errors >= 1) or (buggy_warnings >= 1)
    else:
        buggy_flagged = buggy_errors >= 1

    if fixed_sys_err is not None:
        fixed_clean = False
    elif strict_throws:
        fixed_clean = (fixed_errors == 0) and (fixed_warnings == 0)
    else:
        fixed_clean = fixed_errors == 0

    solved = buggy_flagged and fixed_clean

    return CaseResult(
        id=case_id,
        category=category,
        project_inspiration=project_inspiration,
        entry=entry,
        v8_check=v8_check,
        strict_throws=strict_throws,
        v8_ok=v8_ok,
        v8_detail=v8_detail,
        buggy_errors=buggy_errors,
        buggy_warnings=buggy_warnings,
        buggy_flagged=buggy_flagged,
        fixed_errors=fixed_errors,
        fixed_warnings=fixed_warnings,
        fixed_clean=fixed_clean,
        solved=solved,
        bs_error_sample=buggy_sample if buggy_sys_err is None else buggy_sys_err,
        fixed_fp_sample=None if fixed_clean else (fixed_sample if fixed_sys_err is None else fixed_sys_err),
    )


def discover_cases(benchmark_dir: Path) -> List[Path]:
    if not benchmark_dir.is_dir():
        return []
    cases = [
        p
        for p in sorted(benchmark_dir.iterdir())
        if p.is_dir() and (p / "meta.json").is_file()
    ]
    return cases


def build_summary(results: Sequence[CaseResult], elapsed_s: float) -> dict:
    by_cat: Dict[str, List[CaseResult]] = defaultdict(list)
    for r in results:
        by_cat[r.category].append(r)

    cat_order = list(CATEGORIES) + [c for c in sorted(by_cat) if c not in CATEGORIES]
    categories_summary = []
    for cat in cat_order:
        items = by_cat.get(cat, [])
        if not items:
            continue
        total = len(items)
        solved = sum(1 for r in items if r.solved)
        v8_pass = sum(1 for r in items if r.v8_ok)
        fixed_fps = sum(1 for r in items if not r.fixed_clean)
        categories_summary.append(
            {
                "category": cat,
                "total": total,
                "solved": solved,
                "recall_pct": round((solved / total) * 100.0, 1) if total else 0.0,
                "v8_pass": v8_pass,
                "fixed_fps": fixed_fps,
            }
        )

    total = len(results)
    solved = sum(1 for r in results if r.solved)
    v8_mismatches = sum(1 for r in results if not r.v8_ok)
    post_fix_fps = sum(1 for r in results if r.fixed_errors > 0 or (r.strict_throws and r.fixed_warnings > 0))
    return {
        "total": total,
        "solved": solved,
        "recall_pct": round((solved / total) * 100.0, 1) if total else 0.0,
        "v8_mismatches": v8_mismatches,
        "post_fix_fps": post_fix_fps,
        "elapsed_s": round(elapsed_s, 2),
        "categories": categories_summary,
        "cases": [asdict(r) for r in results],
    }


def render_markdown(summary: dict) -> str:
    lines = [
        "| Category | Solved | Recall | V8 Ground Truth | Post-Fix FPs |",
        "| --- | ---: | ---: | ---: | ---: |",
    ]
    for c in summary["categories"]:
        lines.append(
            f"| `{c['category']}` | {c['solved']}/{c['total']} | {c['recall_pct']:.1f}% "
            f"| {c['v8_pass']}/{c['total']} | {c['fixed_fps']} |"
        )
    v8_ok = summary["total"] - summary["v8_mismatches"]
    lines.append(
        f"| **Total** | **{summary['solved']}/{summary['total']}** | "
        f"**{summary['recall_pct']:.1f}%** | **{v8_ok}/{summary['total']}** | "
        f"**{summary['post_fix_fps']}** |"
    )
    return "\n".join(lines)


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Historical OSS JS bug-fix recall benchmark for `bs`.")
    parser.add_argument("--bs-bin", type=Path, default=Path("./bs"), help="Path to the `bs` binary.")
    parser.add_argument(
        "--benchmark-dir",
        type=Path,
        default=DEFAULT_BENCHMARK_DIR,
        help="Directory containing `<NN>_<slug>/` case folders.",
    )
    parser.add_argument(
        "--verify-v8",
        dest="verify_v8",
        action="store_true",
        default=True,
        help="Verify V8 ground truth on buggy/ and fixed/ (default: enabled).",
    )
    parser.add_argument(
        "--no-verify-v8",
        dest="verify_v8",
        action="store_false",
        help="Skip Node V8 ground-truth verification.",
    )
    parser.add_argument(
        "--check-floors",
        action="store_true",
        help="Exit non-zero if post_fix_fps > 0, v8_mismatches > 0, or solved < floor.",
    )
    parser.add_argument(
        "--floor",
        type=int,
        default=DEFAULT_SOLVED_FLOOR,
        help=f"Minimum solved cases required for --check-floors (default: {DEFAULT_SOLVED_FLOOR}).",
    )
    parser.add_argument("--json-out", type=Path, default=None, help="Write JSON scorecard to path.")
    parser.add_argument("--markdown", action="store_true", help="Print Markdown summary table.")
    parser.add_argument("--timeout", type=float, default=15.0, help="Per-command timeout in seconds.")
    parser.add_argument("--verbose", action="store_true", help="Print per-case status lines.")
    args = parser.parse_args(argv)

    bs_bin = args.bs_bin
    if not bs_bin.is_file():
        print(f"error: bs binary not found: {bs_bin}", file=sys.stderr)
        return 2

    cases = discover_cases(args.benchmark_dir)
    if not cases:
        print(f"error: no benchmark cases found under {args.benchmark_dir}", file=sys.stderr)
        return 2

    t0 = time.monotonic()
    results = [
        evaluate_case(case_dir, bs_bin, args.verify_v8, args.timeout)
        for case_dir in cases
    ]
    elapsed_s = time.monotonic() - t0
    summary = build_summary(results, elapsed_s)

    if args.verbose:
        for r in results:
            status = "SOLVED" if r.solved else ("FP" if not r.fixed_clean else "MISS")
            v8 = "V8:OK" if r.v8_ok else f"V8:FAIL({r.v8_detail})"
            extra = f" | sample={r.bs_error_sample}" if r.bs_error_sample else ""
            if r.fixed_fp_sample:
                extra += f" | fixed_fp={r.fixed_fp_sample}"
            print(f"[{status:6s}] {r.id} ({r.category}) {v8} err={r.buggy_errors}/{r.fixed_errors} warn={r.buggy_warnings}/{r.fixed_warnings}{extra}")
    else:
        failures = [r for r in results if not r.solved or not r.v8_ok]
        for r in failures:
            status = "FP" if not r.fixed_clean else ("V8FAIL" if not r.v8_ok else "MISS")
            print(
                f"[{status:6s}] {r.id} ({r.category}) v8={r.v8_detail} "
                f"buggy={r.buggy_errors}e/{r.buggy_warnings}w "
                f"fixed={r.fixed_errors}e/{r.fixed_warnings}w "
                f"sample={r.fixed_fp_sample or r.bs_error_sample}"
            )

    if args.markdown:
        print()
        print(render_markdown(summary))
    else:
        print(
            f"Historical Bugs: {summary['solved']}/{summary['total']} solved "
            f"({summary['recall_pct']:.1f}%), "
            f"v8_mismatches={summary['v8_mismatches']}, "
            f"post_fix_fps={summary['post_fix_fps']}, "
            f"elapsed={summary['elapsed_s']:.2f}s"
        )

    if args.json_out is not None:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")

    if args.check_floors:
        ok = True
        if summary["post_fix_fps"] > 0:
            print(f"FLOOR FAIL: post_fix_fps={summary['post_fix_fps']} (must be 0)", file=sys.stderr)
            ok = False
        if summary["v8_mismatches"] > 0:
            print(f"FLOOR FAIL: v8_mismatches={summary['v8_mismatches']} (must be 0)", file=sys.stderr)
            ok = False
        if summary["solved"] < args.floor:
            print(
                f"FLOOR FAIL: solved={summary['solved']}/{summary['total']} (floor={args.floor})",
                file=sys.stderr,
            )
            ok = False
        if not ok:
            return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
