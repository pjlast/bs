# Precision, Warning Trust, & Recall Blind-Spot Plan (`b984b31` → `4bd8cad`)

## Status — COMPLETED (`126f4b6` → `4bd8cad`)

All four execution waves landed cleanly with **0 traps/crashes** across all 4,913 real-world JS/HTML files:

- **Final 17-repo matrix (4,913 files):** **`13` total Tier-1 errors** (down from `89 → 23 → 13`), **13 full repos at `0` errors**, **8 full repos at `0` errors & `0` warnings**, **`0` false `unreachable_catch` warnings**.
- **Final real-repo mutation recall (`tools/mutation_recall.py --repos acorn,express,axios,fastify,three-js --max-per-cat 10 --workers 4 --check-floors`):** **`79/80` (`98.8%`)**, `INVALID_SYNTAX`: `0`, `TRAP`: `0`, `ANALYZER_FALSE_NEGATIVE`: `0`, `[floors] PASSED`.
- **Key commit progression:**
  - Wave 1: `126f4b6` (plan + mutation harness), `daee653` (P1-A JSDoc `@returns` consistency), `6b78c8e` (P1-C destructuring/hoisted-fn/`Object.freeze`/jQuery/Lodash/`Module.js`), `6d26d49` (P1-D polymorphic `call`/`apply`/`bind` + `Promise.{then,catch,finally}`).
  - Wave 2: `fa9cf43` (P1-B `VarState.is_throw_var` + 2-hop exception truncation safety).
  - Wave 3: `cd0a1d6` (P2-B `OriginTag` provenance + `EpistemicStats`), `9041714` (P2-A cross-file CommonJS `require` grafting + `--stats` telemetry), `9996c3d` (CJS seeds in `bs explain` + `mutation_recall.py` hardening).
  - Wave 4: `df7779b` (cross-module ES6 classes, `#private` fields, ES2024 builtins, dead-code pruning), `4bd8cad` (`new`-Func, `NullishPropertyWrite`, `TypedArray.subarray`, place-meet, `98.8%` mutation recall).
- **Architectural decision on Hole #6 (Public `ClassInstance` vs. `#private`):** Public ES6 `ClassInstance` objects remain `open: true` with row-polymorphic `m_this` to support Three.js's 1,751 `.isMesh`/`.isFoo` flag downcasts and `@abstract` method overrides (e.g., `Curve.getPoint()`). `#private` fields resolve privately and exactly via class-scoped `field_alloc` → `init_field_alloc` → `proto_alloc` lookup. Recorded in [`docs/REFERENCES.md`](./REFERENCES.md) as **Departure 009**.

Derived from the Principal Static Analysis Architecture Review (`b984b31`, 274/274 tests, 0 traps across 4,913 real-world JS/HTML files in 17 repositories).

## Goals
1. Eliminate all remaining **general, sound** false positives in errors (`eslint` 7, `jquery` 2, `lodash` 1, `fflate` `cbl` 2) and warnings (`Module.js` `unreachable_catch` 1, `axios/lib` `may_throw` 4) while keeping genuinely out-of-scope dynamic invariants honest (`fflate` `astrmify` 5, `prettier/assert-doc.js` 1) and keeping Fastify's real latent strict-mode `TypeError` (`decorate.js` 5) as a Tier-1 error.
2. Close all **6 uncovered recall holes**:
   - **Hole 1:** CommonJS `require("./...")` cross-file grafting across 1,548 CJS files (`webpack`, `eslint`, `undici`, `fastify`, `express`, `koa`, `commander`).
   - **Hole 2:** Multi-property & empty object destructuring of `null`/`undefined` (`const { a, b } = null`, `const {} = undefined`).
   - **Hole 3:** Hoisted local `FunctionDecl` falsely triggering `callee_is_opaque = true` and opening local `ObjectLit` arguments.
   - **Hole 4:** Polymorphic `Function.prototype.{call,apply,bind}` inside `solver.blood` (`(.Func, .Object)`, zero collision with Webpack `plugin.apply(compiler)`).
   - **Hole 5:** Polymorphic `<T>(x: T) => T` for `Object.freeze`, `Object.seal`, and `Object.preventExtensions`.
   - **Hole 6:** Isolated experiment for closed `ClassInstance` allocations (`open: false` when unextended or extending a closed local class without dynamic `this[k] = ...`), plus honest `Promise.prototype.{then,finally}` rejection propagation.
3. Prove nothing sneaks past us via **End-to-End `OriginTag` + `EpistemicStats` telemetry** (`bs check --stats`) and an **Automated Real-Repo Mutation-Testing Recall Harness** (`tools/mutation_recall.py`) paired with expanded bi-directional gates in `pkg/workspace/corpus_gate_tests.blood`.

## Execution Waves (File-Disjoint Parallel Worktrees)

### Wave 1 (4 Parallel Subagents — 100% Disjoint Files)
- **P1-A (`JSDoc Consistency Engineer`)** — `pkg/check/jsdoc_apply.blood`, `pkg/check/jsdoc_apply_tests.blood`, `pkg/check/infer_stmt.blood`:
  - Add `is_jsdoc_return_compatible` verifying `@returns {T}` does not contradict unconditional negative structural upper bounds observed on `ret_ty` / its lower-bound `Var`s (`eslint/lib` `7 → 0`).
- **P1-C (`Recall Holes, Lodash, jQuery & Try Inter Engineer`)** — `pkg/check/infer_expr.blood`, `pkg/check/infer_pat.blood`, `pkg/check/builtins.blood`, `pkg/check/alloc_tests.blood`, `pkg/check/phase5_tests.blood`:
  - Per-field 1-prop open constraint on object destructuring + `{}` nullish check (Hole #2).
  - Exclude hoisted local `.Function` symbols from `callee_is_opaque` (Hole #3); open imported/non-`AllocId` plain `.Object`s on genuinely opaque calls + model `Object.assign` (`jquery/src` `2 → 0`).
  - Fix `Fn.prototype = rhs` `any_open = cl.saw_opaque || cl.completeness.is_truncated()` + direct `Object.create(Parent.prototype)` prototype copying (`lodash.js` `1 → 0`).
  - Unwrap `.Inter`/`.Union` in `is_member_obj_may_throw` (`webpack/lib/module/Module.js` `unreachable_catch` `1 → 0`).
  - Polymorphic `<T>(x: T) => T` for `Object.freeze`, `Object.seal`, `Object.preventExtensions` (Hole #5).
- **P1-D (`Polymorphic Call/Apply/Bind & Promise Rejection Engineer`)** — `pkg/types/solver.blood`, `pkg/types/solver_tests.blood`:
  - Synthesize polymorphic `Function.prototype.{call,apply,bind}` in `(.Func, .Object)` (Hole #4).
  - Propagate `Promise.rejection` through `.finally` and 1-arg `.then(onFulfilled)` in `(.Promise, .Object)`.
- **P1-E (`Real-Repo Mutation Recall Harness Engineer`)** — `tools/mutation_recall.py`:
  - Non-destructive `/tmp/bs-mutation-work` parallel mutation harness with 8 categories (`M1`–`M8`), syntax-hygiene filter, automated `bs explain` 6-bucket root-cause classifier, Markdown/JSON scorecard, and `--check-floors`.

### Wave 2
- **P1-B (`Exception-Row Sinks & 2-Hop Truncation Safety Engineer`)** — `pkg/types/{arena,leaves,instantiate,instantiate_tests,solver}.blood`, `pkg/workspace/{summary,summary_tests}.blood`, `pkg/check/{infer,infer_stmt,infer_expr}.blood`:
  - Add `VarState.is_throw_var` (`fresh_throw_var`), treat empty throw-sink `Var`s as `Never` in `collect_leaves`, track `saw_opaque_call_in_try` in `InferCtx`, collapse empty `fn_throws_var` to `TYPE_NEVER`, and thread `in_exception_pos` / `is_throw_var` through `instantiate`, `summary` grafting, and `widen_truncated_var` (`fflate` `cbl` `2 → 0`, `axios/lib` warnings `4 → 0`).

### Wave 3 (2 Parallel Subagents — 100% Disjoint Files)
- **P2-A (`CommonJS Require Cross-File Grafting Engineer`)** — `pkg/workspace/engine.blood`, `pkg/check/module_api.blood`, `pkg/check/infer_expr.blood`, `pkg/check/module_api_tests.blood`:
  - Wire `RequireBindingSeed` from `Engine` into `analyze_parsed_module_with_env`, enhance CJS `extract_module_exports` (chained `exports = module.exports = ...`, post-alloc snapshots, `Func` + static props, `open: true` namespace fallback, `TYPE_DYNAMIC` fallback when `exports.is_empty()`), and resolve unshadowed `require("literal")` calls (Hole #1 across 1,548 CJS files).
- **P2-B (`OriginTag & EpistemicStats Telemetry Engineer`)** — `pkg/types/{arena,leaves,deferred}.blood`, `app/bs/{main,main_tests}.blood`, `pkg/check/explain_tests.blood`:
  - Tag unresolved imports (`.UnresolvedImport`) and unmodeled syntax (`.UnmodeledSyntax`), preserve `opaque_tag` across `collect_leaves` & `execute_deferred`, and emit `--stats`-gated `EpistemicStats` (0 ms overhead when `--stats` is off).

### Wave 4
- **P2-C (`Gate Expansion, Closed-Class Experiment & Docs`)**:
  - Add fixtures `32..37` + `stale_jsdoc_returns` + `cjs_consumer` to `pkg/workspace/corpus_gate_tests.blood`.
  - Run `tools/mutation_recall.py` across `acorn`, `express`, `axios`, `fastify`, `three.js/src` and inspect any `ANALYZER_FALSE_NEGATIVE`.
  - Run isolated closed-`ClassInstance` (`open: false`) experiment across all 17 corpora + `mutation_recall.py`.
  - Update `docs/CORPUS_TRIAGE.md` and `docs/REFERENCES.md`.
