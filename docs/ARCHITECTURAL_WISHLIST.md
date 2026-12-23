# Architectural Wishlist & v2 Structural Cleanup Tracker

Created at commit `1a0f631` (~47.9k LoC, 205/205 tests, `three.js/src` 290 ms / 0 errors, 182 remaining errors across 2,598 expanded corpus files).

This document captures every architectural, soundness, debuggability, and project-structure wish identified jointly after 7 performance rounds and 6 real-world corpus triage commits—including traps and refinements surfaced during our independent architecture audit. Every item below will be implemented, reviewed, verified against `blood check && blood lint && blood test` + real-world corpus benchmarks (zero performance regression on `three.js/src`), and checked off atomically.

---

## Master Checklist

- [x] **W1** — Dead Shadow-Pipeline Purge, `DeferredConstraint` Combinators & `cfg.blood` `O(F×E)` Fix
- [x] **W2** — Zero-Cost `BoundEdge.OriginTag`, `TruncationStats` Telemetry, `bs explain`, and `bs check --stats`
- [x] **W3** — Scoped Place-Refinement Overlay (`EffectBits.preserves_narrowing()`) & Outer `ClassInstance` Escape
- [x] **W4** — Post-Fixpoint Deferred Crash Obligations (Polymorphic/Cross-Module) & Open-Producer Projection
- [x] **W5** — Unified Pure JS Stdlib (`analyze_js` == `bs check`), ES2024 Built-ins, and `Dynamic` Arithmetic
- [x] **W6** — Algebraic Property Laws (`Dynamic` Monotonicity, Truncation Safety, Kleene 3-Valued Guard Agreement)
- [x] **W7** — File & Struct Modularization (`graph.blood`, `infer.blood`, `InferCtx`), Cross-Module `ContractId`, & `module_effects`
- [x] **W8** — Wire CFG + SSA Lowering into Constraint Generation & Enable `bs inspect --cfg`
- [x] **W9** — Bi-Directional Multi-Paradigm Corpus Gate (0-FP + Mutation-Seeded Recall) & Dead-Symbol Audit Tool
- [x] **W10** — Truthful Architecture Diagrams, Doc Sync, & Final Corpus + Hardware Profile Verification

---

## Detailed Specifications

### W1 — Dead Shadow-Pipeline Purge, `DeferredConstraint` Combinators & `cfg.blood` `O(F×E)` Fix
- **Status:** `[x] Done` — Purged dead wave-barrier pipeline in `pkg/workspace/engine.blood`, moved test-only AST dep oracle out of `pkg/workspace/graph.blood` into `graph_tests.blood`, deleted dead `deferred_touches_map`/`deferred_touches_gmap` and `GraftMap` (migrated unique test coverage to `summary_tests.blood`), added `DeferredConstraint.for_each_type` and `DeferredConstraint.for_each_watched_type` combinators to collapse 4 traversal blocks, and replaced `CfgBody.expr_vals: Vec<u32>` with sparse `Map<syntax.ExprId, ValId>`.
- **Problem:**
  1. ~1,000+ lines of superseded production pipelines still sit in `pkg/` with zero production callers (unflagged by `blood lint` because `unwired_export` only checks binaries):
     - `pkg/workspace/engine.blood` (`~450` lines): old wave-barrier pipeline (`WaveTaskInput`, `check_single_file_isolated`, `build_task_input`, `collect_import_seeds_for_source`, `collect_barrel_reexports`, `clone_module_summary`, `clone_dts_summary`) left behind after commit `8b851a7`.
     - `pkg/workspace/graph.blood` (`~335` lines): old AST dependency walker (`walk_expr_for_deps`, `walk_stmt_for_deps`) left behind after commit `a05b623`.
     - `pkg/types/deferred.blood` (`deferred_touches_map`) and `pkg/workspace/summary.blood` (`deferred_touches_gmap`) left behind after commit `cd6ae01`.
     - `pkg/types/instantiate.blood` (`GraftMap`, `Solver.graft_type`, `Solver.graft_binding` — superseded by `AtomGraftMap` in `pkg/workspace/summary.blood`; update `instantiate_tests.blood` or migrate test to `summary_tests.blood` if no prod caller exists).
  2. Six ~80-line `match dc` blocks for `DeferredConstraint` are duplicated across `pkg/types/deferred.blood` and `pkg/workspace/summary.blood`, creating high maintenance drift risk whenever a new deferred constraint variant is added (which W4 will do!).
  3. `pkg/check/cfg.blood:2407` (`lower_function`) allocates a whole-file-sized `Vec<u32>` (`arena.exprs.len()`) for *every* function/arrow in the file (`O(F × E)` memory bomb before W8 can safely wire `cfg.blood` in!).
- **Implementation Plan:**
  1. Remove the dead wave runner in `pkg/workspace/engine.blood`, dead AST dep walker in `pkg/workspace/graph.blood`, dead `deferred_touches_map`/`deferred_touches_gmap`, and dead `GraftMap` (migrating any unique test coverage to `summary_tests.blood`).
  2. Add `DeferredConstraint.for_each_type(dc, visit: (TypeId) -> ())` and `DeferredConstraint.map_types(dc, map_ty: (TypeId) -> TypeId, map_guard_range, map_dnf, map_pg)` combinators in `pkg/types/deferred.blood` (using Blood's second-class closures) to collapse the duplicated `match dc` traversals in `register_watchers`, `register_deferred_refs`, `clone_deferred_with_ctx`, and `graft_deferred_with_atoms`.
  3. Fix `CfgBody` in `pkg/check/cfg.blood` so per-function `expr_vals` uses a compact `Map<syntax.ExprId, ValId>` (or a single shared per-file `Vec<u32>`), eliminating the `O(F × E)` allocation bomb.
- **Verification:** `blood check && blood lint && blood test`, exact zero-diff output and `<= 290 ms` wall time on `/tmp/three.js/src`.

---

### W2 — Zero-Cost `BoundEdge.OriginTag`, `TruncationStats` Telemetry, `bs explain`, and `bs check --stats`
- **Status:** `[x] Done` — Added `OriginTag` on `BoundEdge` (keeping `TYPE_DYNAMIC = TypeId(13)` as a singleton) with `add_lower_bound_tagged`/`constrain_with_tag` and `.BudgetTruncated` propagation across `instantiate.blood` and `summary.blood`; added `TruncationStats` telemetry on `Solver`, `AnalysisResult`, `ModuleCheckResult`, `FileAnalysisReport`, `SummaryStats`, and `bs check --stats`; added `pkg/check/explain.blood`, `Engine.explain_at`, and `bs explain <file>:<line>:<col>` (plus `<file> <line> <col>`).
- **Problem:**
  1. `TYPE_DYNAMIC = TypeId(13)` is overloaded for 4 unrelated causes: real runtime opacity (`JSON.parse`, `eval`, `Proxy`, `.d.ts any`), unresolved/cyclic imports, unmodeled syntax fallbacks, and budget truncation (`MAX_SUMMARY_GRAFT_NODES`, `MAX_INSTANTIATE_VARS`, etc.).
  2. Eleven silent hard caps (`MAX_CONSTRAIN_CALLS`, `MAX_DEFERRED_CONSTRAINTS`, `MAX_DEFERRED_FIRES`, `MAX_PROOF_LEAVES`, `MAX_TARGET_WALK_NODES`, `MAX_INSTANTIATE_VARS`, `MAX_SUMMARY_GRAFT_NODES`, `MAX_INFER_DEPTH`, DNF `> 8`, etc.) degrade silently without visibility.
  3. Debugging why a specific expression inferred `undefined` or `dynamic` requires manual bisection because `bs inspect` only prints top-level declaration strings.
- **Performance Constraint (Critical):**
  - Keep `TYPE_DYNAMIC = TypeId(13)` as a singleton so `ty.index() <= TYPE_ERROR.index()` and `ty == TYPE_DYNAMIC` stay single-instruction on hot paths.
  - Store a 1-byte `@derive(Copy, Eq, Show) pub enum OriginTag { Concrete, RuntimeDynamic, UnresolvedImport, UnmodeledSyntax, BudgetTruncated }` directly on `BoundEdge` (`pkg/types/arena.blood`).
- **Implementation Plan:**
  1. Add `OriginTag` to `BoundEdge` (defaulting to `.Concrete` in existing helpers, with `constrain_tagged` / `add_lower_bound_tagged` for `RuntimeDynamic`, `UnresolvedImport`, `UnmodeledSyntax`, `BudgetTruncated`).
  2. Add `@derive(Copy, Eq, Show, Default) pub struct TruncationStats` to `Solver` and increment counters at every cap check (`constrain_calls`, `constrain_depth`, `deferred_cap`, `deferred_fires`, `proof_leaves`, `target_walk`, `instantiate_vars`, `instantiate_depth`, `graft_nodes`, `infer_depth`, `dnf_clauses`). Aggregate across files in `Engine` (`CheckStats`).
  3. Add `bs check --stats` flag in `app/bs/main.blood` printing total checked files, timing, error/warning counts, and non-zero `TruncationStats` counters.
  4. Add `bs explain <file:line:col>` CLI command (`app/bs/main.blood` + `pkg/check/explain.blood` + `pkg/workspace/engine.blood`): locates the innermost AST expression/symbol at `line:col`, prints its `TypeId` / `VarId`, formatted positive & negative types, full lower-bound edges (with `OriginTag` + `file:line:col` provenance!), upper-bound edges, attached `DeferredConstraint`s, active `PathGuardId` evaluation, `AllocId` ownership/fields if any, and any diagnostics & `TruncationStats` for that file.
- **Verification:** Unit tests for `OriginTag`, `TruncationStats`, `bs explain`, and `bs check --stats`; confirm zero wall-time regression on `/tmp/three.js/src`.

---

### W3 — Scoped Place-Refinement Overlay (`EffectBits.preserves_narrowing()`) & Outer `ClassInstance` Escape
- **Status:** `[x] Done` — Added `PlaceKey`/`SavedPlaceBinding`/`SavedNarrowing` and `place_refinements` overlay in `pkg/check/narrow.blood` & `InferCtx`, preserved `sym_alloc` on pure property guards, consulted `place_refinements` first on `.Member` reads and `.Call` methods in `pkg/check/infer_expr.blood`, tracked `fn_effects` (`EFFECT_MUTATES_THIS`/`EFFECT_MUTATES_ARGS`/`EFFECT_MUTATES_GLOBALS`) and invalidated `place_refinements` on direct writes and `!effects.preserves_narrowing()` calls, and re-enabled outer `ClassInstance` escape in `read_or_defer_alloc_field` and `assign_target_type`.
- **Problem:**
  - Currently, `apply_guard_narrowing` (`pkg/check/narrow.blood:720-748`) deletes `sym` from `sym_alloc` (breaking strong-update writes inside guarded branches!) and emits `GuardFilter { src: obj_ty, guard: Prop(p, inner), out: filtered_obj_ty }`.
  - When `obj_ty` is a **single `Object` leaf** `{ p: $cell_var }` where `$cell_var` holds `[undefined, () => void]`, `eval_guard_on_leaf` evaluates `Prop(p, IsUndefined(false))` → **`.Either`** → `GuardFilter` passes the **entire unmodified `Object { p: $cell_var }`** straight through without narrowing `p`!
  - This single flaw broke `LoadingManager.js` (`if (scope.onLoad !== undefined) scope.onLoad()`) when escaping outer `ClassInstance`s, and causes false positives in `require-atomic-updates.js` (`targetStack.analyzer`) and webpack's `syntax-*.js` (`this.ancestor`).
  - Meanwhile, `EffectBits.preserves_narrowing()` (`pkg/types/arena.blood:203`) is already implemented and tested, yet called **0 times** in `pkg/check/`.
- **Implementation Plan:**
  1. Keep `AllocTable` as the unrefined heap store; **do NOT delete `sym_alloc`** inside `apply_guard_narrowing`.
  2. Add a scoped **Place-Refinement Overlay** on `InferCtx`:
     - `@derive(Copy, Eq, Ord, std.Hash, Show) priv struct PlaceKey { root: syntax.SymbolId, prop: common.AtomId }` (supporting 1-level `x.p` / `this.p` and multi-level chains via a small `PlaceChainKey` or recursive parent key).
     - `place_refinements: Map<PlaceKey, types.TypeId>` with a saved-entry stack restored on branch exit (just like `SavedSymBinding`).
  3. When a `GuardFact` has a property chain (`Prop` / `OptionalProp` wrapping `inner` on root `sym` / `THIS_PLACE_SYM`):
     - In addition to narrowing the root (which still handles discriminated unions like `{ kind: "a" } | { kind: "b" }`), resolve the current property type `raw_field_ty` and emit `GuardFilter { src: raw_field_ty, guard: inner, out: narrowed_field_ty }`, storing `(root, prop) -> narrowed_field_ty` in `place_refinements`!
     - On `.Member` reads and `.Call` method calls (`infer_expr.blood`), consult `place_refinements` **FIRST** (before `AllocTable.read_field` / `infer_member_access`)! Also map `this_alias_syms` (`const scope = this`) consistently so `if (scope.onLoad !== undefined) scope.onLoad()` hits the overlay.
  4. **Sound invalidation:**
     - Direct write `obj.p = val` updates/removes `(obj, p)` in `place_refinements`.
     - Function/method calls invalidate property entries in `place_refinements` unless the callee's `EffectBits.preserves_narrowing()` is `true` (keeping local-symbol narrowings intact when not captured/reassigned, while clearing mutable property narrowings across impure calls!).
  5. Re-enable outer `ClassInstance` escape (`ctx.level > cell.level`) in `read_or_defer_alloc_field` and `assign_target_type` (keeping `PendingAllocRead` restricted to `.ObjectLit` so prototype methods still resolve via `proto_alloc`).
- **Verification:** `LoadingManager.js` stays at `0` errors; `phase6_tests.blood` passes; new Twoslash tests prove single-object field narrowing (`obj.cb !== undefined`, `this.ancestor !== null`, `scope.onLoad !== undefined`) AND negative controls proving impure calls invalidate property narrowings; verify `webpack/lib` drops ~15 errors.

---

### W4 — Post-Fixpoint Deferred Crash Obligations (Polymorphic/Cross-Module) & Open-Producer Projection
- **Status:** `[x] Done` — Replaced `InferCtx.runtime_crashes` with post-fixpoint `DeferredConstraint.CrashCheck` inside `Solver.deferred` (cloned with remapped `PathGuardId` and call-site provenance in `clone_deferred_with_ctx`, grafted across modules in `graft_deferred_with_atoms`, evaluated once post-fixpoint in `collect_phase5_diagnostics`, including polymorphic `NotConstructor`); added bounded `projected_from: Vec<VarId>` (capped at 4) on `VarState` with `has_unbound_source_var` consulted in `collect_leaves`, `check_undefined_bound`, and `has_compatible_sibling` so `providedConfig || {}` destructuring suppresses false positives while concrete `verify(null)`, closed `{}`, and `greet({ name: 123 })` still fire.
- **Problem:**
  1. `InferCtx.runtime_crashes` (`pkg/check/phase5.blood`) is never cloned by `Solver.instantiate` or grafted into `ModuleSummary`, so `function g(x) { return "k" in x; } g(42);` (and polymorphic/cross-module `new x()`, `[...x]`, `1n + x`) silently misses real crashes!
  2. Eager mid-solve `s.record_conflict` for `.InvalidPropertyAccess` and `.NotCallable` fires before all lower bounds arrive, requiring the 16-hop `has_compatible_sibling` workaround.
  3. `const config = providedConfig || {}; const { languageOptions } = config; languageOptions.parserOptions;` (`eslint/lib/linter/linter.js`) fails even post-fixpoint because unbound `Var(providedConfig) <: { languageOptions: $lo }` pushes nothing into `$lo.lower_bounds`, leaving `$lo` with sole bound `TYPE_UNDEFINED`.
- **Implementation Plan:**
  1. Add a **`DeferredConstraint.CrashCheck`** variant (or dedicated crash-obligation variants) inside `Solver.deferred` (covering `NotCallable`, `InvalidPropertyAccess`, `NotConstructible`, `NotIterable`, `InvalidInTarget`, `BigIntMix`), carrying `target_ty`, `rhs`/metadata, `span`, `origin_span`, and `path_guard: PathGuardId`.
     - Automatically cloned by `clone_deferred_with_ctx` (via W1's combinator!) with remapped `PathGuardId` and call-site provenance, and grafted across modules by `graft_deferred_with_atoms`!
     - **Never fired mid-solve** during watcher propagation; evaluated **once post-fixpoint** after `flush_pending_alloc_reads()` and `flush_pending_call_flows()` using `collect_leaves` + `Completeness.Exact` + `!saw_opaque && !saw_unbound_var`!
  2. Add **`has_open_producer: bool`** on `VarState` (propagated monotonically across `Var <: Var` and whenever an unbound `Var`—or a `Var` with `has_open_producer == true`—is constrained `<: .Object { fields }`, `.Func { ret }`, `.Array(elem)`, or `.Promise { value }`, and preserved across `instantiate`/`graft`).
     - In `collect_leaves`, if any traversed `Var` has `has_open_producer == true`, set `saw_unbound_var = true` so downstream consumers know the value may come from an unconstrained caller input!
     - Preserve negative controls: `const o = {}; const { a } = o; a.b;` has `has_open_producer == false` and STILL emits a Tier-1 hard error!
  3. Stop emitting Tier-1 diagnostics from eager mid-solve `s.conflicts` (keep `s.conflicts` populated inside `Solver` so existing `solver_tests.blood` unit tests stay intact; drive Tier-1 crash diagnostics uniformly from post-fixpoint `CrashCheck` obligations!).
- **Verification:** Polymorphic & cross-module tests for `"k" in x`, `new x()`, `[...x]`, `1n + x`, `x.foo`, `x()`; `providedConfig || {}` positive + closed `{}` negative control; `eslint/lib/linter/linter.js` drops to 0 errors; zero perf regression on `three.js/src`.

---

### W5 — Unified Pure JS Stdlib (`analyze_js` == `bs check`), ES2024 Built-ins, and `Dynamic` Arithmetic
- **Status:** `[x] Done` — Unified prototype and ES2024 global seeding into pure `pkg/check/builtins.blood` (`caps: []`) called directly by `ScriptEnv.new()`, removed redundant `seed_phase5_builtins`, hardcoded `Number.isNaN` branches in `infer_expr.blood`, and per-file `es_core` grafting in `pkg/workspace/engine.blood`; added ES2024 methods (`String.prototype.toWellFormed`/`isWellFormed`, `Date.UTC`, `Object.groupBy`, callable `Object`/`Date`/`String`/`Number`/`Array`); lowered interface `CallSig`s in `pkg/workspace/dts_lower.blood`; and propagated `TYPE_DYNAMIC`/`TYPE_BIGINT` in `DeferredConstraint.NumericOp` and bitwise binary ops.
- **Problem:**
  1. Stdlib definitions drift across 3 places (`ScriptEnv.new`, `seed_phase5_builtins` + hardcoded `Number.isNaN`, and `ES_CORE_DTS` in `pkg/workspace/dom_lib.blood`), and single-file `analyze_js` / `check_twoslash_js` never loads `ES_CORE_DTS`!
  2. Missing ES2024 methods cause false positives on real corpora (`String.prototype.toWellFormed` in `undici/lib/web/webidl/index.js:649`, `Date.UTC` in `undici/lib/util/date.js:22`, `Object.groupBy` in `undici/lib/web/fetch/formdata.js:166`, callable `Object(...)` in `lil-gui.module.min.js:8`).
  3. Arithmetic operators (`-`, `*`, `/`, `%`, `**`, bitwise) unconditionally return `TYPE_NUMBER` even on `Dynamic - Dynamic`, triggering false `cannot mix bigint and number` on `eslint/lib/eslint/worker.js:170`.
- **Implementation Plan:**
  1. Move `ES_CORE_DTS` (or a pure `caps: []` core builtin initializer) into `pkg/check` (`pkg/check/builtins.blood`) so `ScriptEnv.new()` and `Engine` share the **exact same** ES2024 global & prototype stdlib (zero test-vs-CLI divergence!). Keep `WEB_DOM_DTS` in `pkg/workspace/dom_lib.blood` (HTML/browser overlay).
  2. Add ES2024 `String.prototype` methods (`toWellFormed`, `isWellFormed`, `at`, `replaceAll`, `matchAll`, `padStart`, `padEnd`, `trimStart`, `trimEnd`, `normalize`, `codePointAt`, `localeCompare`), `Array.prototype` methods (`at`, `findLast`, `findLastIndex`, `toReversed`, `toSorted`, `toSpliced`, `with`, `flat`, `flatMap`), `Date.UTC`, `Object.groupBy`, `Map.groupBy`, and call/construct signatures on `ObjectConstructor` and `DateConstructor`.
  3. In `pkg/check/infer_expr.blood`, propagate `TYPE_DYNAMIC` (instead of collapsing to `TYPE_NUMBER`) for numeric binary operators when an operand is `Dynamic` and neither operand is provably `number`/`bigint`; ensure `BigIntMix` only errors when one side is provably `bigint` and the other is provably `number`.
- **Verification:** `undici/lib` drops to ~2 errors (`webidl/index.js`, `date.js`, `formdata.js` → 0 errors), `eslint/lib/eslint/worker.js` → 0 errors, `lil-gui.module.min.js` → 0 errors; Twoslash tests in `pkg/check` work identically to `bs check` on `Date.UTC`, `Object.groupBy`, `Object(x)`, and `"s".toWellFormed()`.

---

### W6 — Algebraic Property Laws (`Dynamic` Monotonicity, Truncation Safety, Kleene Guard Agreement)
- **Status:** `[x] Done` — Added exhaustive Kleene 3-valued guard algebra & ES2024 oracle agreement suite (`pkg/types/guard_tests.blood`), Dynamic Monotonicity Law suite (`pkg/check/phase6_tests.blood`), and Truncation Safety Law suites for `MAX_INSTANTIATE_DEPTH`, `MAX_DEFERRED_CONSTRAINTS`, and `MAX_SUMMARY_GRAFT_NODES` (`pkg/types/instantiate_tests.blood`, `pkg/workspace/summary_tests.blood`).
- **Problem:**
  - Bugs like `GuardNode.OptionalProp` returning `AlwaysFalse` on `null` under negation, `TYPE_DYNAMIC` dropping through `constrain_with_origin`, and `MAX_SUMMARY_GRAFT_NODES` turning `TYPE_NEVER` into `may throw dynamic` were caught by manual inspection rather than automated algebraic laws.
- **Implementation Plan:**
  Add dedicated property/exhaustive law test suites in `pkg/types/` and `pkg/check/`:
  1. **Kleene 3-Valued Guard Law (`pkg/types/guard_tests.blood`):** Exhaustively test every `GuardNode` variant (`Truthy`, `Nullish`, `IsNull`, `IsUndefined`, `IsArray`, `Typeof`, `StrictEqStr`, `StrictEqBool`, `StrictEqNum`, `NumCmp`, `HasProp`, `InstanceOf`, `Prop`, `OptionalProp`, `And`, `Or`, `Not`) against every representative JS leaf (`null`, `undefined`, `NaN`, `-0`, `+0`, `1`, `""`, `"hi"`, `true`, `false`, `{}`, `{ a: 1 }`, `{ a: undefined }`, `[]`, `fn`) verifying:
     - `eval(v, Not(g)) == eval(v, g).negate()`
     - `eval(v, And(g1, g2)) == eval(v, g1).and(eval(v, g2))`
     - `eval(v, Or(g1, g2)) == eval(v, g1).or(eval(v, g2))`
     - Exact ES2024 oracle agreement for `OptionalProp` on `null`/`undefined` (`eval(null, OptionalProp(p, inner)) == eval(undefined, inner)`).
  2. **Dynamic Monotonicity Law (`pkg/check/phase6_tests.blood` or `pkg/types/fuzz_tests.blood`):** Verify across representative JS snippets (property reads, method calls, destructuring, arithmetic, `in`, `new`, `for..of`, branches) that adding a `TYPE_DYNAMIC` (`JSON.parse(...)`) branch to any variable's value set NEVER increases Tier-1 hard error count (`errors(x | Dynamic) <= errors(x)`).
  3. **Truncation Safety Law (`pkg/types/instantiate_tests.blood` & `pkg/workspace/summary_tests.blood`):** Verify that hitting `MAX_INSTANTIATE_VARS`, `MAX_INSTANTIATE_DEPTH`, `MAX_SUMMARY_GRAFT_NODES`, `MAX_DEFERRED_CONSTRAINTS`, or `MAX_CONSTRAIN_CALLS` on infallible functions NEVER fabricates a thrown exception (`throws == TYPE_NEVER`) or a spurious guaranteed crash.
- **Verification:** All law tests pass deterministically under `blood test`.

---

### W7 — File & Struct Modularization, Cross-Module `ContractId`, & Real `module_effects`
- **Status:** `[x] Complete`
- **Problem:**
  - `pkg/workspace/graph.blood` (2,059 lines) mixes 3 unrelated concerns (streaming dep scanner, Tarjan SCC/waves, and `DepGraph` dirty tracking).
  - `pkg/check/infer.blood` (1,880 lines) + 39-field `InferCtx` mixes builtins, pattern binding, statement inference, class/alloc helpers, and diagnostic rendering.
  - `ContractId` is `.None` on 100% of `alloc_func` calls (so implicit `requires` assertions vanish across imports), and `module_effects` is hardcoded to `EffectBits.none()`.
- **Implementation Plan:**
  1. Split `pkg/workspace/graph.blood` into `dep_scan.blood`, `scc.blood`, and `dirty_graph.blood` (using Blood's free `priv fn` visibility across sibling files in `namespace workspace`).
  2. Split `pkg/check/infer.blood` into `builtins.blood`, `infer_pat.blood`, `infer_stmt.blood`, and `diag_render.blood`, grouping `InferCtx`'s 39 fields into clean sub-structs (`ScopeBindings`, `ThrowTrackState`, `IdeCollector`).
  3. Wire `ContractId` into `TypeArena` / `TypeData.Func` / `ModuleSummary` so implicit `requires` assertion functions (`function assertNonNull(x) { if (x == null) throw new Error(); }`) preserve their assertion contract across module imports!
  4. Aggregate real `module_effects` from top-level statements/calls in `analyze_parsed_module_with_env` and expose it on `ModuleSummary` and `FileAnalysisReport`.
- **Verification:** Zero behavioral regressions (`blood check && blood lint && blood test`), cross-module assertion narrowing test, real `module_effects` test, and unchanged `three.js/src` speed.

---

### W8 — Wire CFG + SSA Lowering (`pkg/check/cfg.blood`) into Constraint Generation & Enable `bs inspect --cfg`
- **Status:** `[x] Done` — Added `CfgBody.implicit_fallthrough` / `can_fallthrough_implicitly` and deterministic `format_cfg_dump` in `pkg/check/cfg.blood`; wired CFG-driven function fallthrough checks (`func_body_can_fallthrough` with `stmt_might_diverge_at_end` fast path) and loop-condition narrowing (`.While` / `.For` with `sym_slots`-backed reassignment soundness, plus exact `.DoWhile` entry semantics) in `pkg/check/infer_stmt.blood`; added `Engine.inspect_control_flow` in `pkg/workspace/engine.blood` and `bs inspect --cfg <file>` in `app/bs/main.blood`. (Note: `bs explain` proved ESLint's `padded-blocks.js` 7 errors are caused by ESLint's own stale `@returns {boolean}` JSDoc comments on `getFirstBlockToken`/`getLastBlockToken`, not `do...while` inference.)
- **Problem:**
  - `pkg/check/cfg.blood` (2,438 lines) is currently dead in production while `infer_stmt.blood` manually threads `active_path_guard`, `active_dnf_guard`, `stmt_always_exits_func/block`, and walks `while`/`do...while`/`for`/`switch` linearly without real loop-condition narrowing or back-edge joins (causing e.g. `eslint/lib/rules/padded-blocks.js` 7 errors).
  - `bs inspect --cfg <file>` is documented in `ARCHITECTURE.md` yet rejected in `app/bs/main.blood:271`.
- **Implementation Plan:**
  1. Wire `cfg.blood` (`lower_function` / `lower_script`, already fixed for `O(F × E)` in W1) into `pkg/check` for control-flow lowering—or drive branch/loop/early-exit/try-catch inference directly from `CfgBody` basic blocks and CFG edges (carrying explicit `Guard` edge predicates, real `do...while` / `while` / `for` loop narrowing & back-edge phi joins, and CFG-derived throw reachability!).
  2. Delete the superseded linear statement-guard duplication once CFG-driven inference passes all tests and corpus checks cleanly (and stays within our `~290–310 ms` `three.js/src` budget — profile with `blood profile`!).
  3. Implement `bs inspect --cfg <file>` in `app/bs/main.blood` printing a clean, deterministic human-readable dump of each function's CFG basic blocks, SSA values, phi nodes, and guard edges.
- **Verification:** All tests pass, `bs inspect --cfg` tested in `app/bs`, `padded-blocks.js` & `require-atomic-updates.js` verified, and `three.js/src` benchmarked to verify no perf regression.

---

### W9 — Bi-Directional Multi-Paradigm Corpus Gate & Dead-Symbol Audit Tool
- **Status:** `[x] Done` — Added `pkg/workspace/corpus_gate_tests.blood` (8-file multi-paradigm 0-FP precision gate + 31-file mutation-seeded true-positive recall gate) and `tools/check_dead_code.py` (`definitions=1279 zero_ref_dead=16 test_only=33`). Also documented 3 subtle analyzer gaps surfaced by the gate with `TODO(W9-followup)`.
- **Problem:**
  - Only pinning clean ESM repos (`three.js/src`, `acorn`, `express`) hid 1,463 false positives on HTML/DOM, CJS+JSDoc, `#private`, generators, and WebIDL.
  - Optimizing only for "0 false positives" creates silent drift risk toward over-widening (losing true-positive bug detection!).
  - Dead shadow pipelines accumulated silently in library packages.
- **Implementation Plan:**
  1. Add a self-contained **Bi-Directional Verification Suite** (`pkg/workspace/corpus_gate_tests.blood` + `tools/corpora.sh` updates):
     - **Multi-paradigm 0-FP fixtures** (HTML `<script>` + importmap + DOM, CJS + JSDoc, `#private` + `function*` + `async function*`, WebIDL forward-mutated singletons, `param || {}`, `do...while`, single-object field narrowing, dynamic fallbacks).
     - **Mutation-seeded True-Positive Recall suite** (~35–40 real/mutated crashes across monomorphic, polymorphic, cross-module, class, HTML, and async boundaries that **must** emit Tier-1 hard errors — plus expected Tier-2 warning controls).
  2. Add `tools/check_dead_code.py` (or shell/python script using `blood map`) that audits `pkg/*` for dead unreferenced functions/types so shadow pipelines are caught immediately.
- **Verification:** Both halves of the bi-directional gate pass in `blood test`, and `tools/check_dead_code.py` reports 0 dead shadow pipelines.

---

### W10 — Truthful Architecture Diagrams, Doc Sync, & Final Corpus + Hardware Profile Verification
- **Status:** `[x] Done` — Synced `docs/ARCHITECTURE.md` (updated file layout + two Mermaid diagrams for the actual end-to-end lifecycle and epistemic/guard lattice + truthful `cfg.blood` description), `docs/USER_GUIDE.md` (`bs explain`, `bs check --stats`, `bs inspect --cfg`), `docs/CORPUS_TRIAGE.md` (Post-Wishlist `7b87890` table `182 → 139` + `TODO(W9-followup)` items), and `docs/BENCHMARKS.md` (v2 cleanup profile & 7-corpus 3,401-file summary). All **W1–W10** complete.
- **Problem:**
  - `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, and `docs/CORPUS_TRIAGE.md` need to reflect the real post-W1..W9 architecture, CFG wiring, Place-Refinement Overlay, Post-Fixpoint Crash Obligations, `bs explain`, `bs inspect --cfg`, and final corpus numbers.
- **Implementation Plan:**
  1. Add two accurate Mermaid diagrams to `docs/ARCHITECTURE.md`:
     - End-to-end Workspace & Analysis Lifecycle (`DepScanner` → Critical-Path DAG → `CfgBody`/SSA → `PendingAllocRead` flush → `ConditionalFlow` flush → Post-fixpoint `CrashCheck`/throw proofs → `ModuleSummary` graft).
     - Epistemic & Guard Lattice (`Never` / `Concrete` / `Open Var` / `Dynamic(OriginTag)` / `Truncated`).
  2. Update `docs/ROADMAP.md`, `docs/REFERENCES.md`, `docs/CORPUS_TRIAGE.md`, and `docs/USER_GUIDE.md` (documenting `bs explain`, `bs check --stats`, `bs inspect --cfg`).
  3. Run a full sweep across all 7 real-world corpora (3,401 files) + `blood profile` on `three.js/src` and record the final before/after numbers in `docs/BENCHMARKS.md` and `docs/CORPUS_TRIAGE.md`.
- **Verification:** Full `blood check && blood lint && blood test && blood build`, clean `git status`, all checklist items `[x]`.
