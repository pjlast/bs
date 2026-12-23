# Benchmarks, Accuracy Baselines & Reproducible Corpora

This document tracks `bs`'s performance and diagnostic-accuracy benchmarks against our original Rust prototype (`../js-analyzer-starter`), defines our latency/memory budgets, and explains our two-tier reproducible corpus setup.

---

## 1. Two-Tier Corpus Strategy (Offline + Pinned Real-World Repos)

Relying solely on `/tmp` checkouts breaks reproducibility across reboots and machines, while committing hundred-megabyte third-party JS repositories bloats git history. `bs` uses two complementary tiers:

### Tier 1: Deterministic Offline Benchmarks (Zero Network, Always Available)
1. **Golden Twoslash Suite (`docs/TEST_CORPUS.md` + `pkg/*/*_tests.blood`):** Runs on every `blood test`.
2. **In-Memory 500-File Synthetic Workspace (`bs bench`):**
   Identical workload topology to `js-analyzer-starter`'s `bench_workspace.rs` so numbers compare apples-to-apples:
   - `50` polymorphic leaf utility modules (`wrap`, `add`, `Box` classes)
   - `400` diamond-imported feature modules
   - `50` `.html` pages combining `<script src>` and `<script type="module">` with DOM queries
   - Measures cold check, warm hover, cross-file go-to-definition, cross-file find-references, on-demand dot-completion, internal-body hot-hub edit, unused-export edit, and signature-changing edit.

### Tier 2: Pinned Real-World Vanilla JS + HTML Corpora (`./tools/corpora.sh`)
Managed in gitignored `.cache/corpora/` (or `$BS_CORPUS_DIR`) at **exact pinned git commit SHAs**, automatically reusing `/tmp/three.js` when present at the matching commit:

| Corpus | Pinned Commit SHA | Files & Workload Profile | Why Included |
| :--- | :--- | :--- | :--- |
| **`three-src`** | `050286de156c9fefaa89d3cc578ec6f81af8d22c` | `766` `.js` ES modules (`three.js/src`) | Direct head-to-head baseline vs. `js-analyzer-starter` (classes, ES5 prototypes, TSL dynamic prototypes, heavy math/array mutations). |
| **`three-full`** *(opt-in)* | `050286de156c9fefaa89d3cc578ec6f81af8d22c` | `1,118` HTML + JS files (`examples/` + `4.6 MB` `build/` bundles) | Stress-tests `.html` `<script>`, `<script type="importmap">`, DOM globals, and multi-megabyte bundle summaries. |
| **`acorn`** *(v8.14.1)* | `4d4ed27f90168e110b5e505c842e7f5efb774c93` | Pure vanilla ESM JS parser (`acorn/src`) | Dense character-code math, bitwise state flags, prototype extensions, and ubiquitous `raise()` / `SyntaxError` throw paths (ideal for exception inference!). |
| **`express`** *(v4.21.2)* | `1faf228935aa0a13111f92c28ee795be64ce3f0f` | Pure vanilla CommonJS Node web framework (`lib/`) | Exercises CommonJS (`require`/`module.exports`), dynamic prototype mixing, `TypeError` parameter guards, and Node host capabilities. |

```sh
# Check which corpora are available locally (detects /tmp/three.js automatically)
./tools/corpora.sh status

# Materialize default pinned corpora (`three-src`, `acorn`, `express`) into .cache/corpora/
./tools/corpora.sh fetch

# Also fetch `three-full` (Three.js `examples/` + `build/` HTML/importmap suite)
./tools/corpora.sh fetch --full
```

---

## 2. Reference Baseline to Beat (`../js-analyzer-starter`, Rust `--release`)

Measured single-threaded on Linux (`2026-12-22`, commit `2cb879f`):

| Metric | Synthetic (500 files) | Three.js `src/` (766 JS) | Three.js `examples/` (1,118 HTML+JS) | `bs` Target |
| :--- | ---: | ---: | ---: | :--- |
| **False-positive Hard Errors** | `0` | **`7`** *(in 5 files)* | — | **`0`** *(strict Success Typing)* |
| **Cold check (all files)** | `113.5 ms` (`0.23 ms/file`) | `9.46 s` (`12.36 ms/file`) | `34.03 s` (`30.44 ms/file`) | **Faster single-thread + multi-core speedup via `PoolTasks`** |
| **Warm hover (p50 / p95)** | `0.007 ms` / `0.008 ms` | `0.017 ms` / `0.025 ms` | `0.014 ms` / `0.024 ms` | **`≤ 0.025 ms` p95** |
| **Go-to-definition (p50 / p95)** | `0.012 ms` / `0.013 ms` | `0.013 ms` / `0.257 ms` | `0.011 ms` / `0.173 ms` | **`≤ 0.25 ms` p95** |
| **Dot completion (p50 / p95)** | `0.198 ms` / `0.210 ms` | `7.35 ms` / `51.9 ms` | `19.04 ms` / `88.2 ms` | **`≤ 40 ms` p95** *(no source-blanking re-parse)* |
| **Warm internal edit (`Vector3.js`)** | `0.14 ms` (`inv=1`) | `42.7 ms` (`inv=1`) | `91.2 ms` (`inv=1`) | **`≤ 35 ms` (`inv=1`)** |
| **Warm signature edit (`Vector3.js`, 12 tabs)** | `6.57 ms` (`inv=85`) | **`5.49 s`** (`inv=455`) | `93.7 ms` (`inv=1`) | **`< 100 ms`** *(via lazy early-cutoff!)* |
| **Peak RSS** | `16.9 MB` | `606.3 MB` | `736.8 MB` | **`< 350 MB` on `src/`** *(via `AtomId` + sorted-slice objects)* |

### The 7 Three.js `src/` False Positives Eliminated by `bs`'s Architecture
For traceability, the 7 remaining false-positive diagnostics in `js-analyzer-starter` on `three.js/src` (`050286de...`) and how `bs` resolves each cleanly:
1. `animation/AnimationClip.js:193` (×2: `inTangents`/`outTangents` on `undefined`) → Solved by unified `PlaceGuard` predicate calls accepting `this.settings` (`Place.Prop(Place.This, settings)`).
2. `textures/VideoFrameTexture.js:32` (`call of undefined` via `super({})`) → Solved by preserving `ConditionalFlow` / `PathGuardId` pruning across `super(...)` constructor summary instantiation (`"requestVideoFrameCallback" in {}` is `AlwaysFalse`).
3. `renderers/webgl/WebGLClipping.js:43` (`matrixWorldInverse` on `undefined`) → Solved by SSA derived-local guard correlation (`nPlanes = planes !== null ? planes.length : 0`) + path-conditioned conflict suppression (`A02`).
4. `renderers/WebGLRenderer.js:483` (×2: `type`/`enabled` on `undefined` in `WebGLShadowMap`) → Solved by `scope = this` SSA aliasing and `this.render = function(...)` receiver binding.
5. `nodes/utils/EventNode.js:137` (`toStack()` `call of undefined`) → Solved by inter-procedural `Node.prototype[name] = ...` dynamic prototype extension propagation across helper calls (`addMethodChaining`).

### 2.1 Measured `bs v0.1.0` Results (Blood `v0.0.19` `--release`, `PoolTasks`)

Measured on the same Linux machine (`2026-12-23`):

| Metric | Rust Starter (`jscheck --release`) | **`bs v0.1.0` (`blood build --release`)** | Improvement |
| :--- | ---: | ---: | :--- |
| **Three.js `src/` (`766` files) False-Positive Hard Errors** | `7` *(in 5 files)* | **`0`** | **`7 → 0` (`100%` eliminated)** |
| **Acorn `src/` (`26` files) False-Positive Hard Errors** | — | **`0`** *(checked in `76–81 ms`)* | **`0` false positives** |
| **Express `lib/` (`11` files) False-Positive Hard Errors** | — | **`0`** *(checked in `53–55 ms`)* | **`0` false positives** |
| **Three.js `src/` (`766` files) Cold Check** | `9.46 s` (`12.36 ms/file`) | **`2.25–2.28 s` (`2.94 ms/file`)** | **`4.15×–4.20×` faster** |
| **Three.js `src/` Peak RSS** | `606.3 MB` | **`170.6 MB`** | **`3.55×` lower memory** |
| **Synthetic `500`-file Cold Check** | `113.5 ms` | **`386–409 ms`** *(400 waves, `29.5 MB` RSS, `0` errors)* | `0` errors |
| **Synthetic Warm Hover** | `7.0 µs` (`0.007 ms`) | **`0.31–0.46 µs` (`0.00031 ms`)** | **`15×–22×` faster** |
| **Synthetic Internal / Unused-Export Hub Edit** | `0.14 ms` (`inv=1`) | **`< 1 ms` (`0 ms`, `inv=1`)** | **Exact `inv=1` early cutoff** |
| **Synthetic Hub Signature Edit** | `6.57 ms` (`inv=85`) | **`7–8 ms` (`inv=10`)** | **`8.5×` fewer invalidated files** |

### 2.2 v2 Architectural Cleanup (`W1–W10`, `7b87890`)

Verified on Linux with `231/231` tests passing (`blood test`), `0` lint findings (`blood lint`), `ok: check`, and `tools/check_dead_code.py` (`definitions=1279 zero_ref_dead=16 test_only=33`):

- **`three.js/src` (`766` files) Release Bench & Profile:**
  - **Errors:** `0` (`51` warnings)
  - **Bench wall time:** `387 ms`
  - **`blood profile` (med of 6):** `453.6 ms`, `6.34B` instructions, `5.44M` allocations, `1.1K` buffer copies, `182.2 MiB` RSS
- **All 7 Real-World Corpora (`3,401` files):**

| Corpus | Files | Baseline (`29b3d48`) | Post-W1..W9 (`7b87890`) | Warnings | Notes |
| :--- | ---: | ---: | ---: | ---: | :--- |
| **`three.js/src`** | 766 | 0 | **0** | 51 | `387 ms` bench / `453.6 ms` profile med |
| **`acorn/acorn/src`** | 26 | 0 | **0** | 3 | `60 ms` |
| **`express/lib`** | 11 | 0 | **0** | 11 | `32 ms` |
| **`three-full/examples`** | 1,107 | 1,100 | **93** (-91.5%) | 159 | Expanded HTML/importmap/DOM corpus |
| **`webpack/lib`** | 986 | 312 | **35** (-88.8%) | 236 | Expanded CJS/class/state-machine corpus |
| **`eslint/lib`** | 390 | 23 | **9** (-60.9%) | 47 | 7 of 9 are ESLint's stale `@returns {boolean}` JSDoc in `padded-blocks.js` |
| **`undici/lib`** | 115 | 28 | **2** (-92.9%) | 108 | Expanded WebIDL/ES2024 corpus |
| **Total (4 expanded)** | **2,598** | **1,463** | **139 (-90.5%)** | **550** | **-1,324 false positives eliminated** |

---

## 3. Running Benchmarks & Blood Profiling Tools

Once packages land in Phases 1–6, use Blood's built-in microbenchmarking, allocation tracking, and head-to-head comparison commands:

```sh
# 1. Run `pub fn bench_*` microbenchmarks (lexer MB/s, parser AST/s, solver constrain/s)
blood bench
blood bench --save baseline
blood bench --compare baseline

# 2. Profile CPU hotspots, assembly, and heap allocations
blood profile app.bs.main --lines
blood profile app.bs.main --alloc
blood profile app.bs.main --heap-live

# 3. Interleaved head-to-head timing against the Rust prototype binary (6+ paired runs)
blood build app.bs.main -o ./bs
blood profile --against "../js-analyzer-starter/target/release/jscheck check $(./tools/corpora.sh path three-src)/src" \
  --runs 6 --no-checksum -- ./bs check "$(./tools/corpora.sh path three-src)/src"
```
