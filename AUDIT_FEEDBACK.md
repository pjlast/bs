# External Audit Feedback (`047ce35..210cc32`)

**Audited Commit Range:** `047ce35..210cc32` (`HEAD = 210cc32`, 6 commits, `+3,941 / -334` lines across `pkg/` + `corpus/01..36`)
**Verification Method:** Built `--release` binary of `bs` at `210cc32` and tested corpus `--stats` plus targeted live JavaScript reproducers against both `bs` and V8 (`node`).

---

## Executive Summary

The new 36-chapter `corpus/01..36` **`bs` $\leftrightarrow$ `node` differential curriculum** (`corpus/harness.blood`) is a strong addition to the project. Driving `bs` through those chapters produced several genuine expression-level wins: element-polymorphic `.map`/`.filter`/`.reduce` when called directly on concrete `.Array`/`.Tuple` receivers in `constrain`, flow-sensitive local `let`/closure reassignments with point-in-time `// ^?` hovers, cross-module user-defined type predicates (`AssertionContract.is_predicate`), IEEE-754 division-by-zero literal folding (`10 / 0 -> Infinity`, `0 / 0 -> NaN`), and new runtime crash checks (`ClassCalledWithoutNew`, `new` on `async`/generator functions, unary `+1n`, `Symbol` coercion, and `undefined[0]`).

However, **several core soundness, epistemic-collapse (`dynamic_blind`), scalability, and architectural issues remain live at `210cc32`—and two metrics regressed:**
1. **`TruncationStats` silent `TYPE_DYNAMIC` collapses increased by +53%** on `axios/lib` + `undici/lib` + `eslint/lib` (`237,193` $\to$ **`362,914`** truncations, led by `instantiate_depth = 229,467` and `instantiate_vars = 121,371`).
2. **`dynamic_blind` call-site collapse on `acorn/src` + `express/lib` is unchanged at `69.8%`** (`15.8%` concrete calls).
3. **False `warning[floating_promise]` diagnostics on `axios/lib` doubled** (`3` $\to$ **`6`** in `Axios.js`).
4. **Live Tier-1 soundness holes and false positives** still reproduce on `try { ... } finally { ... }` without `catch`, `null.push(1)`, conditional heap writes (`if (cond) { o.fn = ... } o.fn()`), class instance field TDZ, and infinite-domain numeric guards (`if (typeof x === "number" && x > 0) divide(10, x)`).

Every finding below includes exact file/line locations at `210cc32`, a minimal live reproducer, root-cause analysis, and a concrete fix.

---

## 1. Genuine Wins Confirmed at `210cc32`

1. **Real `node` Subprocess Differential Harness** (`corpus/README.md`, `corpus/harness.blood:12-177`):
   - Running every `examples.js` in real V8 (`node`), asserting exact `stdout`, verifying `0` Tier-1 errors, rejecting `// ^? unknown` / `// ^? dynamic` collapses, and executing isolated `// @case fn | ExpectedError` snippets in `errors.js` against V8 is an excellent ground-truth harness.
2. **Direct `.Array`/`.Tuple` Higher-Order Combinator Dispatch in `constrain`** (`pkg/types/solver.blood:1690-1740`, `pkg/check/infer_expr.blood:780-809`):
   - `const nums = [1, 2, 3].map(x => x + 1); nums[0].notAMethod();` now catches `error: cannot call value of type undefined` (at `047ce35`, `.map` collapsed to `dynamic[]` and missed the crash).
3. **Point-in-Time Expression Hovers & Synchronous Local Reassignments** (`pkg/check/diag_render.blood:141-151`, `pkg/check/infer_stmt.blood:1343-1430`):
   - `ctx.expr_types` enables `// ^?` hover assertions on arbitrary expression references rather than final widened binding symbols.
4. **Cross-Module Type Predicates & Edge-Case Crash Checks** (`pkg/check/narrow.blood:878-925`, `pkg/check/phase5.blood:210-420`, `pkg/types/deferred.blood:340-360`):
   - Imported boolean type predicates narrow across module summaries, `10 / 0` folds to `Infinity`, and `ClassCalledWithoutNew`, `new asyncFn()`, `+1n`, `Symbol` coercion, and `undefined[0]` now emit Tier-1 errors.

---

## 2. Regressions & Unresolved Bugs Verified Live at `210cc32`

### Finding 1 — Instantiation Truncation Cliff Regressed +53% (`237,193` $\to$ `362,914`)

**Reproducer (`210cc32`):**
```sh
./bs check --stats .cache/corpora/axios/lib .cache/corpora/undici/lib .cache/corpora/eslint/lib
```
**Live Output:**
```text
stats: truncations=362914 (constrain_calls=10659, constrain_depth=9, deferred_cap=0,
       deferred_fires=21, instantiate_vars=121371, instantiate_depth=229467,
       graft_nodes=1315, dnf_clauses=72)
```

**Root Cause (`pkg/types/instantiate.blood:64-135`, `pkg/types/solver.blood:1460-1471`):**
1. `TypeArena` does not track a bottom-up `max_var_level: u32` (or `has_poly_vars` bit) per `TypeId`, so `instantiate_inner` recursively walks completely monomorphic subgraphs (large closed object shapes, stdlib interfaces, resolved class instances) down to `MAX_INSTANTIATE_DEPTH = 64` and bails out to `TYPE_DYNAMIC` (`OriginTag.BudgetTruncated`).
2. `InstCtx` maps `VarId -> TypeId` (`ctx.map`), **not** composite `TypeId -> TypeId` (`type_memo`), so shared DAG subtrees inside object/function signatures are re-traversed exponentially as trees instead of $O(|V| + |E|)$ DAGs, blowing past both `MAX_INSTANTIATE_DEPTH` (`229,467` hits) and `MAX_INSTANTIATE_VARS = 512` (`121,371` hits).
3. Commit `46d18b7` added rank-2 function instantiation directly inside `constrain(.Func, .Func)` (`pkg/types/solver.blood:1460-1471`), triggering `instantiate_func_at_call` inside hot subtyping loops without those two guards.

**Fix:**
- Store `max_var_level: Vec<u32>` in `TypeArena` on every allocated `TypeId`. In `instantiate_inner`, immediately return `ty` in $O(1)$ whenever `arena.max_var_level[ty.index()] <= target_level` (zero traversal of monomorphic subgraphs).
- Add a `type_memo: Map<TypeId, TypeId>` to `InstCtx` so DAG-shared composite `TypeId`s are cloned at most once per instantiation call.

---

### Finding 2 — `69.8% dynamic_blind` on `acorn` + `express` Is Unchanged

**Reproducer (`210cc32`):**
```sh
./bs check --stats .cache/corpora/acorn/acorn/src .cache/corpora/express/lib
```
**Live Output:**
```text
call-epistemics: total=2169 concrete=342 (15.8%) polymorphic_open=314 (14.5%) dynamic_blind=1513 (69.8%)
```

**Root Causes:**
1. **`DeferredConstraint.GetProp` & `infer_expr` Array Method Leaks:**
   - The new element-polymorphic `map`/`filter`/`find`/etc. synthesis only runs inside `constrain` (`pkg/types/solver.blood:1690-1740`).
   - Whenever property access goes through `DeferredConstraint.GetProp` (`pkg/types/deferred.blood:605,747`), `.Array(elem)` still resolves methods from `s.builtin_array_methods`, where `pkg/check/builtins.blood:149-177` still seeds:
     - `map`, `filter`, `slice`, `flat`, `concat`, `toSorted`, `toReversed`, `toSpliced` $\to$ `any_dyn_arr_fn` (returns `dynamic[]`!)
     - `at`, `find`, `findLast`, `reduce`, `reduceRight`, `pop`, `shift` $\to$ `any_dyn_fn` (returns `dynamic`!)
   - In addition, `pkg/check/infer_expr.blood:774-778` hardcodes `pop`, `shift`, and `splice` to return `types.TYPE_DYNAMIC` instead of `elem | undefined` / `elem[]`.
   - *(Note: `corpus/18_arrays_and_tuples/examples.js:29-47` omitted `// ^?` annotations on `doubled`, `evens`, `found`, `last`, `sliced`, and `flattened`, which masked cases where `.GetProp` still collapses to `dynamic[]` / `dynamic`.)*
2. **Cyclic Multi-File SCC Imports Dropped to `Dynamic` (`pkg/workspace/engine.blood:815`):**
   - `acorn/src` and `express/lib` rely heavily on cyclic ESM/CJS module SCCs.
   - In `pkg/workspace/engine.blood:815`, `if scc_of_file[dep_idx.to_u64()] != scc_id` explicitly skips intra-SCC edges, leaving cyclic imports as `UnresolvedImport` (`TYPE_DYNAMIC`).

**Fix:**
- Unify array method resolution between `constrain` and `DeferredConstraint.GetProp` so `.GetProp` on `.Array(elem)` / `.Tuple(elems)` synthesizes element-preserving signatures (and `pop`/`shift` return `elem | undefined`, `splice`/`slice`/`concat` return `elem[]`). Add `// ^?` assertions to every binding in `corpus/18_arrays_and_tuples/examples.js`.
- Run bounded fixed-point summary iteration (`MAX_SCC_ITERS = 4`) across multi-file SCCs: seed cyclic exports with open `Unknown` summary schemes on pass 0, re-analyze SCC members until export fingerprints stabilize, and commit diagnostics on the final pass.

---

### Finding 3 — Unsound Exception Swallowing in `try ... finally` (Without `catch`)

**Reproducer (`210cc32`):**
```js
// repro_try_finally.js
function boom() {
  try {
    throw new Error("boom");
  } finally {
    const cleaned = true;
  }
}
boom();
```
Running `./bs check --strict-throws repro_try_finally.js` exits **`0` (`0 error(s), 0 warning(s)`)**, even though `boom()` is **100% guaranteed to throw uncaught `Error` in V8**. (`corpus/27_exceptions_and_control_flow` only tested `try ... catch ... finally`, missing `try ... finally`.)

**Root Cause (`pkg/check/infer_stmt.blood:1300-1345`):**
```blood
let (_, try_throws_var) = env.solver.arena.fresh_throw_var(ctx.level, sn.span)
ctx.throws.active_throws_var = try_throws_var
ctx.throws.active_summary_throws_var = try_throws_var
...
infer_stmt(mut env, mut ctx, arena, sem, block)
...
ctx.throws.active_throws_var = saved_throws
ctx.throws.active_summary_throws_var = saved_summary_throws
...
if catch_body is .Some(cb) {
    ...
}
// BUG: No `else` branch! When `catch_body` is `.None`, `try_throws_var`
// (and any `ConditionalThrow` obligations targeting it) is abandoned!
```
Furthermore, if `finally_body` unconditionally `return`s or `throw`s, JS runtime semantics replace the `try` block's pending abrupt completion; otherwise (`catch_body is .None` and `finally` can complete normally), `try_throws_var` **must** flow into `saved_throws` / `saved_summary_throws`.

**Fix:**
When `catch_body is .None` (and `finally_body` does not unconditionally abruptly complete via `return`/`throw`), constrain `try_throws_var <: saved_throws` (and `saved_summary_throws` when distinct) so uncaught exceptions in `try ... finally` propagate cleanly.

---

### Finding 4 — Unsound `null.push(1)` / `undefined.pop()` Fast-Path

**Reproducer (`210cc32`):**
```js
// repro_null_push.js
const a = null;
a.push(1);
const b = undefined;
b.pop();
```
Running `./bs check repro_null_push.js` exits **`0` (`0 error(s), 0 warning(s)`)**, despite guaranteed V8 `TypeError` crashes on both lines.

**Root Cause (`pkg/check/infer_expr.blood:741-779`):**
Case 3 intercepts `.Member` calls named `push`, `pop`, `shift`, `unshift`, and `splice` before general member/call inference:
- It never registers a `CrashCheck` (`NullishMember` / `NotCallable`) on `recv_ty`.
- If `args` is empty (`b.pop()`), the `for aid in arg_slice` loop executes zero times (`recv_ty` isn't even passed to a deferred constraint!), and the branch returns `TYPE_NUMBER` or `TYPE_DYNAMIC` unconditionally.

**Fix:**
Always emit the nullish-receiver / non-callable-method `CrashCheck` obligation on `recv_ty` in Case 3 (or route `recv_ty` through `.GetProp` + `.Call` while keeping the `AllocId` element-widening side effect), and type `pop()`/`shift()` as `elem | undefined` rather than `TYPE_DYNAMIC`.

---

### Finding 5 — Conditional Heap Property Writes Still Escape Detection (`cfg.blood` Unwired)

**Reproducer (`210cc32`):**
```js
// repro_cond_heap.js
const o = {};
if (Math.random() > 0.5) {
  o.fn = () => 1;
}
o.fn();
```
Running `./bs check repro_cond_heap.js` exits **`0` (`0 error(s)`)** (and if the branch is never taken—or even `if (false) { o.fn = () => 1; }` when guarded by an `Either` condition—`o.fn` is strongly updated globally on `AllocId` without joining `undefined` from the fallthrough branch).

**Root Cause (`pkg/check/cfg.blood`, `pkg/check/infer.blood:108-125`, `pkg/check/infer_stmt.blood:1343-1430`):**
- `pkg/check/cfg.blood` (2,629 lines) is still completely unwired from `pkg/check`.
- Commit `60bfcf5` emulated SSA on top of the direct AST walker by adding 10 mutable tracking tables to `InferCtx` (`write_log`, `fn_captured_writes`, `fid_captured_writes`, `active_fn_outer_writes`, `escaped_captured_syms`, `local_fn_overwritten_syms`, etc.) plus recursive AST pre-scans (`collect_reassigned_syms_in_stmt`) before every loop, `switch`, and `try`, growing `infer_expr.blood` to **3,338 lines** and `infer_stmt.blood` to **2,335 lines**.
- However, `write_log` only snapshots/joins **lexical `SymbolId` bindings**, not **`AllocId` heap cell fields**. Strong updates to `AllocId` inside one branch of an `if`/`switch`/loop body mutate `ctx.allocs.cells[alloc_id]` globally without merging `TYPE_UNDEFINED` (missing property) along the sibling branch.

**Fix:**
Either wire the existing `cfg.blood` SSA/SSI pipeline (and delete the duplicated AST rollback/pre-scan machinery per `AGENTS.md` §1.10) or extend branch transaction logs to snapshot and join `AllocId` field maps (`present_in_then` $\cup$ `missing_in_else -> T | undefined`) across divergent control-flow branches.

---

### Finding 6 — Infinite-Domain Numeric Guards (`x > 0`, `x !== 0`) Lost on `TYPE_NUMBER`

**Reproducer (`210cc32`):**
```js
// repro_positive_div.js
function divide(a, b) {
  if (b === 0) throw new RangeError("div by zero");
  return a / b;
}

export function safeRatio(x) {
  if (typeof x === "number" && x > 0) {
    return divide(10, x);
  }
  return 0;
}
```
Running `./bs check --strict-throws repro_positive_div.js` fails with a **false positive**:
`error[may_throw]: may throw uncaught RangeError` (`corpus/28_success_typing_and_guards` only tested concrete literal `divide(10, 2)`).

**Root Cause:**
`GuardKind.NumCmp` exists in the guard algebra, and `filter_type_by_guard` filters finite `LiteralNum` leaves—but `typeof x === "number" && x > 0` leaves `x`'s type as the flat singleton `TYPE_NUMBER`. When `TYPE_NUMBER` flows into `divide(10, x)`, `b === 0` evaluates against `TYPE_NUMBER` as `Kleene.Either` because `x`'s `> 0` (implies `!== 0`, `not NaN`) proof is not carried on the value type or place refinement flowing into the call argument.

**Fix:**
Add a lightweight `RefinedNum` `TypeData` variant (carrying `[lo, hi]` `f64` bounds + `non_zero: bool` + `not_nan: bool`, widening to `TYPE_NUMBER` after bounded depth/joins) or propagate argument `GuardKind` facts through call-site `eval_guard` so `x > 0` / `x !== 0` proves `b === 0` is `Kleene.AlwaysFalse`.

---

### Finding 7 — False Tier-1 `tdz_access` Error on Class Instance Field Initializers

**Reproducer (`210cc32`):**
```js
// repro_class_tdz.js
class Widget {
  width = DEFAULT_WIDTH;
}
const DEFAULT_WIDTH = 100;
const w = new Widget();
```
Running `./bs check repro_class_tdz.js` emits a **false Tier-1 Hard Error** (`error[tdz_access]`), violating the Zero-FP Hard Error invariant (`node repro_class_tdz.js` succeeds and sets `w.width === 100`).

**Root Cause (`pkg/syntax/semantic.blood`):**
ES2022 non-`static` class field initializers (`width = DEFAULT_WIDTH`) execute inside the constructor when `new Widget()` runs—**not** when the `class Widget` declaration is evaluated. Only `static` fields, `static {}` blocks, `extends` heritage clauses, and computed property keys `[expr]` evaluate at `class` definition time.

**Fix:**
Treat non-`static` class field initializer bodies like method/constructor bodies (deferred contour) during TDZ analysis in `pkg/syntax/semantic.blood`, while keeping `static` field initializers, `static {}` blocks, `extends` expressions, and computed field keys in the enclosing lexical evaluation timeline.

---

### Finding 8 — False `warning[floating_promise]` Diagnostics Doubled on `axios/lib` (`3` $\to$ `6`)

**Reproducer (`210cc32`):**
```sh
./bs check .cache/corpora/axios/lib
```
Emits **6 false `warning[floating_promise]` warnings** in `Axios.js` (lines `266`, `283`, `291`, `296`, `307`, `315`, up from 3 at `047ce35`) on patterns like:
```js
promise = Promise.reject(new AxiosError(...));
// ...
return promise;
```
and interceptor `.then(...)` chains stored into `promise` and later returned or `.then(..., onRejected)`-handled.

**Fix:**
Only flag a Promise-producing expression as a floating promise when its value is **discarded** (e.g., direct `StmtKind.Expr` whose result is not assigned, returned, `await`ed, passed as an argument, or chained with `.catch(...)` / 2-arg `.then(onFulfilled, onRejected)`).

---

### Finding 9 — Remaining Architectural & Incremental Soundness Hazards

1. **In-Place `TypeArena` Mutation (`pkg/types/deferred.blood:793,808`, `pkg/check/infer_pat.blood:232,238`, `pkg/check/infer_expr.blood:963`):**
   - `arena.types[ty.index()] = .Object { fields, open: true, .. }` mutates existing `TypeId` slots in place after allocation. If that `TypeId` was already interned into a `.Union`, cached in a coinductive pair set, or referenced across polymorphic bounds, mutating its `TypeData` silently corrupts structural identity. Keep `TypeArena` append-only and model extensible shapes via `AllocId` cells or row variables (`VarId`).
2. **Unsound Incremental Early-Cutoff Fingerprinting (`pkg/workspace/summary.blood:765-769`):**
   - In `summary.blood:765`, `.NumCmp { op, bits, positive }` still contains `let _ = op`, hashing `x < 0` and `x > 0` to the **exact same summary fingerprint**! Editing an exported guard from `if (x < 0) throw ...` to `if (x > 0) throw ...` falsely triggers early cutoff and skips re-checking importers.
   - Hash `op.tag()` in `.NumCmp`, and ensure `ModuleSummary` fingerprints structurally hash every `ConditionalThrow` and exported `CrashCheck` guard DNF rather than relying solely on formatted type strings.
3. **Dual Mid-Solve `solver.conflicts` + Post-Fixpoint `CrashCheck` (`pkg/check/diag_render.blood:60-68`):**
   - Completing the migration of remaining runtime crash diagnostics out of eager mid-solve `solver.conflicts` into post-fixpoint `DeferredConstraint.CrashCheck` removes order-dependent mid-solve state and eliminates string-key diagnostic deduplication.
4. **LSP Workspace Integration (`pkg/lsp/server.blood`):**
   - `bs lsp` still tracks opened document buffers independently rather than routing workspace project discovery and cross-file imports for unopened files through `workspace.Engine`.

---

## 3. Suggested Regression Gate Checklist

As each item above is addressed, add both a positive (`// @error`) and negative (`// @no-error` + V8 `node` execution) test to `corpus/` and `blood test`:

- [ ] `try { throw new Error("x"); } finally { cleanup(); }` emits uncaught `Error` (`--strict-throws`), while `try { throw new Error("x"); } finally { return 42; }` does not throw.
- [ ] `const a = null; a.push(1);` and `const b = undefined; b.pop();` emit Tier-1 nullish-receiver errors, while `const xs = [1, 2]; const last = xs.pop();` infers `number | undefined` (never `dynamic`).
- [ ] `corpus/18_arrays_and_tuples/examples.js` asserts exact `// ^?` types (zero `dynamic` / `dynamic[]`) on `.map`, `.filter`, `.find`, `.at`, `.slice`, `.pop`, `.shift`, and `.reduce`, including when the receiver flows through a function parameter or object property (`.GetProp` path).
- [ ] `const o = {}; if (cond) { o.fn = () => 1; } o.fn();` catches the potential `undefined` call (`o.fn` has type `(() => 1) | undefined`).
- [ ] `if (typeof x === "number" && x > 0) return divide(10, x);` emits `0` errors/warnings under `--strict-throws`, while `if (typeof x === "number" && x >= 0) return divide(10, x);` still warns `may throw RangeError`.
- [ ] `class Widget { width = DEFAULT_WIDTH; } const DEFAULT_WIDTH = 100; new Widget();` emits `0` errors, while `class Bad extends Base {} class Base {}` still emits Tier-1 `tdz_access`.
- [ ] Incremental summary test: mutating `if (x < 0) throw new RangeError()` to `if (x > 0) throw new RangeError()` in module `A` invalidates module `A`'s fingerprint and updates importer `B`'s diagnostics.
- [ ] Corpus `--stats` gate: `truncations` on `axios/lib` + `undici/lib` + `eslint/lib` drops by $>95\%$ via `max_var_level` + DAG `type_memo`, and `dynamic_blind` on `acorn/src` + `express/lib` drops well below `30%` via `.GetProp` array combinators + intra-SCC fixed-point iteration.
