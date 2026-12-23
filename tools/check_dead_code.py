#!/usr/bin/env python3
"""Dead shadow-pipeline / unwired-symbol audit tool for `pkg/*/*.blood`.

Scans non-test Blood source files under `pkg/*/` for `pub`/`priv` `fn`, `struct`,
and `enum` definitions, then checks identifier references across:
  - production `.blood` files (`app/` + `pkg/`, excluding `*_tests.blood`)
  - test `.blood` files (`*_tests.blood`)

Reports two sections:
  1. Zero-reference dead definitions (unreferenced in both prod and tests)
  2. Test-only library definitions (referenced only in `*_tests.blood`)

Exit codes:
  0 — clean (or dead definitions exist without `--fail-on-dead`)
  1 — `--fail-on-dead` was passed and at least one zero-reference dead definition exists
"""

from __future__ import annotations

import argparse
import re
import sys
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

IDENT_RE = re.compile(r"\b[A-Za-z_][A-Za-z0-9_]*\b")
DEF_RE = re.compile(
    r"^\s*(pub|priv)\s+(fn|struct|enum)\s+"
    r"(?:([A-Za-z_][A-Za-z0-9_]*)\s*\.\s*)?"
    r"([A-Za-z_][A-Za-z0-9_]*)"
)


@dataclass(frozen=True)
class Definition:
    kind: str          # e.g. "pub fn", "priv struct"
    owner: str | None  # Type name for `fn Type.method`, else None
    name: str          # Unqualified symbol name searched for references
    file: str          # Repo-relative path
    line: int          # 1-based line number

    @property
    def display_name(self) -> str:
        return f"{self.owner}.{self.name}" if self.owner else self.name


def strip_comments_and_strings(source: str) -> str:
    """Replace `//` comments, string literals, and char literals with spaces/newlines.

    Preserves line count so definition line numbers remain exact.
    """
    out: list[str] = []
    i = 0
    n = len(source)
    while i < n:
        ch = source[i]
        # Line comment `// ...`
        if ch == "/" and i + 1 < n and source[i + 1] == "/":
            while i < n and source[i] != "\n":
                i += 1
            continue
        # Triple-quoted string `""" ... """`
        if source.startswith('"""', i):
            out.append("   ")
            i += 3
            while i < n and not source.startswith('"""', i):
                out.append("\n" if source[i] == "\n" else " ")
                i += 1
            if i < n:
                out.append("   ")
                i += 3
            continue
        # Regular double-quoted string `"..."`
        if ch == '"':
            out.append(" ")
            i += 1
            while i < n:
                c = source[i]
                if c == "\\" and i + 1 < n:
                    out.append(" ")
                    out.append("\n" if source[i + 1] == "\n" else " ")
                    i += 2
                    continue
                if c == '"':
                    out.append(" ")
                    i += 1
                    break
                out.append("\n" if c == "\n" else " ")
                i += 1
            continue
        # Character literal `'a'` or `'\n'` (avoid breaking on lifetimes if any)
        if ch == "'" and i + 1 < n:
            if source[i + 1] == "\\" and i + 3 < n and source[i + 3] == "'":
                out.append("    ")
                i += 4
                continue
            if i + 2 < n and source[i + 2] == "'":
                out.append("   ")
                i += 3
                continue
        out.append(ch)
        i += 1
    return "".join(out)


def is_test_file(path: Path) -> bool:
    return path.name.endswith("_tests.blood")


def iter_blood_files(root: Path, subdirs: tuple[str, ...]) -> list[Path]:
    files: list[Path] = []
    for sub in subdirs:
        base = root / sub
        if not base.is_dir():
            continue
        files.extend(sorted(p for p in base.rglob("*.blood") if p.is_file()))
    return files


def extract_definitions(stripped: str, rel_path: str) -> list[Definition]:
    defs: list[Definition] = []
    for lineno, line in enumerate(stripped.splitlines(), start=1):
        m = DEF_RE.match(line)
        if not m:
            continue
        vis, kw, owner, name = m.group(1), m.group(2), m.group(3), m.group(4)
        defs.append(Definition(
            kind=f"{vis} {kw}",
            owner=owner,
            name=name,
            file=rel_path,
            line=lineno,
        ))
    return defs


def audit_repo(root: Path) -> tuple[list[Definition], list[Definition], int]:
    prod_files = [p for p in iter_blood_files(root, ("app", "pkg")) if not is_test_file(p)]
    test_files = [p for p in iter_blood_files(root, ("app", "pkg")) if is_test_file(p)]

    definitions: list[Definition] = []
    prod_counts: Counter[str] = Counter()
    test_counts: Counter[str] = Counter()

    for path in prod_files:
        raw = path.read_text(encoding="utf-8")
        stripped = strip_comments_and_strings(raw)
        prod_counts.update(IDENT_RE.findall(stripped))

        rel = path.relative_to(root).as_posix()
        # Only audit library definitions under pkg/*/*.blood (not app/*)
        parts = path.relative_to(root).parts
        if len(parts) >= 3 and parts[0] == "pkg":
            definitions.extend(extract_definitions(stripped, rel))

    for path in test_files:
        raw = path.read_text(encoding="utf-8")
        stripped = strip_comments_and_strings(raw)
        test_counts.update(IDENT_RE.findall(stripped))

    # Subtract each symbol's own declaration occurrence(s) in prod files.
    def_counts: Counter[str] = Counter(d.name for d in definitions)

    zero_ref: list[Definition] = []
    test_only: list[Definition] = []

    for d in definitions:
        external_prod_refs = prod_counts[d.name] - def_counts[d.name]
        t_refs = test_counts[d.name]
        if external_prod_refs <= 0:
            if t_refs <= 0:
                zero_ref.append(d)
            else:
                test_only.append(d)

    return zero_ref, test_only, len(definitions)


def print_section(title: str, items: list[Definition]) -> None:
    print(f"=== {title} ({len(items)}) ===")
    if not items:
        print("  (none)")
        return
    for d in items:
        print(f"  {d.file}:{d.line}  {d.kind} {d.display_name}")


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Audit pkg/*/*.blood for dead or test-only definitions."
    )
    parser.add_argument(
        "--root",
        type=Path,
        default=Path(__file__).resolve().parent.parent,
        help="Repository root directory (default: parent of tools/).",
    )
    parser.add_argument(
        "--summary",
        action="store_true",
        help="Print counts summary only.",
    )
    parser.add_argument(
        "--fail-on-dead",
        action="store_true",
        help="Exit with code 1 if any zero-reference dead definition is found.",
    )
    args = parser.parse_args()

    zero_ref, test_only, total_defs = audit_repo(args.root.resolve())

    if args.summary:
        print(
            f"definitions={total_defs} "
            f"zero_ref_dead={len(zero_ref)} "
            f"test_only={len(test_only)}"
        )
    else:
        print_section("Zero-reference dead definitions", zero_ref)
        print()
        print_section("Test-only library definitions", test_only)
        print()
        print(
            f"Summary: definitions={total_defs}, "
            f"zero_ref_dead={len(zero_ref)}, "
            f"test_only={len(test_only)}"
        )

    if args.fail_on_dead and zero_ref:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
