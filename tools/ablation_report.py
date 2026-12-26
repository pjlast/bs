#!/usr/bin/env python3
"""Quantitative feature-ablation benchmark report for `bs` (`docs/SOUNDNESS_VERIFICATION_PLAN.md` §3.5D).

Evaluates five configurations across:
  1. The 10 `--quick` real-world JS repositories (`1,775` files: `acorn`, `express`, `koa`,
     `commander`, `chartjs`, `axios`, `undici`, `dayjs`, `eslint`, `three-js`) in both
     default mode and `--strict-throws` mode.
  2. Real-repository mutation recall (`tools/mutation_recall.py`, 80 seeded mutants across 8 categories).
  3. Curated historical OSS bug-fix bi-directional pairs (`tools/historical_bugs.py`, 45 pairs).

Writes `benchmarks/ablation_scorecard.json` and emits a publication-ready Markdown table.
"""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile
import time
from typing import Any

QUICK_CORPORA: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("acorn", (".cache/corpora/acorn/acorn/src",)),
    ("express", (".cache/corpora/express/lib",)),
    ("koa", (".cache/corpora/koa/lib",)),
    ("commander", (".cache/corpora/commander/lib",)),
    ("chartjs", (".cache/corpora/chartjs/src",)),
    ("axios", (".cache/corpora/axios/lib",)),
    ("undici", (".cache/corpora/undici/lib",)),
    ("dayjs", (".cache/corpora/dayjs/src",)),
    ("eslint", (".cache/corpora/eslint/lib",)),
    ("three-js", (".cache/corpora/three-full/src", "/tmp/three.js/src")),
)

CONFIGS: tuple[tuple[str, str, tuple[str, ...]], ...] = (
    ("default", "Full `bs` (All 4 Pillars Active)", ()),
    ("no_alloc_strong", "`--ablate-no-alloc-strong` (Weak `AllocId` Only)", ("--ablate-no-alloc-strong",)),
    ("no_place_guards", "`--ablate-no-place-guards` (No Kleene Narrowing)", ("--ablate-no-place-guards",)),
    ("no_throw_pruning", "`--ablate-no-throw-pruning` (Unconditional Throws)", ("--ablate-no-throw-pruning",)),
    ("no_projected_from", "`--ablate-no-projected-from` (No `projected_from`)", ("--ablate-no-projected-from",)),
)

_ERR_LINE_RE = re.compile(r"^error(\[([a-z0-9_]+)\])?:", re.MULTILINE)
_SUMMARY_RE = re.compile(
    r"checked\s+(?P<files>\d+)\s+file\(s\):\s+(?P<errors>\d+)\s+error\(s\),\s+(?P<warnings>\d+)\s+warning\(s\)"
)
_UNEXP_RE = re.compile(r"unexplained=(?P<unexp>\d+)")


def resolve_corpus_path(root: Path, candidates: tuple[str, ...]) -> Path:
    for rel in candidates:
        p = Path(rel) if rel.startswith("/") else (root / rel)
        if p.exists():
            return p
    raise FileNotFoundError(f"none of corpus paths exist: {candidates}")


def make_wrapper_bin(tmp_dir: Path, bs_bin: Path, slug: str, extra_flags: tuple[str, ...]) -> Path:
    if not extra_flags:
        return bs_bin
    wrapper = tmp_dir / f"bs_{slug}.sh"
    flags_str = " ".join(f'"{f}"' for f in extra_flags)
    script = (
        "#!/usr/bin/env bash\n"
        'if [[ "${1:-}" == "check" ]]; then\n'
        "  shift\n"
        f'  exec "{bs_bin}" check {flags_str} "$@"\n'
        "else\n"
        f'  exec "{bs_bin}" "$@"\n'
        "fi\n"
    )
    wrapper.write_text(script, encoding="utf-8")
    wrapper.chmod(wrapper.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    return wrapper


def run_quick_corpora(root: Path, wrapper_bin: Path) -> dict[str, Any]:
    total_files = 0
    non_jsdoc_errors = 0
    total_errors = 0
    total_warnings = 0
    strict_throws_errors = 0
    unexplained_unknown = 0
    per_repo: dict[str, Any] = {}

    for name, cands in QUICK_CORPORA:
        target = resolve_corpus_path(root, cands)
        proc = subprocess.run(
            [str(wrapper_bin), "check", "--stats", str(target)],
            capture_output=True,
            text=True,
            timeout=120,
            check=False,
        )
        out = proc.stdout + "\n" + proc.stderr
        m_sum = _SUMMARY_RE.search(out)
        files = int(m_sum.group("files")) if m_sum else 0
        errs = int(m_sum.group("errors")) if m_sum else 0
        warns = int(m_sum.group("warnings")) if m_sum else 0
        m_unexp = _UNEXP_RE.search(out)
        unexp = int(m_unexp.group("unexp")) if m_unexp else 0

        repo_non_jsdoc = 0
        for em in _ERR_LINE_RE.finditer(out):
            code = em.group(2) or ""
            if not code.startswith("jsdoc"):
                repo_non_jsdoc += 1

        proc_strict = subprocess.run(
            [str(wrapper_bin), "check", "--strict-throws", str(target)],
            capture_output=True,
            text=True,
            timeout=120,
            check=False,
        )
        out_strict = proc_strict.stdout + "\n" + proc_strict.stderr
        ms_strict = _SUMMARY_RE.search(out_strict)
        s_errs = int(ms_strict.group("errors")) if ms_strict else 0

        total_files += files
        non_jsdoc_errors += repo_non_jsdoc
        total_errors += errs
        total_warnings += warns
        strict_throws_errors += s_errs
        unexplained_unknown += unexp
        per_repo[name] = {
            "files": files,
            "non_jsdoc_errors": repo_non_jsdoc,
            "total_errors": errs,
            "warnings": warns,
            "strict_throws_errors": s_errs,
            "unexplained_unknown": unexp,
        }

    return {
        "files": total_files,
        "non_jsdoc_errors": non_jsdoc_errors,
        "total_errors": total_errors,
        "warnings": total_warnings,
        "strict_throws_errors": strict_throws_errors,
        "unexplained_unknown": unexplained_unknown,
        "per_repo": per_repo,
    }


def run_mutation_recall(
    root: Path,
    wrapper_bin: Path,
    tmp_dir: Path,
    slug: str,
    mutation_repos: str,
) -> dict[str, Any]:
    out_json = tmp_dir / f"mut_{slug}.json"
    subprocess.run(
        [
            sys.executable,
            str(root / "tools" / "mutation_recall.py"),
            "--bs-bin",
            str(wrapper_bin),
            "--repos",
            mutation_repos,
            "--max-per-cat",
            "10",
            "--workers",
            "4",
            "--json",
            str(out_json),
        ],
        capture_output=True,
        text=True,
        timeout=300,
        check=True,
    )
    data = json.loads(out_json.read_text(encoding="utf-8"))
    results = data.get("results", [])
    caught = sum(1 for r in results if r.get("status") == "CAUGHT")
    valid = sum(1 for r in results if r.get("status") in ("CAUGHT", "SURVIVED"))
    return {
        "caught": caught,
        "total": valid,
        "recall_pct": data.get("overall_recall_pct", 0.0),
        "traps": data.get("traps", 0),
    }


def run_historical_bugs(root: Path, wrapper_bin: Path, tmp_dir: Path, slug: str) -> dict[str, Any]:
    out_json = tmp_dir / f"hist_{slug}.json"
    subprocess.run(
        [
            sys.executable,
            str(root / "tools" / "historical_bugs.py"),
            "--bs-bin",
            str(wrapper_bin),
            "--no-verify-v8",
            "--json-out",
            str(out_json),
        ],
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    data = json.loads(out_json.read_text(encoding="utf-8"))
    cases = data.get("cases", data.get("results", []))
    buggy_flagged = sum(1 for c in cases if c.get("buggy_flagged"))
    return {
        "solved": data.get("solved", 0),
        "total": data.get("total", 0),
        "recall_pct": data.get("recall_pct", 0.0),
        "buggy_flagged": buggy_flagged,
        "post_fix_fps": data.get("post_fix_fps", 0),
    }


def format_markdown(scorecard: dict[str, Any]) -> str:
    rows = scorecard["configurations"]
    lines = [
        "### Feature-Ablation Quantitative Proof (`10` Quick Corpora = `1,775` Files + `80` Mutants + `45` Historical Bugs)",
        "",
        "| Configuration | 10-Repo Non-JSDoc Errs | 10-Repo Total Errs | 10-Repo Warnings | 10-Repo `--strict-throws` Errs | Mutation Recall | Historical Solved (Post-Fix FPs) |",
        "| :--- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    base = rows[0]
    for r in rows:
        c = r["quick_corpora"]
        m = r["mutation_recall"]
        h = r["historical_bugs"]
        if r["slug"] == "default":
            lines.append(
                f"| **{r['label']}** | **{c['non_jsdoc_errors']}** | **{c['total_errors']}** | "
                f"**{c['warnings']}** | **{c['strict_throws_errors']}** | "
                f"**{m['caught']}/{m['total']} ({m['recall_pct']:.1f}%)** | "
                f"**{h['solved']}/{h['total']} ({h['post_fix_fps']} FPs)** |"
            )
        else:
            dnj = c["non_jsdoc_errors"] - base["quick_corpora"]["non_jsdoc_errors"]
            dte = c["total_errors"] - base["quick_corpora"]["total_errors"]
            dw = c["warnings"] - base["quick_corpora"]["warnings"]
            dst = c["strict_throws_errors"] - base["quick_corpora"]["strict_throws_errors"]
            lines.append(
                f"| {r['label']} | {c['non_jsdoc_errors']} ({dnj:+d}) | {c['total_errors']} ({dte:+d}) | "
                f"{c['warnings']} ({dw:+d}) | {c['strict_throws_errors']} ({dst:+d}) | "
                f"{m['caught']}/{m['total']} ({m['recall_pct']:.1f}%) | "
                f"{h['solved']}/{h['total']} ({h['post_fix_fps']} FPs) |"
            )
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Feature-ablation quantitative benchmark for bs")
    parser.add_argument("--bs-bin", default="./bs", help="Path to bs release binary (default: ./bs)")
    parser.add_argument(
        "--json-out",
        default="benchmarks/ablation_scorecard.json",
        help="Output JSON scorecard path",
    )
    parser.add_argument(
        "--mutation-repos",
        default="acorn,express,axios,fastify",
        help="Comma-separated repos for per-ablation mutation recall (default: acorn,express,axios,fastify)",
    )
    parser.add_argument("--markdown", action="store_true", help="Print Markdown table to stdout")
    args = parser.parse_args(argv)

    root = Path(__file__).resolve().parent.parent
    bs_bin = Path(args.bs_bin).resolve()
    if not (bs_bin.is_file() and os.access(bs_bin, os.X_OK)):
        print(f"error: executable bs binary not found at `{bs_bin}`", file=sys.stderr)
        return 2

    t0 = time.monotonic()
    config_results: list[dict[str, Any]] = []
    with tempfile.TemporaryDirectory(prefix="bs_ablation_") as tmp:
        tmp_dir = Path(tmp)
        for slug, label, flags in CONFIGS:
            ct0 = time.monotonic()
            print(f"[ablation] running `{slug}` ({' '.join(flags) or 'baseline'})...", file=sys.stderr)
            wrapper = make_wrapper_bin(tmp_dir, bs_bin, slug, flags)
            corpora_stats = run_quick_corpora(root, wrapper)
            mut_stats = run_mutation_recall(root, wrapper, tmp_dir, slug, args.mutation_repos)
            hist_stats = run_historical_bugs(root, wrapper, tmp_dir, slug)
            config_results.append(
                {
                    "slug": slug,
                    "label": label,
                    "flags": list(flags),
                    "elapsed_s": round(time.monotonic() - ct0, 2),
                    "quick_corpora": corpora_stats,
                    "mutation_recall": mut_stats,
                    "historical_bugs": hist_stats,
                }
            )

    scorecard = {
        "bs_bin": str(bs_bin),
        "elapsed_s": round(time.monotonic() - t0, 2),
        "configurations": config_results,
    }
    json_out = root / args.json_out if not Path(args.json_out).is_absolute() else Path(args.json_out)
    json_out.parent.mkdir(parents=True, exist_ok=True)
    json_out.write_text(json.dumps(scorecard, indent=2) + "\n", encoding="utf-8")

    md = format_markdown(scorecard)
    if args.markdown:
        print(md)
    else:
        print(f"Wrote ablation scorecard to {json_out} ({scorecard['elapsed_s']}s)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
