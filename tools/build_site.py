#!/usr/bin/env python3
"""Generates `site/data/curriculum.js` from all 36 `corpus/` specification chapters."""

from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CORPUS_DIR = ROOT / "corpus"
OUT_PATH = ROOT / "site" / "data" / "curriculum.js"

TIERS = [
    {
        "index": 0,
        "id": "tier-1",
        "short": "Tier 1",
        "title": "Values, Bindings & Expressions",
        "range": (1, 6),
    },
    {
        "index": 1,
        "id": "tier-2",
        "short": "Tier 2",
        "title": "Control Flow & Narrowing",
        "range": (7, 11),
    },
    {
        "index": 2,
        "id": "tier-3",
        "short": "Tier 3",
        "title": "Functions, Closures & Polymorphism",
        "range": (12, 16),
    },
    {
        "index": 3,
        "id": "tier-4",
        "short": "Tier 4",
        "title": "Objects, Arrays, Maps & Aliasing",
        "range": (17, 21),
    },
    {
        "index": 4,
        "id": "tier-5",
        "short": "Tier 5",
        "title": "Prototypes, Classes & this",
        "range": (22, 26),
    },
    {
        "index": 5,
        "id": "tier-6",
        "short": "Tier 6",
        "title": "Exceptions, Async & Built-ins",
        "range": (27, 31),
    },
    {
        "index": 6,
        "id": "tier-7",
        "short": "Tier 7",
        "title": "Modules, Interop & Host Environments",
        "range": (32, 36),
    },
]

STRICT_THROWS_DEMO = """// Toggle `--strict-throws` in the top bar to see how potential (`may throw`)
// exceptions are promoted to errors while guarded calls stay 0-error!

function divide(a, b) {
  // @throws: RangeError
  if (b === 0) throw new RangeError("div by zero");
  return a / b;
}

// SAFE even under --strict-throws: `x > 0` and `x !== 0` disjointly exclude `b === 0`!
function safePositiveRatio(x) {
  if (typeof x === "number" && x > 0) {
    return divide(10, x);
  }
  return 0;
}

function safeNonZeroRatio(x) {
  if (typeof x === "number" && x !== 0) {
    return divide(10, x);
  }
  return 0;
}

const ok1 = safePositiveRatio(4);
//    ^? number: 2.5
const ok2 = safeNonZeroRatio(-2);
//    ^? number: -5

// UNSAFE under --strict-throws: `x >= 0` still permits `x === 0`!
// Try changing `x >= 0` below to `x > 0` and watch the diagnostic disappear live.
function maybeZeroRatio(x) {
  if (typeof x === "number" && x >= 0) {
    return divide(10, x);
  }
  return 0;
}

maybeZeroRatio(Math.random());
"""


def parse_focus_map() -> dict[str, str]:
    readme = (CORPUS_DIR / "README.md").read_text(encoding="utf-8")
    focus_map: dict[str, str] = {}
    for line in readme.splitlines():
        m = re.match(r"^\|\s*\d+\s*\|\s*`([^`]+)`\s*\|\s*(.+?)\s*\|$", line.strip())
        if m:
            focus_map[m.group(1)] = m.group(2).strip()
    return focus_map


def tier_for_num(num: int) -> dict:
    for t in TIERS:
        lo, hi = t["range"]
        if lo <= num <= hi:
            return t
    raise ValueError(f"No tier for chapter {num}")


def parse_readme_title(md: str, fallback: str) -> str:
    for line in md.splitlines():
        s = line.strip()
        if s.startswith("# "):
            raw = s[2:].strip()
            raw = re.sub(r"^\d+\s*[—–-]\s*", "", raw)
            return raw.strip()
    return fallback


def read_vfile(chapter_dir: Path, filename: str) -> dict[str, str]:
    return {
        "path": f"/{filename}",
        "content": (chapter_dir / filename).read_text(encoding="utf-8"),
    }


def detect_source_type(chapter_dir: Path, slug: str) -> str:
    if slug in {
        "32_es_modules_and_exports",
        "33_dynamic_import_and_commonjs",
        "34_jsdoc_and_dts_interop",
        "36_html_scripts_and_dom",
    }:
        return "auto"
    test_file = chapter_dir / "examples_test.blood"
    if test_file.exists():
        txt = test_file.read_text(encoding="utf-8")
        if ".Script" in txt and ".Module" not in txt:
            return "script"
    return "module"


def build_presets(chapter_dir: Path, slug: str, source_type: str) -> list[dict]:
    if slug == "32_es_modules_and_exports":
        return [
            {
                "id": "showcase",
                "label": "Working Showcase",
                "kind": "showcase",
                "sourceType": "auto",
                "strictThrows": False,
                "activePath": "/examples.js",
                "files": [
                    read_vfile(chapter_dir, "examples.js"),
                    read_vfile(chapter_dir, "math_lib.js"),
                    read_vfile(chapter_dir, "reexport.js"),
                    read_vfile(chapter_dir, "cycle_even.js"),
                    read_vfile(chapter_dir, "cycle_odd.js"),
                    read_vfile(chapter_dir, "package.json"),
                ],
            },
            {
                "id": "errors",
                "label": "Caught Bugs & Crashes",
                "kind": "errors",
                "sourceType": "auto",
                "strictThrows": False,
                "activePath": "/errors.js",
                "files": [
                    read_vfile(chapter_dir, "errors.js"),
                    read_vfile(chapter_dir, "math_lib.js"),
                    read_vfile(chapter_dir, "package.json"),
                ],
            },
        ]

    if slug == "33_dynamic_import_and_commonjs":
        return [
            {
                "id": "showcase",
                "label": "CommonJS & Cycles",
                "kind": "showcase",
                "sourceType": "auto",
                "strictThrows": False,
                "activePath": "/examples.cjs",
                "files": [
                    read_vfile(chapter_dir, "examples.cjs"),
                    read_vfile(chapter_dir, "cjs_helper.cjs"),
                    read_vfile(chapter_dir, "cycle_a.cjs"),
                    read_vfile(chapter_dir, "cycle_b.cjs"),
                ],
            },
            {
                "id": "dynamic-import",
                "label": "Dynamic import()",
                "kind": "showcase",
                "sourceType": "auto",
                "strictThrows": False,
                "activePath": "/dyn_examples.mjs",
                "files": [
                    read_vfile(chapter_dir, "dyn_examples.mjs"),
                    read_vfile(chapter_dir, "esm_target.mjs"),
                ],
            },
            {
                "id": "errors",
                "label": "Caught Bugs & Crashes",
                "kind": "errors",
                "sourceType": "auto",
                "strictThrows": False,
                "activePath": "/errors.cjs",
                "files": [
                    read_vfile(chapter_dir, "errors.cjs"),
                    read_vfile(chapter_dir, "cjs_helper.cjs"),
                ],
            },
        ]

    if slug == "34_jsdoc_and_dts_interop":
        return [
            {
                "id": "showcase",
                "label": "Working Showcase",
                "kind": "showcase",
                "sourceType": "auto",
                "strictThrows": False,
                "activePath": "/examples.js",
                "files": [
                    read_vfile(chapter_dir, "examples.js"),
                    read_vfile(chapter_dir, "types.d.ts"),
                    read_vfile(chapter_dir, "types.js"),
                ],
            },
        ]

    if slug == "36_html_scripts_and_dom":
        return [
            {
                "id": "showcase",
                "label": "HTML + Import Map + DOM",
                "kind": "showcase",
                "sourceType": "auto",
                "strictThrows": False,
                "activePath": "/examples.html",
                "files": [
                    read_vfile(chapter_dir, "examples.html"),
                    read_vfile(chapter_dir, "widget.js"),
                ],
            },
            {
                "id": "errors",
                "label": "Caught Bugs & Crashes",
                "kind": "errors",
                "sourceType": "auto",
                "strictThrows": False,
                "activePath": "/errors.html",
                "files": [
                    read_vfile(chapter_dir, "errors.html"),
                ],
            },
        ]

    presets: list[dict] = [
        {
            "id": "showcase",
            "label": "Working Showcase",
            "kind": "showcase",
            "sourceType": source_type,
            "strictThrows": False,
            "activePath": "/examples.js",
            "files": [read_vfile(chapter_dir, "examples.js")],
        }
    ]
    if (chapter_dir / "errors.js").exists():
        presets.append(
            {
                "id": "errors",
                "label": "Caught Bugs & Crashes",
                "kind": "errors",
                "sourceType": source_type,
                "strictThrows": False,
                "activePath": "/errors.js",
                "files": [read_vfile(chapter_dir, "errors.js")],
            }
        )
    if slug == "28_exception_rows_and_pruning":
        presets.append(
            {
                "id": "strict",
                "label": "Strict Throws (--strict-throws)",
                "kind": "strict",
                "sourceType": "script",
                "strictThrows": True,
                "activePath": "/strict_throws.js",
                "files": [{"path": "/strict_throws.js", "content": STRICT_THROWS_DEMO}],
            }
        )
    return presets


def main() -> None:
    focus_map = parse_focus_map()
    chapter_dirs = sorted(
        p for p in CORPUS_DIR.iterdir() if p.is_dir() and re.match(r"^\d\d_", p.name)
    )
    if len(chapter_dirs) != 36:
        raise RuntimeError(f"Expected 36 corpus chapters, found {len(chapter_dirs)}")

    chapters = []
    for cdir in chapter_dirs:
        slug = cdir.name
        num_str = slug[:2]
        num = int(num_str)
        tier = tier_for_num(num)
        md = (cdir / "README.md").read_text(encoding="utf-8")
        title = parse_readme_title(md, slug[3:].replace("_", " ").title())
        source_type = detect_source_type(cdir, slug)
        presets = build_presets(cdir, slug, source_type)
        chapters.append(
            {
                "id": slug,
                "number": num_str,
                "title": title,
                "tierIndex": tier["index"],
                "tierShort": tier["short"],
                "tierTitle": tier["title"],
                "focus": focus_map.get(slug, ""),
                "markdown": md,
                "sourceType": source_type,
                "presets": presets,
            }
        )

    payload = {
        "tiers": [
            {
                "index": t["index"],
                "id": t["id"],
                "short": t["short"],
                "title": t["title"],
            }
            for t in TIERS
        ],
        "chapters": chapters,
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    js_text = (
        "// Auto-generated by tools/build_site.py from corpus/01_*..36_*. Do not edit by hand.\n"
        f"export const CURRICULUM = {json.dumps(payload, indent=2, ensure_ascii=False)};\n"
    )
    OUT_PATH.write_text(js_text, encoding="utf-8")
    total_presets = sum(len(c["presets"]) for c in chapters)
    print(f"generated {OUT_PATH.relative_to(ROOT)}: {len(chapters)} chapters, {total_presets} interactive presets")


if __name__ == "__main__":
    main()
