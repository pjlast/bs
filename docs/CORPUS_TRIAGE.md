# Real-World Corpus Triage & Remaining Remediation Plan

## 0. Current Milestone (Round 6 — 5-Layer Differential V8 Soundness, 28-Repo Epistemic Ratchet, Blind Holdouts & TC39 `test262` Conformance)

Following full implementation of [`docs/SOUNDNESS_VERIFICATION_PLAN.md`](./SOUNDNESS_VERIFICATION_PLAN.md) Layers 1–5 and remediation of every soundness and ES2024 conformance edge case uncovered (**`607/607` Blood tests passing**, `0` lint findings, `ok: check`, **65/65 interactive Wasm tutorial presets & 455 Twoslash pills passing**, and all 7 Exit Criteria green under [`./tools/verify_all.sh --full`](../tools/verify_all.sh)):

- **`28 / 28` Real-World Repositories Passing Hard Epistemic & Precision Ratchets (`18` Primary + `10` Blind Holdouts, `0` Traps):**
  - `./tools/corpora.sh check` now enforces `--verify-invariants`, `max_non_jsdoc`, `max_total`, `max_wall_ms`, **`max_unexplained_unknown`**, and **`max_dynamic_pct`** across all 18 primary repositories (`13/18` at `0` non-JSDoc errors) **and** 10 untouched blind pure-JS holdout repositories (`semver`, `chalk`, `ws`, `cheerio`, `p-limit`, `minimist`, `dotenv`, `nanoevents`, `kleur`, `acorn-walk` — **`10/10` at `0` non-JSDoc Tier-1 errors** and `0` repository-specific heuristics per `AGENTS.md` §3.4).
  - Restored ESM/CommonJS `EpistemicStats` symmetry by walking pre-grafted `require_seeds` and `imported_jsdoc_{types,values}` alongside ESM `imported_seeds` in `collect_open_poly_roots`, and excluded post-fixpoint `.ToPrimitiveCoercion` obligations from `MAX_DEFERRED_CONSTRAINTS` watcher slots (`three-js` `dynamic_pct = 10.3% <= 10.9%`, `webpack` `graft_nodes: 218 → 0`).
- **Differential V8, Guard Truth-Table, Metamorphic & Incremental LSP Proofs (`0` Counterexamples / Divergences):**
  - **`5,040 / 5,040` (`100.0%`)** V8 Guard Truth-Table verification across 32 concrete runtime value classes × 140 `GuardNode` predicates (`pkg/types/guard_v8_table_tests.blood`), introducing 4-valued `GuardOutcome.AlwaysThrows` for throwing `BigInt`/`Symbol` coercions (`isNaN(1n)`, `Symbol() < 5`).
  - **`50,000 / 50,000` (`0` failures)** differential V8 runtime soundness seeds + `200 / 200` native `./bs` ↔ `site/wasm/bs.wasm` parity checks (`tools/fuzz_v8_soundness.mjs`), fixing `try/catch`-scoped upper-bound exception propagation (`upper_bound_caught`), ECMA-262 §10.4.3.5 polymorphic `in_bounds_str_outs` proof propagation, deferred `OrdinaryToPrimitive` `valueOf`/`toString` throw checking (`ToPrimitiveCoercion`), `Object.assign` on TypedArray `.Inter` & ignored primitives, `Solver.cache` `via_var` join provenance clearing (`clear_existing_lower_bound_via_if_needed`), and `--strict-throws` open-parameter dereference checks.
  - **`5,000 / 5,000` (`0` violations)** metamorphic transformations across `68,949` `M1` (JSDoc non-masking), `M2` (5-layout ESM/CJS/Diamond/Cyclic/HTML-`<script>` module splits), and `M3` (dynamic monotonicity & call-site isolation) variants (`tools/fuzz_metamorphic.mjs`), plus **`200 / 200` (`0` divergences)** 25-step stateful incremental `bs lsp` vs. cold `bs check` episodes (`tools/fuzz_lsp_incremental.py`).
- **Official TC39 `test262`, Historical OSS Bug-Fix Recall & Quantitative Feature Ablations:**
  - **TC39 `test262` (`54,111` files, `tools/test262_runner.py --check-floors`):** **`0` traps**, **`99.98%` (`36,002 / 36,010`)** positive ES2024 parser conformance, and **`96.39%` (`26,006 / 26,980`)** positive runtime zero-FP gate after fixing contextual `await`/`yield` parsing outside `async`/generator/module contours, named function expression outer `funcEnv` scoping & sloppy self-writes, named callback captured-write widening across pure higher-order array methods (`[1].every(cb)`), `RegExpMatchArray` `.groups`/`.indices`, `TypedArray.prototype` ES2023/ES2024 methods (`toSorted`, `toReversed`, `with`, `findLast`), and `Object.defineProperty` allocation opening.
  - **Recall & Ablations:** **`80 / 80` (`100.0%`)** real-repo mutation recall (`tools/mutation_recall.py`), **`42 / 45` (`93.3%`, `0` post-fix FPs)** real historical OSS bug-fix pairs solved (`tools/historical_bugs.py`), and quantitative 4-pillar ablation scorecard published in [`docs/BENCHMARKS.md`](./BENCHMARKS.md) §4.3 (`tools/ablation_report.py`).

---

## 0.01 Previous Milestone (Round 5 V8 Soundness, Non-Masking JSDoc & L1i Split — `AUDIT_FEEDBACK_5.md`)

Following full remediation of [`AUDIT_FEEDBACK_5.md`](../AUDIT_FEEDBACK_5.md) §§1–4 (**`567/567` tests passing**, `0` lint findings, `ok: check`, `zero_ref_dead = 6`, **zero traps/crashes across all 18 repositories**, **`80/80` (`100.0%`) mutation recall**, **65/65 interactive Wasm tutorial presets & 455 Twoslash pills passing**):

- **`prettier/src` (587 files) Driven to `0` Non-JSDoc Errors (`4 → 0`, `total_err: 16 → 12`):** Bounded `@template {Bound} T` Skolem delegation, value-identifier `@typedef` (`typeof` fallback), `NullishPropertyRead` non-exhaustive `Var` branch filtering (`undefined | unknown`), and `CrashDedupKey` span deduplication eliminated every remaining false positive in `angular.js` and `ternary-old.js`.
- **`eslint/lib` Cascading Non-JSDoc Errors Eliminated (`padded-blocks.js` `9 → 0`, `no-trailing-spaces.js` `1 → 0`, `eslint-helpers.js` blame span fixed):** Preserving inferred return types when a callee violates its own `@returns` contract and tagging `BodyVerify` conflicts as `error[jsdoc_contract]` reduced `eslint/lib` non-JSDoc errors to **`5`** across 390 files, with **`13/18` repositories at `0` non-JSDoc errors** under exact `/^error(\[|:)/` accounting (`acorn`, `express`, `koa`, `commander`, `chartjs`, `axios`, `undici`, `jquery`, `dayjs`, `marked`, `moment`, `prettier`, `three.js/src`).
- **Two P0 V8 Soundness Holes Closed:** `@returns` / `@type` nullability (`!T` vs JSDoc-3 `T`, `T | undefined` rejecting `null`, non-masking conditional `return null`) and `NaN`-aware `Math.{abs,max,min}` interval bounds (`IntrinsicNumBounds.may_be_nan` + `NumericBinOp.{MathAbs,MathMax,MathMin}`).
- **`100.0%` (`80/80`) Real-Repo Mutation Recall & `< 32 KB` L1i Functions:** Splitting `infer_func.blood` and `infer_call.blood` out of `infer_stmt`/`infer_expr` (`52 KB` / `50 KB` → `< 31.5 KB` max across entire binary) and indexing `TypeArena` in `O(1)` ratcheted `max_wall_ms` downward across all 18 corpora while achieving **`80/80` (`100.0%`)** recall across all 8 mutation categories and all 5 repositories (`0` false negatives).

---

## 0.02 Previous Milestone (Round 4 Authoritative JSDoc & Audit Remediation — `AUDIT_FEEDBACK_4.md`)

Following full remediation of [`AUDIT_FEEDBACK_4.md`](../AUDIT_FEEDBACK_4.md) §§1–4 (`b95d893` → `HEAD`; **`553/553` tests passing**, `0` lint findings, `ok: check`, **zero traps/crashes across all 18 repositories**, **65/65 interactive Wasm tutorial presets & 455 Twoslash pills passing**):

- **Total Tier-1 Errors across all 18 repositories (with authoritative JSDoc contract verification active): `6,292 → 540` (-91.42%).**
- **Non-JSDoc Tier-1 Runtime Crash Errors across all 18 repositories: `18` total — `14/18` full real-world repositories at `0` non-JSDoc Tier-1 errors** (`acorn`, `express`, `koa`, `commander`, `chartjs`, `axios`, `undici`, `jquery`, `dayjs`, `marked`, `lodash`, `moment`, `three.js/src`, `three-full/examples`), and `5` repositories at **`0` total errors** (`acorn`, `jquery`, `dayjs`, `marked`, `moment`).
- **Hard CI Precision & Wall-Clock Ratchet (`./tools/corpora.sh check [--quick]`):** Enforces exact per-repository `(max_non_jsdoc, max_total, max_wall_ms)` and trap-free (`rc < 2`) ceilings across all 18 repositories (`18/18` passing; `--quick` checks 10 core corpora in `~18s`).
- **Zero False-Positive `warning[guaranteed_nan]` Warnings Across All 18 Repositories:** Verified `0` false-positive `guaranteed_nan` warnings across all 18 real-world corpora while catching deterministic non-`NaN` → `NaN` arithmetic bugs without cascading.
- **Epistemic `--stats` Split (`open_poly` vs `unexplained`):** `bs check --stats` distinguishes legitimate open polymorphic parameter expressions (`expr_open_poly`) from unexplained `Unknown` leaks (`expr_unexplained_unknown == 0` enforced in `corpus_gate_tests.blood`).

| Corpus | Files | Non-JSDoc Errors | Total Errors (incl. JSDoc) | Warnings | Wall (`--release`) | Notes |
| :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| `acorn/acorn/src` | 26 | **0** | **0** | **0** | 163 ms | 0 errors, 0 warnings |
| `express/lib` | 11 | **0** | 2 | **0** | 610 ms | 0 runtime errors; 2 upstream JSDoc mismatches |
| `koa/lib` | 8 | **0** | 4 | **0** | 29 ms | 0 runtime errors; 4 upstream JSDoc mismatches |
| `commander/lib` | 6 | **0** | 1 | **0** | 125 ms | 0 runtime errors; 1 upstream JSDoc mismatch |
| `chartjs/src` | 31 | **0** | 7 | **0** | 526 ms | 0 runtime errors; 7 upstream JSDoc mismatches |
| `axios/lib` | 74 | **0** | 12 | **0** | 2.31 s | 0 runtime errors, 0 warnings |
| `undici/lib` | 115 | **0** | 15 | 8 | 1.85 s | 0 runtime errors; 15 genuine upstream JSDoc contract bugs |
| `jquery/src` | 138 | **0** | **0** | 1 | 2.39 s | 0 errors |
| `dayjs/src` | 184 | **0** | **0** | **0** | 1.29 s | 0 errors, 0 warnings (`expr_unexplained_unknown = 0`) |
| `fastify/lib` | 32 | 4 | 4 | 3 | 514 ms | Real latent strict-mode `TypeError` in `decorate.js` (`instance in this`) |
| `marked` | 14 | **0** | **0** | 2 | 293 ms | 0 errors |
| `lodash/lodash.js` | 1 | **0** | 58 | **0** | 1.83 s | 0 runtime errors; 58 JSDoc contract mismatches in 17K-line bundle |
| `eslint/lib` | 390 | 8 | 85 | 4 | 2.84 s | Upstream stale JSDoc & rule AST assumptions |
| `moment/src` | 451 | **0** | **0** | **0** | 2.40 s | 0 errors, 0 warnings |
| `prettier/src` | 587 | 4 | 16 | 10 | 4.76 s | 571+/587 clean |
| `three.js/src` | 766 | **0** | 86 | 1 | 8.23 s | **0 runtime errors**; 86 genuine upstream Three.js JSDoc bugs (`@readonly` writes, missing `@returns`, `Camera` `@abstract` instantiation) |
| `three-full/examples` | 1,107 | **0** | 38 | 93 | 8.57 s | **0 runtime errors** across 1,107 JS + 622 HTML demos |
| `webpack/lib` | 986 | 2 | 214 | 233 | 55.7 s | Down from thousands; 94K-line `syntax-printer.js` checks standalone in `4.7s` |
| **Total (18 repositories)** | **4,927** | **18** | **540** *(was 6,292)* | **355** | **94.7 s** | **14/18 at 0 non-JSDoc errors; 5 at 0 total errors; zero traps** |

### Real-Repo Mutation Recall Scorecard (`tools/mutation_recall.py --repos acorn,express,axios,fastify,three-js --max-per-cat 10 --workers 4 --check-floors`)
- **Overall: `79/80` (`98.8%`) | `INVALID_SYNTAX`: `0` | `TRAP`: `0` | `ANALYZER_FALSE_NEGATIVE`: `0` | `[floors] PASSED`**
- **Per category (7 of 8 at `100.0%`):** `M1_null_deref` `10/10`, `M2_missing_method` `10/10`, `M3_cross_module_bad_arg` `10/10`, `M4_return_null_pollution` `10/10`, `M5_not_callable` `9/10` (`1` `BUDGET_TRUNCATED`), `M6_not_constructor` `10/10`, `M7_operator_crash` `10/10`, `M8_const_tdz_throw` `10/10`.
- **Per repo:** `acorn` `13/13` (`100%`), `express` `10/10` (`100%`), `fastify` `12/12` (`100%`), `three-js` `25/25` (`100%`), `axios` `19/20` (`95%`).

---

## 0.05 Earlier Milestone (External Audit Remediation & 100% Mutation Recall — `AUDIT_FEEDBACK.md`)

Following full remediation of [`AUDIT_FEEDBACK.md`](../AUDIT_FEEDBACK.md) Findings 1–9 (`8a60ce8` → `HEAD`; **`425/425` tests passing**, `0` lint findings, `ok: check`, **zero traps/crashes across all 4,913 files**, **append-only `TypeArena`**, **iterative `instantiate`/`graft` with `instantiate_depth = 0`**):

- **Total Tier-1 Errors across all 17 repositories (4,913 files): `89 → 23 → 13 → 12` (-86.5% vs pre-trust).**
- **14 full real-world repositories at `0` Tier-1 errors:** `webpack/lib` (986), `three.js/src` (766), `prettier/src` (587 — **`1 → 0`**), `moment/src` (451), `eslint/lib` (390), `dayjs/src` (184), `jquery/src` (138), `undici/lib` (115), `axios/lib` (74), `chartjs/src` (31), `acorn/acorn/src` (26), `express/lib` (11), `koa/lib` (8), `commander/lib` (6).
- **8 full repositories at `0` errors AND `0` warnings:** `axios/lib` (`3 → 0`), `moment/src`, `dayjs/src`, `chartjs/src`, `acorn`, `express`, `koa/lib`, `commander/lib`.
- **Audit Multi-Repo Targets Verified:**
  - `axios/lib + undici/lib + eslint/lib` (579 files): **`0` errors, `3` warnings**, **`truncations = 991`** (down from **`362,914`** — **99.73% reduction**, `instantiate_depth = 0`, `graft_nodes = 1`), `dynamic_blind = 9.4%`.
  - `acorn/acorn/src + express/lib` (37 files): **`0` errors, `0` warnings**, **`truncations = 29`**, **`dynamic_blind = 15.7%`** (down from **`69.8%`** via bounded cyclic SCC fixed-point iteration).
  - `three-full/examples` (1,107 files, 622 HTML demos): **`0` non-vendored errors** (`utif.module.js` `0`, `draco_wasm_wrapper.js` `0`, `basis_transcoder.js` `0`; only `7` in vendored `fflate.module.js`).

### Real-Repo Mutation Recall Scorecard (`tools/mutation_recall.py --repos acorn,express,axios,fastify,three-js --max-per-cat 10 --workers 4 --check-floors`)
- **Overall: `80/80` (`100.0%`, up from `79/80` `98.8%`) | `INVALID_SYNTAX`: `0` | `TRAP`: `0` | `ANALYZER_FALSE_NEGATIVE`: `0` | `[floors] PASSED`**
- **Per category (all 8 at `100.0%`):** `M1_null_deref` `10/10`, `M2_missing_method` `10/10`, `M3_cross_module_bad_arg` `10/10` (`90% → 100%`), `M4_return_null_pollution` `10/10`, `M5_not_callable` `10/10`, `M6_not_constructor` `10/10`, `M7_operator_crash` `10/10`, `M8_const_tdz_throw` `10/10`.
- **Per repo (all 5 at `100.0%`):** `acorn` `13/13` (`100%`), `express` `10/10` (`100%`), `axios` `20/20` (`100%`), `fastify` `12/12` (`100%`), `three-js` `25/25` (`100%`).

---

## 0.1 Previous Milestone (Precision, Warning Trust, & Recall Blind-Spot Campaign — `4bd8cad`)

Following Waves 1–4 (`126f4b6` → `4bd8cad`; `0` lint findings, `ok: check`, **zero traps/crashes across all 4,913 files**, **`0` false `unreachable_catch` warnings across all 4,913 files**):

- **Total Tier-1 Errors across all 17 repositories (4,913 files): `89 → 23 → 13` (-85.4% vs pre-trust).**
- **13 full real-world repositories at `0` Tier-1 errors:** `three.js/src` (766), `webpack/lib` (986), `eslint/lib` (390), `undici/lib` (115), `axios/lib` (74), `moment/src` (451), `dayjs/src` (184), `jquery/src` (138), `chartjs/src` (31), `acorn/acorn/src` (26), `express/lib` (11), `koa/lib` (8), `commander/lib` (6).
- **8 full repositories at `0` errors AND `0` warnings:** `three.js/src`, `moment/src`, `dayjs/src`, `chartjs/src`, `acorn`, `express`, `koa/lib`, `commander/lib`.

| Corpus | Files | Errors (`4bd8cad`) | Warnings (`4bd8cad`) | Dynamic % | Concrete Calls % | Notes |
| :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| `three.js/src` | 766 | **0** | **0** | 8.8% | 28.3% | 0 errors, 0 warnings |
| `webpack/lib` | 986 | **0** | 205 | 16.7% | 40.1% | 198 genuine CJS `may_throw`, 6 `for..of` mutation, 1 `floating_promise`, 0 `unreachable_catch` |
| `eslint/lib` | 390 | **0** | 1 | 5.3% | 44.2% | 0 errors (`padded-blocks.js` `7 → 0`) |
| `undici/lib` | 115 | **0** | 1 | 9.4% | 49.6% | 0 errors |
| `axios/lib` | 74 | **0** | 3 | 15.0% | 54.0% | 0 errors |
| `moment/src` | 451 | **0** | **0** | 18.6% | 28.7% | 0 errors, 0 warnings |
| `dayjs/src` | 184 | **0** | **0** | 6.6% | 57.3% | 0 errors, 0 warnings |
| `jquery/src` | 138 | **0** | 1 | 18.0% | 36.6% | 0 errors (`css.js` `2 → 0`) |
| `chartjs/src` | 31 | **0** | **0** | 10.8% | 37.3% | 0 errors, 0 warnings |
| `acorn/acorn/src` | 26 | **0** | **0** | 33.3% | 12.8% | 0 errors, 0 warnings |
| `express/lib` | 11 | **0** | **0** | 34.0% | 27.3% | 0 errors, 0 warnings |
| `koa/lib` | 8 | **0** | **0** | 16.0% | 27.5% | 0 errors, 0 warnings |
| `commander/lib` | 6 | **0** | **0** | 3.4% | 21.3% | 0 errors, 0 warnings |
| `three-full/examples` | 1,107 | **6** | — | 17.9% *(was 24.4%)* | — | **0 non-vendored**: 5 vendored `fflate.module.js` (`astrmify`) + 1 vendored `utif.module.js` |
| `fastify/lib` | 32 | **5** | — | — | — | Real latent strict-mode `TypeError` in `decorate.js` (`instance in this`) |
| `prettier/src` | 587 | **1** | — | — | — | 586/587 at 0 (correlated stack sentinel in `assert-doc.js`) |
| `lodash/lodash.js` | 1 | **1** | — | 4.7% | 68.2% | Dynamic `baseForOwn` prototype mixin loop |
| **Total (17 repositories)** | **4,913** | **13** *(was 89 → 23)* | — | — | — | **13 repos at 0 errors; 8 at 0 errors & 0 warnings; 0 false `unreachable_catch`; zero traps** |

### Real-Repo Mutation Recall Scorecard (`tools/mutation_recall.py --repos acorn,express,axios,fastify,three-js --max-per-cat 10 --workers 4 --check-floors`)
- **Overall: `79/80` (`98.8%`) | `INVALID_SYNTAX`: `0` | `TRAP`: `0` | `ANALYZER_FALSE_NEGATIVE`: `0` | `[floors] PASSED`**
- **Per category:**
  - `M1_null_deref`: `10/10` (`100%`)
  - `M2_missing_method`: `10/10` (`100%`)
  - `M3_cross_module_bad_arg`: `9/10` (`90%`, sole survivor `WebGLProgram` budget-`TRUNCATED`)
  - `M4_return_null_pollution`: `10/10` (`100%`)
  - `M5_not_callable`: `10/10` (`100%`)
  - `M6_not_constructor`: `10/10` (`100%`)
  - `M7_operator_crash`: `10/10` (`100%`)
  - `M8_const_tdz_throw`: `10/10` (`100%`)
- **Per repo:** `acorn` `13/13` (`100%`), `express` `10/10` (`100%`), `axios` `20/20` (`100%`), `fastify` `12/12` (`100%`), `three-js` `24/25` (`96%`).

---

## 0a. Earlier Milestone (`7d223e3`) — Error & Warning Trust Pass Across 17 Real-World Repositories (4,913 Files)

Following the **Error & Warning Trust Pass** (`6e2f1f1` → `7d223e3`; **`270/270` tests passing**, `0` lint findings, `ok: check`, **zero traps/crashes across all 4,913 files**, **`15.8 s` total wall time**):

- **Total Tier-1 Errors across all 17 repositories (4,913 files): `89 → 23` (-74.2%).**
  - **11 full real-world repositories at `0` Tier-1 errors:** `webpack/lib` (986), `three.js/src` (766), `moment/src` (451), `dayjs/src` (184), `undici/lib` (115), `axios/lib` (74), `chartjs/src` (31), `acorn` (26), `express` (11), `koa/lib` (8), `commander/lib` (6).
  - **6 full repositories at `0` errors AND `0` warnings:** `acorn`, `express`, `chartjs/src`, `koa/lib`, `commander/lib`, `dayjs/src`.
  - **`webpack/lib` (986 files, including 94K-line `syntax-printer.js`): `312 → 0` errors (-100%).**
  - **`three-full/examples` (1,107 files including ALL vendored minified/WASM bundles): `1,100 → 7` total errors (-99.4%)** — `0` non-vendored, `utif.module.js` `44 → 0`, `basis_transcoder.js` `1 → 0`, `draco_wasm_wrapper.js` `3 → 0`, `draco_decoder.js` `0` (only 7 remaining in `fflate.module.js`).
  - **Original 4 expanded stress corpora (2,598 files): `1,463 → 14` errors (-99.04%, -1,449 false positives).**
- **Total Tier-2 Warnings across all 17 repositories (4,913 files): `783 → 69` (-91.2%).**
  - `unreachable_catch`: `559 → 2` (eliminated false warnings on DOM/Node/external APIs, callbacks, `await`, `new`, local wrapper helpers, and fallible numeric coercions while preserving genuine dead `catch` detection).
  - `discarded return value`: `16 → 0` false warnings (now type-checks `string` / `Array` receivers and callback purity for `map`/`filter`/`flatMap`).
  - `floating_promise`: `13` genuine unhandled rejecting Promises across 4,913 files (fixed empty cyclic `Var` `μT` explosion in `format_throws` and `phase5.blood`).
  - `may_throw`: `48` genuine top-level calls to throwing functions; `generic`: `6` genuine `for..of` array mutations in Webpack.

| Corpus | Files | Baseline (`29b3d48`) | Pre-Trust (`3b30dd0`) | Current (`7d223e3`) | Warnings (`7d223e3`) | Wall | Notes |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| `three.js/src` | 766 | 0 | 0 | **0** | 21 (`may_throw`) | 296 ms | 0 errors |
| `webpack/lib` | 986 | 312 | 15 | **0** (-100%) | 9 | 5.63 s | **986/986 at 0** |
| `acorn/acorn/src` | 26 | 0 | 0 | **0** | **0** | 36 ms | 0 errors, 0 warnings |
| `express/lib` | 11 | 0 | 0 | **0** | **0** | 22 ms | 0 errors, 0 warnings |
| `undici/lib` | 115 | 28 | 0 | **0** (-100%) | 2 (`may_throw`) | 116 ms | 0 errors |
| `axios/lib` | 74 | — | 0 | **0** | 4 (`may_throw`) | 260 ms | 0 errors |
| `chartjs/src` | 31 | — | 0 | **0** | **0** | 37 ms | 0 errors, 0 warnings |
| `koa/lib` | 8 | — | 0 | **0** | **0** | 12 ms | 0 errors, 0 warnings |
| `commander/lib` | 6 | — | 0 | **0** | **0** | 27 ms | 0 errors, 0 warnings |
| `moment/src` | 451 | — | 0 | **0** | 1 (`may_throw`) | 424 ms | 0 errors |
| `dayjs/src` | 184 | — | 0 | **0** | **0** | 46 ms | 0 errors, 0 warnings |
| `prettier/src` | 587 | — | 1 | **1** | 6 | 344 ms | 586/587 at 0 (correlated stack sentinel `assert-doc.js`) |
| `jquery/src` | 138 | — | 4 | **2** | 1 (`may_throw`) | 183 ms | `ajax.js` `2 → 0` (only `css.js` cross-file side-effect `support`) |
| `fastify/lib` | 32 | — | 5 | **5** | **0** | 49 ms | `decorate.js` `instance in this` (latent strict-mode crash if `name` falsy) |
| `eslint/lib` | 390 | 23 | 7 | **7** (-69.6%) | 1 (`may_throw`) | 290 ms | All 7 confirmed upstream stale JSDoc in `padded-blocks.js` |
| `three-full/examples` | 1,107 | 1,100 | 56 | **7** (-99.4%) | 24 | 7.42 s | **0 non-vendored** (`utif` `44 → 0`, `basis` `1 → 0`, `draco` `3 → 0`; only `fflate` 7) |
| `lodash/lodash.js` | 1 | — | 1 | **1** | **0** | 603 ms | Dynamic `baseForOwn` prototype mixin loop |
| **Total (17 repositories)** | **4,913** | — | **89** | **23** | **69** (was 783) | **15.8 s** | **11 full repos at 0 errors; 6 at 0 errors & 0 warnings; zero traps** |

### Fixes Landed in the Error & Warning Trust Pass (`6e2f1f1` → `7d223e3`)
- **JSDoc/DTS `import()` types & `@template` shadowing (`6e2f1f1`, `05fe964`):** Parsed `import("...").Name<Args>` and `typeof import("...").Name` in `pkg/syntax/dts.blood` (`webpack/lib/css` `11 → 0`) and parsed/shadowed `@template` names against file-level `@typedef`s (`UmdLibraryPlugin.js` `1 → 0`).
- **Nullish-vs-nominal object guard, `Array` prop guards, & `Symbol` `GetProp` (`3053ce0`):** Guarded `Null`/`Undefined <: Object` `InvalidPropertyAccess` on `fields.len == 1 && class_id is .None` (`ConcatenatedModule.js` `1 → 0`), aligned `eval_prop_guard_inner` on `.Array(_)` with `solver.blood` (`basis_transcoder.js` `1 → 0`), and mapped `GetProp(Array, TYPE_SYMBOL)` to `TYPE_DYNAMIC` (`ESMExportImportedSpecifierDependency.js` `1 → 0`).
- **Post-loop early-return throw conditioning & `Symbol`/`Error.captureStackTrace` builtins (`5760d30`):** Conditioned post-loop/branch `active_dnf_guard` on inner `return`/`throw` (`draco_wasm_wrapper.js` `3 → 0`), seeded ES2024 `Symbol.*` well-knowns, and modeled `Error.captureStackTrace(target)` (`AbstractMethodError.js` `1 → 0`).
- **Nested `field_aliases` allocation resolution & opaque-callback opening (`05fe964`):** Forwarded `rhs_alloc` into `AllocTable.write_field`, resolved non-private `.Member` chains via unique `field_aliases` (`utif.module.js` `44 → 0`), and opened `ObjectLit` `AllocId`s passed into opaque callbacks (`fflate.module.js` `8 → 7`, `jquery/src/ajax.js` `2 → 0`).
- **Warning trust (`28234ef`, `ec1a367`, `7d223e3`):** Collapsed empty cyclic `Var`s to `"never"` in `format_throws` and `floating_promise`, wired `ctx.saw_dynamic_in_try` + `EFFECT_MAY_THROW_IMPLICIT` + non-safe-primitive numeric coercions for honest `unreachable_catch` (`559 → 2`), and gated discarded-pure-call warnings on receiver type and callback purity (`16 → 0` false warnings).

---

## 0b. Earlier Milestone (`3b30dd0`) — 17 Real-World Repositories (4,913 Files) + LSP Audit + Giant-Bundle Accuracy

Following **Stage 1** (6 additional unseen real-world repositories: `prettier`, `chartjs`, `moment`, `koa`, `dayjs`, `commander` — `40f57b4`, `a465bf3`), **Stage 2** (`bs lsp` end-to-end audit & stdio JSON-RPC fuzzing — `82a7b82`), and **Stage 3** (giant single-file bundle solver/watcher budget accuracy & depth-64 fanout bounding — `3b30dd0`; **`257/257` tests passing**, `0` lint findings, `ok: check`, **zero traps/crashes across all 4,913 files**, **`15.5 s` total wall time**):

- **10 full real-world repositories at `0` Tier-1 errors:** `three.js/src` (766), `acorn` (26), `express` (11), `undici/lib` (115), `axios/lib` (74), `chartjs/src` (31), `koa/lib` (8), `commander/lib` (6), `moment/src` (451), `dayjs/src` (184).
- **`three-full/examples` (1,107 files, including all 622 HTML demos): `0` non-vendored errors** (`draco_decoder.js` also `0` errors; all 56 remaining errors are exclusively inside vendored minified/WASM libs `utif.module.js`, `fflate.module.js`, `basis_transcoder.js`, `draco_wasm_wrapper.js`).
- **Giant single-file bundles:**
  - `webpack/lib/javascript/syntax-printer.js` (3.2 MB, 94,815 lines): **`11 → 0` errors** (`1.95 s`).
  - `lodash/lodash.js` (17K lines): **`7 → 1` error** (`601 ms`).
  - `jquery/src/selector.js`: **`1 → 0` errors** (`322 ms`).
- **Original 4 expanded stress corpora (2,598 files): `1,463 → 78` errors (-94.7%, -1,385 false positives).**

| Corpus | Files | Baseline (`29b3d48`) | Pre-Stage 1 (`6bb3aaf`) | Current (`3b30dd0`) | Warnings | Wall | Notes |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| `three.js/src` | 766 | 0 | 0 | **0** | 51 | 288 ms | 0 errors |
| `acorn/acorn/src` | 26 | 0 | 0 | **0** | 3 | 42 ms | 0 errors |
| `express/lib` | 11 | 0 | 0 | **0** | 11 | 22 ms | 0 errors |
| `undici/lib` | 115 | 28 | 0 | **0** (-100%) | 107 | 123 ms | 0 errors |
| `axios/lib` | 74 | — | 0 | **0** | 55 | 262 ms | 0 errors |
| `chartjs/src` *(Stage 1)* | 31 | — | — | **0** | 0 | 36 ms | 0 errors |
| `koa/lib` *(Stage 1)* | 8 | — | — | **0** | 5 | 12 ms | 0 errors |
| `commander/lib` *(Stage 1)* | 6 | — | — | **0** | 2 | 28 ms | 0 errors |
| `moment/src` *(Stage 1)* | 451 | — | — | **0** | 8 | 418 ms | 0 errors (`2 → 0`) |
| `dayjs/src` *(Stage 1)* | 184 | — | — | **0** | 1 | 45 ms | 0 errors (`2 → 0`) |
| `prettier/src` *(Stage 1)* | 587 | — | — | **1** | 58 | 345 ms | 586/587 at 0 (`5 → 1`; correlated stack sentinel `assert-doc.js`) |
| `eslint/lib` | 390 | 23 | 7 | **7** (-69.6%) | 47 | 286 ms | All 7 in stale-JSDoc `padded-blocks.js` (389/390 at 0) |
| `jquery/src` | 138 | — | 5 | **4** | 12 | 215 ms | `selector.js` `1 → 0` (134/138 at 0: `ajax.js` 2, `css.js` 2) |
| `fastify/lib` | 32 | — | 5 | **5** | 28 | 49 ms | 31/32 at 0 (all 5 in `decorate.js` `instance in this`) |
| `webpack/lib` | 986 | 312 | 21 | **15** (-95.2%) | 234 | 5.55 s | 94K-line `syntax-printer.js` **`11 → 0`** |
| `three-full/examples` | 1,107 | 1,100 | 56 | **56** (-94.9%) | 155 | 7.16 s | **0 non-vendored** (all 56 in vendored bundles; `draco_decoder.js` 0) |
| `lodash/lodash.js` | 1 | — | 7 | **1** | 6 | 605 ms | 17K-line bundle **`7 → 1`** (dynamic `mixin` prototype loop) |
| **Total (17 repositories)** | **4,913** | — | — | **89** | **783** | **15.5 s** | **10 full repos at 0; zero traps/crashes** |

### Fixes Landed in Stages 1–3 (`40f57b4` → `3b30dd0`)
- **Stage 1 — 6 New Real-World Repositories (`40f57b4`, `a465bf3`):**
  - ESM `.Import` `package.json` `exports` condition priority `["import", "node", "module", "default", "browser"]` (`prettier/src/utilities/infer-parser.js` → `0`).
  - Immutable `Var`-backed `Array` widening on dynamic index writes (`moment/src` `2 → 0`).
  - Builtin `RegExp`/`Map`/`Set`/`Date` `ClassId`s so `x instanceof RegExp` narrows soundly (`prettier/src/utilities/skip.js` `2 → 0`).
  - Same-symbol disjunctive guards for `A || B` and `!(A && B)` (`prettier/src/main/range.js` `2 → 0`).
  - Unpinned `ctx.sym_alloc` for captured+reassigned `let`/`var` and `.GetProp` `projected_from` propagation (`dayjs/src` `2 → 0`).
- **Stage 2 — `bs lsp` End-to-End Audit & Stdio Fuzzing (`82a7b82`):**
  - Hardened `FrameReader.next_frame` & `run_lsp_stdio` to discard malformed/oversized/invalid-UTF8 frames and exit cleanly (`rc=1`) on mid-frame EOF / stdio errors (no infinite `-32700` spin).
  - Clamped `u64 → u32` LSP positions (`clamp_u32`), guarded malformed non-null `didChange` ranges, and used `floor_char_boundary` in `extract_prefix_before`.
  - Fixed `didClose` document cleanup (`remove_doc_at`), cross-file `relatedInformation` range resolution, full HTML `<script>` support across all 10 navigation/semantic LSP handlers (`ParsedUnit`), and dependent-tab diagnostic refresh on `didChange`.
- **Stage 3 — Giant Single-File Bundle Truncation Accuracy & Depth-64 Fanout Bounding (`3b30dd0`):**
  - Split per-top-level-call `constrain_steps` (`2_048`, reset at `constrain_depth == 0`) from per-solver `constrain_calls` (`500_000`), charging `constrain_depth` bailouts against `constrain_steps`/`constrain_calls` so Emscripten/asm.js cyclic graphs cannot blow up into multi-million depth-64 fanouts (`three-full/examples` `96.4 s → 7.16 s`, `three.js/src` `466 ms → 288 ms`).
  - Widened dropped `lhs <: Var(v_r)` constraints on budget/depth truncation with `TYPE_DYNAMIC` (`OriginTag.BudgetTruncated`) without recursing.
  - Raised `MAX_DEFERRED_CONSTRAINTS` (`4_096 → 32_768`), added per-wave `MAX_DEFERRED_FIRES_PER_WAVE` (`1_024`) + `MAX_DEFERRED_FIRES` (`100_000`), and tagged `execute_budget_fallback` `TYPE_DYNAMIC` flows as `.BudgetTruncated` (dropping dead-branch forcing in `ConditionalFlow` fallback) — taking 94K-line `syntax-printer.js` `11 → 0`, `lodash.js` `7 → 1`, and `jquery/src/selector.js` `1 → 0`.

---

## 0c. Earlier Milestone (`6bb3aaf`) — 11 Real-World Repositories (3,646 Files)

Following **W1–W10**, dead-code cleanup, the **W9-followup** fixes, general JS semantics fixes, and expanding our validation suite with **4 brand-new unseen repositories** (`axios`, `fastify`, `jquery`, `lodash`) (`44ea6f2` → `6bb3aaf`; **`244/244` tests passing**, `0` lint findings, `ok: check`, **zero traps/crashes across all 3,646 files**):

- **5 full real-world repositories at `0` Tier-1 errors:** `three.js/src` (766), `acorn` (26), `express` (11), `undici/lib` (115), `axios/lib` (74).
- **`three-full/examples` (1,107 files, including all 622 HTML demos): `0` non-vendored errors** (100.0% clean on all non-vendored Three.js examples; the 56 remaining errors are exclusively inside minified/WASM vendored libs `utif.module.js`, `fflate.module.js`, `basis_transcoder.js`, `draco_wasm_wrapper.js`).
- **4 original expanded stress corpora (2,598 files): `1,463 → 84` errors (-94.3%, -1,379 false positives).**

| Corpus | Files | Baseline (`29b3d48`) | Post-Wishlist (`7b87890`) | Current (`6bb3aaf`) | Warnings | Notes |
| :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| `three.js/src` | 766 | 0 | 0 | **0** | 51 | `336 ms` bench |
| `acorn/acorn/src` | 26 | 0 | 0 | **0** | 3 | — |
| `express/lib` | 11 | 0 | 0 | **0** | 11 | — |
| `undici/lib` | 115 | 28 | 2 | **0** (-100%) | 108 | 0 errors |
| `axios/lib` *(new)* | 74 | — | — | **0** | 55 | 0 errors |
| `eslint/lib` | 390 | 23 | 9 | **7** (-69.6%) | 47 | All 7 in stale-JSDoc `padded-blocks.js` (389/390 at 0) |
| `webpack/lib` | 986 | 312 | 35 | **21** (-93.3%) | 237 | 11 in 94K-line `syntax-printer.js` |
| `three-full/examples` | 1,107 | 1,100 | 93 | **56** (-94.9%) | 156 | **0 non-vendored** (all 56 in vendored bundles) |
| `jquery/src` *(new)* | 138 | — | — | **4** | 12 | 134/138 at 0 (`ajax.js` 2, `css.js` 2) |
| `fastify/lib` *(new)* | 32 | — | — | **5** | 28 | 31/32 at 0 (all 5 in `decorate.js` `instance in this`) |
| `lodash/lodash.js` *(new)* | 1 | — | — | **7** | 6 | 17K-line single-file bundle (`deferred_cap` saturation) |
| **Original 4 expanded corpora** | **2,598** | **1,463** | **139 (-90.5%)** | **84 (-94.3%)** | **548** | **-1,379 false positives** |

### Additional Fixes Landed (`b03fa50` → `6bb3aaf`)
- **Reassigned function cells, ES5 `Fn.prototype = obj`, & JSDoc callable `TypeLit` (`b03fa50`):**
  - Removed `!is_func_value` from mutable cell creation in `pkg/check/infer_pat.blood` so `let cb = () => {}; cb = (pos) => pos.x;` allocates a fresh mutable cell `Var` instead of constraining against 0-param `Func` (`webgpu_meshlets_impostors.html` `2 → 0`, `webpack/lib/javascript/syntax-printer.js:1150` `5 → 0`).
  - Handled ES5 `Fn.prototype = { ... }` in `pkg/check/infer_expr.blood` (`webgl_raycaster_texture.html` `1 → 0`).
  - Lowered `.CallSig` and `.IndexSig` inside JSDoc `.TypeLit` (`pkg/check/jsdoc_apply.blood`) and refined ambient uninitialized `/** @type {T} */ var x;` (`HotModuleReplacement.runtime.js` `2 → 0`).
- **Crash-free deep `ClassId` grafting (`575bcc0`):**
  - Fixed `graft_class_with_atoms` in `pkg/workspace/summary.blood` (surfaced by `axios/lib`): when `depth >= MAX_SUMMARY_GRAFT_DEPTH`, allocate a parentless class in `dst.arena` instead of returning a raw un-remapped source `ClassId` (preventing out-of-bounds `TypeArena.class_def` traps).
- **Concrete Object Methods vs Builtin Pre-Seed, Open Objects, & Path-Conditioned Reassignment (`6bb3aaf`):**
  - Prevented `infer_member_access` (`pkg/check/infer_expr.blood`) from overriding concrete `.Object` methods that share a builtin name (`utils.trim(str)` -> **`axios/lib` `1 → 0`**).
  - Flowed `TYPE_UNKNOWN` for missing properties on open objects (`pkg/types/solver.blood`) so `{ open: true } | Array` unions never leave fields with sole-bound `undefined` (`PLYLoader.js` `6 → 0` -> **`three-full/examples` non-vendored `0`**!).
  - Emitted path-conditioned `ConditionalFlow` on variable reassignments inside guarded `if` branches (`pkg/check/infer_pat.blood`, `pkg/types/deferred.blood`, `pkg/types/instantiate.blood`), recording guard scrutinees in `projected_from` and re-checking projected slots after `ub_guards` remapping.

---

## 0b. Earlier Milestone (`093a7f5`)

Following **W1–W10**, dead-code cleanup, the **W9-followup** accuracy/recall fixes, and general JS semantics fixes (`44ea6f2` → `093a7f5`; **`241/241` tests passing**, `0` lint findings, `ok: check`, `336 ms` on `three.js/src`), Tier-1 hard errors across the four expanded stress corpora dropped to **95 (-93.5% from baseline 1,463, -1,368 false positives)** across **3,401 total files** (all 7 corpora) — with **4 of 7 corpora at 0 errors** (`three.js/src`, `acorn`, `express`, `undici/lib`), **389 / 390** ESLint files at 0 errors, and only **3 non-vendored files (9 errors)** across all 1,107 `three-full/examples` files:

| Corpus | Files | Baseline (`29b3d48`) | Pre-Wishlist (`5f939c7`) | Post-Wishlist (`7b87890`) | Current (`093a7f5`) | Warnings |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| `three.js/src` | 766 | 0 | 0 | 0 | **0** (`336 ms`) | 51 |
| `acorn/acorn/src` | 26 | 0 | 0 | 0 | **0** | 3 |
| `express/lib` | 11 | 0 | 0 | 0 | **0** | 11 |
| `undici/lib` | 115 | 28 | 5 | 2 | **0** (-100%) | 108 |
| `eslint/lib` | 390 | 23 | 18 | 9 | **7** (-69.6%, all stale-JSDoc `padded-blocks.js`) | 47 |
| `webpack/lib` | 986 | 312 | 51 | 35 | **23** (-92.6%) | 236 |
| `three-full/examples` | 1,107 | 1,100 | 108 | 93 | **65** (-94.1%; **9 non-vendored**) | 158 |
| **Total (4 expanded corpora)** | **2,598** | **1,463** | **182** (-87.6%) | **139** (-90.5%) | **95 (-93.5%)** | **549** |

### Highlights Landed Since `7b87890` (`44ea6f2` → `093a7f5`)
- **Dead-code audit (`44ea6f2`):** Removed 13 zero-reference dead definitions across `pkg/` (`zero_ref_dead=3`, only the 3 live `blood bench` entrypoints in `pkg/syntax/bench.blood`).
- **All 3 `TODO(W9-followup)` gaps closed (`6bed988`):**
  - Generator & `async function*` returns now model `Inter([iter_obj, Array(yv)])` with `.next()` / `.return()` / `.throw()`, eliminating the `asyncGen().next()` false positive.
  - Added `EFFECT_NON_CONSTRUCTIBLE` (`u16 = 2048`) on `EffectBits` for arrow functions so `CrashCheck.NotConstructor` catches polymorphic and cross-module `makeNew(() => 1)`.
  - Recorded direct property writes into `ctx.place_refinements` with sound dataflow branch/loop meet (`merge_branch_place_refinements`, `merge_two_branch_place_refinements`) and alias-sound property invalidation (`invalidate_place_prop`), catching unconstrained-param `if (obj.x !== null) { obj.x = null; return obj.x.foo; }` with zero branch/alias false positives.
  - Deduplicated `warning[may_throw]` against guaranteed `error[uncaught_throw]` on the same call site.
- **Logical Assignment, ES2024 `Set`/`Map`/`RegExp`, Open-Var Flow, & Early-Return Fix (`24e4b94`):**
  - Implemented `??=`, `||=`, `&&=` and compound arithmetic/bitwise assignment (`undici/lib` `2 → 0`!).
  - Added real ES2024 `Set`, `Map`, and `RegExp` constructors/instance shapes + `.Inter` structural compatibility (`eslint/lib/rules/no-trailing-spaces.js` `1 → 0`, resisting stale `@returns {number[]}` JSDoc).
  - Propagated `projected_from` across `Var <: Var`, `GuardFilter`, and `ConditionalFlow` with root-unbound checking, and fixed early-return narrowing (`&& then_range.len > 0` in `infer_stmt.blood`) so `if (RE.test(node.type)) return node;` no longer drops returns (`eslint/lib/rules/no-var.js` `1 → 0`, `webpack/lib/Compilation.js` `1 → 0`).
- **Intersection Precedence, Multi-Field Primitive Guard, `GuardFilter` Booleans, & WHATWG `Console` (`16a652e`):**
  - `Inter` property-read precedence prefers explicit fields, then `TYPE_DYNAMIC`/open objects (`webpack/lib/module/NormalModule.js` `3 → 0`).
  - Multi-field builtin constraint guard prevents `boolean <: Set` from spraying `undefined` across method fields (`importAttributes.js`, `LazyMake.js` → `0`).
  - `GuardFilter` refines `TYPE_BOOLEAN` to `LiteralBool(true)` / `LiteralBool(false)`, and `WEB_DOM_DTS` `Console` now includes standard WHATWG methods (`time`, `timeEnd`, `table`, `group`, etc.) + `[key: string]: any;`.
- **Tagged Template Calls, Filtered Logical Short-Circuit LHS, & Stale `sym_alloc` Clearing (`ac05839`):**
  - Tagged template literals (`wgslFn\`...\``) invoke the tag function instead of returning `string` (`webgpu_baking_vertex.html` `2 → 0`).
  - `&&` / `||` / `??` filter their short-circuit LHS via `GuardFilter` (`unwrapUVs.js` `4 → 0`).
  - Reassigning an `.Ident` clears stale `ctx.sym_alloc` after snapshotting & escaping (`TDSLoader.js` `4 → 0`).
- **Iterator `.next()` & Computed Dynamic Writes (`093a7f5`):**
  - `Set`/`Map` `.values()`/`.keys()`/`.entries()` return iterable `.next()`/`.return()`/`.throw()` iterators (`FileSystemInfo.js`, `ChunkGraph.js` → `0`).
  - Dynamic computed writes (`obj[dynKey] = val`) widen existing `AllocId` fields and emit polymorphic `WriteProp(..., ATOM_EMPTY, ...)` (`webgl`/`webgpu_postprocessing_3dlut.html` `5 → 0`).

### Remaining Non-Vendored Tail (39 Errors Across 3,401 Files)
- **`eslint/lib` (7 errors, 1 file):** `padded-blocks.js` — confirmed stale upstream `@returns {boolean}` JSDoc comments on functions returning `Token`.
- **`three-full/examples` (9 non-vendored errors, 3 files):** `PLYLoader.js` (6 — nested `descriptors` dict reads), `webgl_raycaster_texture.html` (1), `webgpu_meshlets_impostors.html` (2). The other 56 errors are inside vendored minified/WASM bundles (`utif.module.js`, `fflate.module.js`, `basis_transcoder.js`, `draco_wasm_wrapper.js`).
- **`webpack/lib` (23 errors, 8 files):** 16 in 94K-line `syntax-printer.js` (`truncations=390,221`), plus `AbstractMethodError.js` (`Error.captureStackTrace(this)`), `ESMExportImportedSpecifierDependency.js` (1), `HotModuleReplacement.runtime.js` (2), `syntax-parser.js` (1), `UmdLibraryPlugin.js` (1), `ConcatenatedModule.js` (1).

---

## 0c. Previous Post-Wishlist Snapshot (`7b87890`)

After completing **W1–W9** (`231/231` tests passing, `0` lint findings, `ok: check`), Tier-1 hard errors across the four expanded stress corpora dropped further from **182 → 139 (-90.5% from baseline 1,463, -1,324 false positives)** across **3,401 total files** (all 7 corpora):

| Corpus | Files | Baseline (`29b3d48`) | Pre-Wishlist (`5f939c7`) | Post-Wishlist (`7b87890`) | Warnings |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `three.js/src` | 766 | 0 | 0 | **0** | 51 |
| `acorn/acorn/src` | 26 | 0 | 0 | **0** | 3 |
| `express/lib` | 11 | 0 | 0 | **0** | 11 |
| `three-full/examples` | 1,107 | 1,100 | 108 | **93** (-91.5%) | 159 |
| `webpack/lib` | 986 | 312 | 51 | **35** (-88.8%) | 236 |
| `eslint/lib` | 390 | 23 | 18 | **9** (-60.9%) | 47 |
| `undici/lib` | 115 | 28 | 5 | **2** (-92.9%) | 108 |
| **Total (4 expanded corpora)** | **2,598** | **1,463** | **182** (-87.6%) | **139 (-90.5%)** | **550** |

### Buckets Resolved by W1–W9
- **`undici/lib` (`5 → 2`):** Unified pure ES2024 stdlib (`pkg/check/builtins.blood`) added `String.prototype.toWellFormed`/`isWellFormed`, `Date.UTC`, `Object.groupBy`, and callable `Object`/`Date`/`String`/`Number`/`Array` constructors.
- **`eslint/lib` (`18 → 9`):**
  - `eslint/lib/eslint/worker.js` → **`0`** (`Dynamic` arithmetic propagation prevents false `bigint`/`number` mix).
  - `eslint/lib/linter/linter.js` → **`0`** (open-producer `projected_from` prevents `param || {}` destructuring from poisoning fields with sole-bound `undefined`).
  - `eslint/lib/rules/padded-blocks.js` (**7 of the 9 remaining errors**): Confirmed via `bs explain` to be ESLint's own stale `@returns {boolean}` JSDoc comments on `getFirstBlockToken`/`getLastBlockToken`, not a `do...while` inference bug.
- **`webpack/lib` (`51 → 35`):** Scoped Place-Refinement Overlay (`EffectBits.preserves_narrowing()`) + outer `ClassInstance` escape resolved field-narrowing and state-machine mutation false positives while keeping `LoadingManager.js` at `0` errors.
- **`three-full/examples` (`108 → 93`):** Callable `Object(...)` and ES2024 stdlib additions + Scoped Place-Refinement Overlay + post-fixpoint `CrashCheck`.

### Follow-Up Items Surfaced by `corpus_gate_tests.blood` (`TODO(W9-followup)`)
1. `async function*` generators currently return `undefined`, causing `asyncGen().next()` / `for await (const s of asyncGen())` to report a false-positive `cannot call value of type undefined`.
2. Polymorphic & cross-module `new x()` (`makeNew(() => 1)`) currently misses `not_constructor` (concrete `new null()` / `new 42()` are covered).
3. Direct invalidating write on an unconstrained parameter (`function run(obj) { if (obj.x !== null) { obj.x = null; return obj.x.foo; } }`) currently clears narrowing back to `Unknown` instead of recording `null`.

---

Snapshot originally taken at commit `5f939c7` across **3,401 real-world JavaScript & HTML files** (7 corpora).

---

## 1. Current Status (`5f939c7`)

Six focused commits (`d880d14` → `5f939c7`) reduced Tier-1 hard errors across the four expanded stress corpora from **1,463 → 182 (-87.6%, -1,281 false positives)** while keeping all 3 pinned corpora at **0 errors**, all **205/205** tests passing, and `three.js/src` wall time at **290 ms**:

| Corpus | Files | Baseline (`29b3d48`) | Current (`5f939c7`) | Warnings | Wall |
| --- | ---: | ---: | ---: | ---: | ---: |
| `three.js/src` | 766 | 0 | **0** | 51 | 290 ms |
| `acorn/acorn/src` | 26 | 0 | **0** | 3 | 30 ms |
| `express/lib` | 11 | 0 | **0** | 11 | 20 ms |
| `three-full/examples` | 1,107 | 1,100 | **108** (-90.2%) | 193 | 1,849 ms |
| `webpack/lib` | 986 | 312 | **51** (-83.7%) | 264 | 1,801 ms |
| `eslint/lib` | 390 | 23 | **18** (-21.7%) | 47 | 225 ms |
| `undici/lib` | 115 | 28 | **5** (-82.1%) | 110 | 91 ms |
| **Total (4 expanded corpora)** | **2,598** | **1,463** | **182 (-87.6%)** | **614** | — |

### What Was Already Fixed (`d880d14` → `5f939c7`)
- `d880d14`: Unmodeled `if`/loop/`switch` throw guards conjoin `Either`; `continue`/`break` early-exit narrowing; `GuardNode.OptionalProp` for sound optional chaining (`null?.p === undefined` is `AlwaysTrue`, `!null?.p` is `AlwaysTrue`).
- `04468d9`: `.Array(elem)` rest-parameter unwrapping in `.d.ts` & JSDoc lowering; expanded & opened subset `WEB_DOM_DTS` interfaces (`Window`, `Document`, `HTMLElement`, `Screen`, etc.).
- `f9d8451`: Aligned `conflicts_to_diagnostics` with `AGENTS.md` §1.5 Success Typing by suppressing non-crashing `ConflictReason.IncompatibleTypes` from Tier-1 hard errors (Departure 007).
- `5805b0b`: Propagated `TYPE_DYNAMIC` through `Var.upper_bounds` and composite consumers (`.Object`, `.Func.ret`, `.Array`, `.Promise.value`, `.Inter`); fixed exception-budget truncation in `summary.blood` and `instantiate.blood` so `TYPE_NEVER` throws never corrupt to `TYPE_DYNAMIC`.
- `6e1504f`: `function*` generator return types (`yield` / `yield*`); class self-registration before constructor/method inference (`init instanceof SelfClass`); `#private` class fields, methods, getters, and narrowing.
- `5f939c7`: Closure-captured outer `AllocKind.ObjectLit` escape (`ctx.level > cell.level`) and deferred two-phase `PendingAllocRead` resolution before `flush_pending_call_flows()` (Departure 008).

---

## 2. Breakdown of the Remaining 182 Errors & Recommended Fixes

The remaining 182 errors split cleanly into **6 concrete compiler/stdlib gaps** (~88 errors across ~25 non-vendored files) plus **3 deep/vendored patterns** (~94 errors in minified/generated files). Ordered below from highest-leverage / cleanest to deepest:

---

### Bucket 1 — Missing ES2024 Built-in Methods & Callable Constructors (~6 errors; fixes `undici/lib` from 5 → 2)

**Observed errors:**
- `undici/lib/web/webidl/index.js:649`: `value.toWellFormed()` → `cannot call value of type undefined`
- `undici/lib/util/date.js:22`: `Date.UTC(year, ...)` → `cannot call value of type undefined`
- `undici/lib/web/fetch/formdata.js:166`: `Object.groupBy(this.#state, ...)` → `cannot call value of type undefined`
- `three-full/examples/jsm/libs/lil-gui.module.min.js:8`: `Object(val)` → `cannot call value of type { assign: ..., ... }` (2 errors)

**Root cause:**
- `pkg/types/solver.blood` (`init_builtin_str_methods`) is missing ES2024 `String.prototype` methods (`toWellFormed`, `isWellFormed`, `at`, `replaceAll`, `matchAll`, `padStart`, `padEnd`, `trimStart`, `trimEnd`, `normalize`, `codePointAt`, `localeCompare`).
- `pkg/workspace/dom_lib.blood` (`ES_CORE_DTS`) is missing:
  - `DateConstructor`: `UTC(...args: number[]): number; (value?: any): string; new (...args: any[]): any;`
  - `ObjectConstructor`: `groupBy(items: any, cb: any): any; (value?: any): any; new (value?: any): any;` (and check `ArrayConstructor`, `Map`, `Set` ES2024 additions like `Map.groupBy`).

**What to do:**
1. Audit `init_builtin_str_methods`, `init_builtin_array_methods`, and `init_builtin_num_methods` in `pkg/types/solver.blood` against ES2024 (add `toWellFormed`, `isWellFormed`, `at`, `findLast`, `findLastIndex`, `toReversed`, `toSorted`, `toSpliced`, `with`, `flat`, `flatMap`, `replaceAll`, `matchAll`, etc.).
2. Add `Date.UTC`, `Object.groupBy`, and call/construct signatures on `ObjectConstructor` and `DateConstructor` in `pkg/workspace/dom_lib.blood` (`ES_CORE_DTS`).
   - Note: check how `dts_lower.blood` handles an interface that has BOTH call signatures (`(value?: any): any;`) AND static properties (`keys(...)`, `assign(...)`)—make sure `ObjectConstructor` lowers to `Inter([Func, Object])` (just like `StringConstructor` already does) so `Object(x)` is callable AND `Object.keys(x)` works.

---

### Bucket 2 — Arithmetic on `TYPE_DYNAMIC` Always Defaults to `number` (~1 error, subtle soundness bug)

**Observed error:**
- `eslint/lib/eslint/worker.js:170`:
  ```js
  const lintingDuration = hrtimeBigint() - lintingStartTime; // Dynamic - Dynamic
  indexedResults.netLintingDuration = lintingDuration - loadConfigTotalDuration - readFileCounter.duration;
  // error: cannot mix `bigint` and `number` in arithmetic (`TypeError`)
  ```

**Root cause:**
- `hrtimeBigint()` returns `TYPE_DYNAMIC` (imported from Node `process.hrtime.bigint`), while `loadConfigTotalDuration` is initialized to `0n` (`bigint`).
- In `pkg/check/infer_expr.blood`, binary `-` / `*` / `/` / `%` / `**` / bitwise ops return `TYPE_NUMBER` unconditionally whenever operands are not provably `bigint`—even when BOTH operands are `TYPE_DYNAMIC` (or one is `TYPE_DYNAMIC` and neither is provably `number`)!
- Thus `Dynamic - Dynamic` produced `TYPE_NUMBER`, which then tripped the Phase 5 `BigInt` mixed-arithmetic check against `loadConfigTotalDuration: bigint`.

**What to do:**
- In `pkg/check/infer_expr.blood` for numeric binary operators (`Sub`, `Mul`, `Div`, `Mod`, `Pow`, bitwise ops):
  - If either operand is `TYPE_BIGINT` (provably) → `TYPE_BIGINT` (and Phase 5 checks mixed `number` + `bigint`).
  - If either operand is `TYPE_DYNAMIC` (or an unresolved `Var` containing `TYPE_DYNAMIC`) and the other is NOT provably `number` → propagate `TYPE_DYNAMIC` instead of prematurely collapsing to `TYPE_NUMBER`!
  - Only emit `cannot mix bigint and number` in `pkg/check/phase5.blood` when one operand is provably `bigint` (no `Dynamic`/unbound var) and the other is provably `number` (no `Dynamic`/unbound var).

---

### Bucket 3 — `param || {}` / `param ?? {}` Where `param` Is Unconstrained `Unknown` (~10–15 errors across `eslint/lib` & `webpack/lib`)

**Observed errors:**
- `eslint/lib/linter/linter.js:772` (4 errors inside `#flatVerifyWithoutProcessors`):
  ```js
  #flatVerifyWithoutProcessors(file, providedConfig, providedOptions) {
    const config = providedConfig || {};
    const { settings = {}, languageOptions } = config;
    const { parserOptions, ecmaVersion, sourceType } = languageOptions;
    // error: cannot read property `parserOptions` of `undefined`
  }
  ```
- Similar pattern in `webpack/lib/Compilation.js:2868`, `webpack/lib/module/NormalModule.js:1346`, `webpack/lib/schemes/HttpUriPlugin.js:1069`.

**Root cause:**
- `providedConfig` is an uncalled/unconstrained parameter (`Var` with empty `lower_bounds` — open polymorphism / `Unknown`).
- In `providedConfig || {}`:
  - The result `Var` `v_cfg` receives two lower bounds: `providedConfig` (an unbound `Var`) and `{}` (a closed empty `ObjectLit`).
  - When `const { languageOptions } = config` constrains `v_cfg <: { languageOptions: $lo }`:
    - `{}` (closed!) flows `TYPE_UNDEFINED <: $lo`.
    - `providedConfig` (unbound `Var`) adds `{ languageOptions: $lo }` to `providedConfig.upper_bounds`—it does **NOT** push an unbound `Var` into `$lo.lower_bounds`!
  - So `$lo` ONLY has lower bound `[TYPE_UNDEFINED]` (even though `providedConfig` is an unconstrained parameter that could supply `{ languageOptions: ... }`!).
  - Then `languageOptions.parserOptions` sees `$lo` with only `[TYPE_UNDEFINED]` and no compatible sibling, emitting a false Tier-1 hard error!

**What to do:**
Two complementary, principled fixes (either or both):
1. **In `pkg/types/solver.blood` (`has_compatible_sibling` / `Var` upper-bound origin):**
   - Look at why `$lo` lost track of `providedConfig`: `v_cfg` had an unbound `Var` sibling (`providedConfig`), yet `constrain_with_origin(Object({}), { languageOptions: $lo })` ran with `source_var = Some(v_cfg)` and constrained `TYPE_UNDEFINED <: $lo` with `source_var = Some(v_cfg)` (good!), **EXCEPT** `$lo` then flowed `TYPE_UNDEFINED` into `{ parserOptions: $po }` with `source_var = Some($lo)`—losing the fact that `$lo` itself came from a property read on a `Var` (`v_cfg`) that has an **unbound `Var` sibling (`providedConfig`)**!
   - When `v_cfg` has an unbound `Var` (`providedConfig`) AND receives an upper bound `{ languageOptions: $lo }`:
     - In `providedConfig <: { languageOptions: $lo }`, `providedConfig` is a polymorphic parameter that will accept ANY object with `languageOptions`.
     - If we check in `constrain_with_origin` (`Object(closed) <: Object(open)` when `source_var` is `Some(sv)`): **if `sv` has an unbound `Var` or `Dynamic` lower-bound sibling, do NOT synthesize a fatal `TYPE_UNDEFINED` as the SOLE bound of `rf.ty`**—either also constrain an unbound `Var` / `TYPE_UNKNOWN` witness into `rf.ty`, OR mark `v_cfg`'s fallback `{}` literal in `lhs || {}` / `lhs ?? {}` as `open: true` when `lhs` is unconstrained!
   - **Recommended approach:** Check BOTH:
     - On `lhs || {}` / `lhs ?? {}` (where `{}` is an empty object literal fallback in `infer_expr.blood`): empty `{}` in JS is a default empty-options fallback, NOT a proof that all destructured properties are `undefined` when `lhs` can be an object! Even more generally, in `solver.blood` line 1138 (`(.Object { open: false }, .Object { open: true })` missing-field branch): when `source_var` is `Some(sv)` and `sv` has a compatible or unbound-`Var` sibling (checked via `has_compatible_sibling`), skip injecting `TYPE_UNDEFINED` (or also inject a fresh unbound witness var into `rf.ty`) so `providedConfig || {}` never poisons downstream destructured bindings with sole-bound `TYPE_UNDEFINED`!
     - Negative control to preserve: `const config = {}; const { languageOptions } = config; languageOptions.parserOptions;` (where `config` has NO unbound `Var` sibling, only `{}`) MUST still emit a hard error!

---

### Bucket 4 — `do { ... } while` & Loop-Reassigned Locals + `if (!a || !b) return` (`eslint/lib/rules/padded-blocks.js` 7 errors, `require-atomic-updates.js` 4 errors)

**Observed errors:**
- `eslint/lib/rules/padded-blocks.js:243` (7 errors):
  ```js
  function getFirstBlockToken(token) {
    let prev, first = token;
    do {
      prev = first;
      first = sourceCode.getTokenAfter(first, { includeComments: true });
    } while (isComment(first) && first.loc.start.line === prev.loc.end.line);
    return first;
  }
  ```
  - `firstBlockToken = getFirstBlockToken(openBrace)` originated `undefined` at `getFirstBlockToken` → 7 errors on `firstBlockToken.loc.start` / `lastBlockToken.loc.end`.
  - Why? `getOpenBrace(node)` calls `sourceCode.getFirstToken(node)` where `sourceCode = context.sourceCode` (`context` is an unconstrained parameter of `create(context)`!), AND `sourceCode.getTokenAfter` is ALSO an unconstrained method on `context.sourceCode`. When `first` is passed to `isComment(first)` / `first.loc.start`, check why `undefined` entered `first` (likely `options` or `do...while` / `let prev, first = token;` initialization or `sourceCode` falling back to closed `{}`!).
- `eslint/lib/rules/require-atomic-updates.js:856` (4 errors):
  ```js
  const analyzer = targetStack && targetStack.analyzer;
  if (!analyzer || !node.parent.await) {
    return;
  }
  analyzer.recordOp(...); // cannot call value of type `undefined`
  ```
  - Check why `analyzer.recordOp` thought `recordOp` was `undefined`: `targetStack.analyzer` may be initialized to `null`/`undefined` on a `ClassInstance` or outer object and mutated inside a callback (see Bucket 5!), OR `if (!analyzer || !node.parent.await) return;` wasn't narrowing `analyzer` on the fall-through (remember De Morgan: `!( !analyzer || !node.parent.await ) === analyzer && node.parent.await`, which IS a conjunction of positive facts — verify `extract_facts_inner` handles `.Logical { op: .Or }` when `positive == false`, which it does, so check whether `analyzer`'s `recordOp` came from a closed `{}` or `ClassInstance`!).

**What to do:**
1. Run a 5-line diagnostic trace on `padded-blocks.js` and `require-atomic-updates.js` with `bs inspect` to pinpoint the exact origin of `undefined` (in `padded-blocks.js` line 234, check `getFirstBlockToken`'s inferred return type; in `require-atomic-updates.js` line 856, check `analyzer`'s inferred type).
2. Fix the underlying root cause cleanly (likely related to `do...while` / `ClassInstance` field widening below, or derived guard propagation across `const a = x && x.y`).

---

### Bucket 5 — Outer `ClassInstance` Closure-Captured Field Mutations (~15–20 errors in `webpack/lib` & `three-full/examples`)

**Observed during Commit F (`5f939c7`):**
- During Commit F, escaping outer `ClassInstance` allocations (`ctx.level > cell.level`) in addition to `ObjectLit` immediately eliminated **15 more errors in `webpack/lib`** (`51 → 36`) and **2 more in `three-full/examples`** (`108 → 106`), including `webpack/lib/css/syntax-core.js`, `webpack/lib/javascript/syntax-core.js`, `webpack/lib/javascript/syntax-printer.js`, and `undici/lib/web/websocket/frame.js`.
- However, unguarded `mark_escaped` on `ClassInstance` caused **1 regression** on `three.js/src/loaders/LoadingManager.js` (and `phase6_tests.blood`'s `mgr_src`):
  ```js
  class LoadingManager {
    constructor(onLoad) {
      const scope = this;
      this.onLoad = onLoad;
      this.itemStart = function () {
        if (scope.onLoad !== undefined) {
          scope.onLoad(); // regressed to `cannot call value of type undefined`!
        }
      };
    }
  }
  ```

**Root cause of the `LoadingManager.js` interaction:**
- In `LoadingManager.constructor`, `this` is `field_alloc` (`ClassInstance`, `UniqueLocal`).
- Inside `this.itemStart = function () { ... }` (`ctx.level > cell.level`), `scope` aliases `this` (`field_alloc`).
- When `scope.onLoad` is narrowed by `if (scope.onLoad !== undefined)`:
  - `extract_facts_inner` resolves `scope.onLoad` via `resolve_place_chain` → narrows `scope`'s **symbol type** (`ctx.sym_types[scope]`), NOT `ctx.allocs.read_field(field_alloc, onLoad)`!
  - Previously, `ctx.sym_alloc` was cleared on `scope` inside `apply_guard_narrowing` (`narrow.blood:737`), EXCEPT `resolve_expr_alloc` still matched `this_alias_syms` or `field_alloc` (check `resolve_expr_alloc` in `pkg/check/infer.blood`!)—so after `mark_escaped` flushed `TYPE_UNDEFINED` into `field_alloc.onLoad.cell_ty`, reading `scope.onLoad()` bypassed the narrowed `filtered_ty` and read the un-narrowed `cell_ty` from `field_alloc`!

**What to do:**
1. Inspect `resolve_expr_alloc` in `pkg/check/infer.blood`: whenever a symbol is currently narrowed (`ctx.sym_types[sym] != ctx.sym_slots[sym]` or `ctx.sym_alloc` was cleared by `apply_guard_narrowing`), `resolve_expr_alloc` MUST return `.None` (including for `this_alias_syms` like `const scope = this`!) so guarded reads like `if (scope.onLoad !== undefined) scope.onLoad()` read the **narrowed** `filtered_ty` instead of bypassing narrowing via `AllocTable.read_field`!
2. Once `resolve_expr_alloc` respects guard narrowing on `this_alias_syms`, re-enable `mark_escaped` for outer `ClassInstance` allocations (keeping `PendingAllocRead` restricted to `.ObjectLit` so prototype methods on `ClassInstance` still resolve via `proto_alloc`).
3. Verify `LoadingManager.js` stays at 0 errors, `phase6_tests.blood` (`mgr_src`) passes, and `webpack/lib` drops ~15 errors (`51 → ~36`).

---

### Bucket 6 — Vendored / Minified / Generated Files (~94 of 182 errors)

These files account for **52% of all remaining errors** across the entire 3,401-file suite:
- `three-full/examples/jsm/libs/utif.module.js` (**44 errors**): Heavily minified single-letter code (`H.H.Q`, `H.H.v`, `H.H.C`, `H.H.D` inside `UTIF._inflateRaw`) where a top-level `var H = {};` is populated dynamically inside an IIFE / conditional initialization function (`if (!H.H) H.H = { ... }`) and read via nested property chains (`H.H.Q` — two-level deferred property attachment on an object inside an object!).
- `three-full/examples/jsm/libs/basis/basis_transcoder.js` (**9 errors**): Emscripten-generated WASM glue code with dense dynamic module patching and minified helpers.
- `three-full/examples/jsm/libs/fflate.module.js` (**8 errors**): Minified compression library with Node error-first callbacks (`cb(err, null)` where `data` is only read when `!err` — an **inter-parameter value correlation** between two sibling callback arguments `(err, data)`).
- `webpack/lib/{javascript,html,markdown}/syntax-{core,printer,parser}.js` (**33 errors**): Large (~14,000-line) generated/state-machine parser & printer tables where fields like `this.ancestor`, `this.option`, `this.tokenTables`, `this.commentKind` are initialized to `null`/`undefined` in a constructor and populated across state-machine methods (partially overlapping with Bucket 5!).

**What to do (and what NOT to do):**
- **DO fix the real language features these expose:**
  1. **Nested `PendingAllocRead` chaining** (if `UTIF` attaches `H.H = { ... }` inside an init function, resolving `PendingAllocRead` recursively or opening nested `{}` literals assigned to deferred fields may cleanly eliminate most of `utif.module.js`'s 44 errors without hacks).
  2. **Outer `ClassInstance` escape + state-machine constructor field widening** (Bucket 5) will clean up a large chunk of `webpack/lib/*/syntax-*.js` naturally.
- **DO NOT add unsound `Any` hacks for unverifiable runtime invariants:**
  - Inter-parameter error-first callback contracts (`cb(err, null)` vs `cb(null, data)` in `fflate.module.js`), where `err === null` implicitly implies `data !== null` across two unrelated parameters without a discriminated union wrapper, are genuinely unverifiable without relational/dependent contracts. Under Success Typing (`AGENTS.md` §1.5), if `cb` is called with BOTH `cb(err, null)` AND `cb(null, Uint8Array)` in the same module, `data` has type `null | Uint8Array` and `has_compatible_sibling` already suppresses the Tier-1 error; errors only fire when *every* observed call site passes `null` (or the successful call site is behind an unmodeled dynamic dispatch). Investigate whether `fflate.module.js:1118` is simply a missed `cb(null, data)` call site vs a true relational invariant before deciding.

---

## 3. Suggested Next Execution Order

If doing another accuracy pass, tackle in this order (each as one atomic, tested commit):
1. **Commit G (`feat(types,workspace)`):** ES2024 `String`/`Array`/`Number` prototype methods + `Date.UTC` / `Object.groupBy` / callable `Object(...)` & `Date(...)` in `ES_CORE_DTS` + `Dynamic` arithmetic propagation (`worker.js`). *(Expected: `undici/lib` → ~2 errors, `lil-gui` → 0 errors, `eslint/worker.js` → 0 errors.)*
2. **Commit H (`fix(check)`):** Respect active guard narrowing in `resolve_expr_alloc` (including `this_alias_syms`), then enable outer `ClassInstance` escape in `read_or_defer_alloc_field` / `assign_target_type`. *(Expected: `webpack/lib` `-15` errors, `three.js/src` stays `0` errors.)*
3. **Commit I (`fix(types,check)`):** Stop closed-object fallback `{}` in `param || {}` / `param ?? {}` from poisoning destructured fields when an unbound `Var` sibling exists (`eslint/lib/linter/linter.js` → 0 errors, plus `Compilation.js` / `NormalModule.js`).
4. **Commit J (`fix(check)`):** Deep-dive & fix `padded-blocks.js`, `require-atomic-updates.js`, and remaining non-vendored `three-full/examples` HTML/loader files (`PLYLoader.js`, `TDSLoader.js`, `unwrapUVs.js`, `webgpu_postprocessing_3dlut.html`).
