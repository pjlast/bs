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

---

## 4. 5-Layer Differential V8, Metamorphic, Conformance & Ablation Proof Scorecard

Every soundness, precision, recall, and conformance claim made by `bs` is enforced continuously via [`./tools/verify_all.sh`](./SOUNDNESS_VERIFICATION_PLAN.md) (`--fast` pre-commit gate and `--full` pre-release proof suite):

| Proof Layer | Verification Harness | Scope & Oracle | Verified Result |
| :--- | :--- | :--- | :--- |
| **Layer 1A — Internal Invariants** | `bs check --verify-invariants` (`pkg/check/verify_invariants.blood`) | Proof-Set ↔ Pretty-Printer consistency, diagnostic dedup, `ModuleSummary` hygiene, diamond `ClassId` graft idempotence, `EpistemicStats` sum identities | **`0` traps** across `607` unit tests, `28` repositories, `54,111` `test262` files, and `55,200+` fuzzer seeds |
| **Layer 1B — Exhaustive V8 Guard Table** | `tools/gen_v8_guard_truth_table.mjs` + `pkg/types/guard_v8_table_tests.blood` | `32` concrete Node V8 runtime value classes (`NaN`, `-0`, `0n`, `Symbol`, `null`, `undefined`, getters, arrays, classes) × `140` `GuardNode` predicates | **`5,040 / 5,040` (`100.0%`)** exact Kleene agreement (`0` discrepancies, including `GuardOutcome.AlwaysThrows`) |
| **Layer 2 — Differential V8 Runtime Soundness** | `node tools/fuzz_v8_soundness.mjs --iterations 50000` | In-process `site/wasm/bs.wasm` + `node:vm` checking value inhabitation (`v ∈ γ(bs_type)`), `unreachable_code` deadness, `throws` completeness, zero-FP clean runs, and native `./bs` parity | **`50,000 / 50,000` (`0` counterexamples)** + **`200 / 200` (`0` parity failures)** (`~1,280` seeds/s) |
| **Layer 3 — Metamorphic Soundness Laws** | `node tools/fuzz_metamorphic.mjs --iterations 5000` | `M1` JSDoc Non-Masking (`36,488` variants), `M2` 5-layout ESM / CommonJS / Diamond / Cyclic / HTML-`<script>` Split Equivalence (`22,461` variants), `M3` Dynamic Monotonicity & Call-Site Isolation (`10,000` checks) | **`5,000 / 5,000` (`0` violations)** across **`68,949`** transformed program checks |
| **Layer 4 — Incremental LSP Equivalence** | `python3 tools/fuzz_lsp_incremental.py --episodes 200` | Stateful JSON-RPC `bs lsp` (`didOpen`, `didChange` body/signature/cycle, new-file creation, `didClose` overlay revert) vs. cold `bs check --format=json` | **`200 / 200` episodes (`1,000` cold-oracle checks, `0` divergences)** |
| **Layer 5A — Official TC39 `test262`** | `python3 tools/test262_runner.py --check-floors` | `54,111` official TC39 `test262` files (`36,010` positive ES2024 parse, `26,980` positive non-`eval` runtime, `4,351` negative parse/early, `17` negative runtime) | **`0` traps**, **`99.98%`** (`36,002/36,010`) positive ES2024 parse, **`96.39%`** (`26,006/26,980`) clean positive runtime |
| **Layer 5B — 28-Repo Ratchet & Blind Holdout** | `./tools/corpora.sh check [--holdout]` | `18` primary JS/HTML corpora (`4,927` files) + `10` untouched pure-JS holdout repositories (`semver`, `chalk`, `ws`, `cheerio`, `p-limit`, `minimist`, `dotenv`, `nanoevents`, `kleur`, `acorn-walk`) with `max_unexplained_unknown` & `max_dynamic_pct` ratchets | **`28 / 28` `PASS`** (`10/10` holdouts at **`0` non-JSDoc errors** & `0` repo-specific heuristics; `13/18` primary at **`0` non-JSDoc errors**) |
| **Layer 5C — Mutation & Historical Bug Recall** | `tools/mutation_recall.py` + `tools/historical_bugs.py` | `80` seeded mutants across 8 crash categories (`M1`–`M8`) on 5 repos + `45` bi-directional (`buggy/` + `fixed/`) real-world JS bug-fix pairs verified against Node V8 | **`80 / 80` (`100.0%`)** mutation recall (`0` false negatives) + **`42 / 45` (`93.3%`, `0` post-fix FPs)** historical bugs solved |

### 4.1 TC39 `test262` ES2024 Conformance Scorecard (`benchmarks/test262_scorecard.json`)

Evaluated against `.cache/test262` (`54,111` files discovered; `13,698` Stage < 4 / Annex B / Intl402 / staging files excluded transparently) with `--verify-invariants` enabled:

| Bucket | Metric | Result | Process / Invariant Traps |
| :--- | :--- | ---: | ---: |
| **1. Parser (positive ES2024)** | Clean (`0` syntax errors) | **`36,002 / 36,010` (`99.98%`)** | **`0`** |
| **1. Parser (negative parse/early)** | Caught (`>= 1` syntax/early error) | `1,378 / 4,351` (`31.67%`) | **`0`** |
| **2. Positive Runtime (Zero-FP Gate)** | Clean (`0` Tier-1 runtime crash errors) | **`26,006 / 26,980` (`96.39%`)** | **`0`** |
| **3. Negative Runtime (`TypeError` / `ReferenceError` / `RangeError`)** | Caught (`Tier-1` / `--strict-throws`) | `9 / 17` (`52.94%`; **`100%`** on `TypeError` & `RangeError`) | **`0`** |

### 4.2 Blind 10-Repository Pure-JS Holdout Scorecard (`./tools/corpora.sh check --holdout`)

Evaluated cold with `--verify-invariants` and zero repository-specific identifier or file-path heuristics (`AGENTS.md` §3.4):

| Holdout Repository | Non-JSDoc Tier-1 Errors | Total Errors | Warnings | Unexplained `Unknown` | `Dynamic` % | Status |
| :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| **`semver`** | **0** | **0** | 0 | **0** | `1.5%` | **PASS** |
| **`chalk`** | **0** | **0** | 0 | **0** | `8.9%` | **PASS** |
| **`ws`** | **0** | **0** | 0 | 60 | `6.9%` | **PASS** |
| **`cheerio`** | **0** | 1 *(upstream `css.js` JSDoc)* | 1 | 17 | `13.5%` | **PASS** |
| **`p-limit`** | **0** | **0** | 0 | **0** | `17.4%` | **PASS** |
| **`minimist`** | **0** | **0** | 0 | **0** | `1.4%` | **PASS** |
| **`dotenv`** | **0** | **0** | 0 | **0** | `8.1%` | **PASS** |
| **`nanoevents`** | **0** | **0** | 0 | **0** | **`0.0%`** | **PASS** |
| **`kleur`** | **0** | **0** | 0 | **0** | `5.5%` | **PASS** |
| **`acorn-walk`** | **0** | **0** | 0 | 9 | **`0.0%`** | **PASS** |
| **Total (`10 / 10` Holdouts)** | **`0`** | **`1`** | **`1`** | **`86`** (`7/10` at `0`) | — | **`10 / 10` PASS** |

### 4.3 Quantitative Feature-Ablation Proof (`benchmarks/ablation_scorecard.json`)

Generated by [`python3 tools/ablation_report.py --markdown`](../tools/ablation_report.py) across the 10 `--quick` real-world corpora (`1,775` files including `three.js/src`, `eslint/lib`, `axios/lib`, `undici/lib`, `dayjs/src`, `chartjs/src`, `express/lib`, `acorn/src`, `koa/lib`, `commander/lib`), real-repo mutation testing, and the 45-pair historical OSS bug-fix benchmark:

| Configuration | 10-Repo Non-JSDoc Errs | 10-Repo Total Errs | 10-Repo Warnings | 10-Repo `--strict-throws` Errs | Mutation Recall | Historical Solved (Post-Fix FPs) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Full `bs` (All 4 Pillars Active)** | **5** | **249** | **17** | **459** | **69/69 (100.0%)** | **42/45 (0 FPs)** |
| `--ablate-no-alloc-strong` (Weak `AllocId` Only) | 5 (+0) | 261 (+12) | 37 (+20) | 435 (-24) | 69/69 (100.0%) | **35/45** (0 FPs, **-7 solved**) |
| `--ablate-no-place-guards` (No Kleene Narrowing) | **335 (+330)** | **701 (+452)** | 13 (-4) | **905 (+446)** | **65/69 (94.2%)** | **30/45 (7 FPs, -12 solved)** |
| `--ablate-no-throw-pruning` (Unconditional Throws) | 5 (+0) | 249 (+0) | **165 (+148)** | **607 (+148)** | **65/69 (94.2%)** | **41/45 (1 FP)** |
| `--ablate-no-projected-from` (No `projected_from`) | **43 (+38)** | **291 (+42)** | 17 (+0) | **510 (+51)** | 69/69 (100.0%) | 42/45 (0 FPs) |

Every single pillar earns its complexity quantitatively:
- **`AllocId` Strong Updates** prevent `+12` false JSDoc contract errors and `+20` (`+118%`) false warnings on stepwise object/array builders while catching **`+7` additional real historical JS bugs** (`35/45 → 42/45`).
- **Unified 3-Valued Kleene Place & Interval Narrowing** eliminates **`330` false Tier-1 runtime crash errors** (`335 → 5`, **98.5% reduction**) and **`452` total false errors** while lifting mutation recall (`94.2% → 100.0%`) and historical bugs solved (`30/45` with `7` post-fix FPs → `42/45` with **`0` post-fix FPs**).
- **Call-Site `ConditionalThrow` Guard Pruning** eliminates **`148` phantom `may_throw` warnings** (`165 → 17`, **89.7% reduction**) and **`148` `--strict-throws` false positives** while proving `AlwaysTrue` call-site throws guaranteed (`94.2% → 100.0%` mutation recall).
- **`VarState.projected_from` Open-Parameter Projection Tracking** eliminates **`38` false Tier-1 crash errors** (`43 → 5`, **88.4% reduction**) on idiomatic JS fallback destructuring (`const { nested } = opts || {}`) without sacrificing any concrete crash recall (`100.0%` mutation recall preserved).

```sh
# Run mandatory pre-commit verification gate (~35s)
./tools/verify_all.sh --fast

# Run full 5-layer pre-release soundness & conformance proof suite
./tools/verify_all.sh --full
```
