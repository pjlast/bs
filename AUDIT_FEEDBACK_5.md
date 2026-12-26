# Comprehensive Audit Report — Round 5 (`b95d893..89af38d`)

**Audited Commit:** `89af38d` (`HEAD`, `docs(audit): complete Round 4 remediation and update corpus triage & references`)
**Delta Since `AUDIT_FEEDBACK_4.md`:** `b95d893..89af38d` (13 commits, 62 files changed, `+16,103 / -940` lines)
**Compiler & Gate Status:** `blood 0.0.23` | `blood check`: **pass** | `blood lint`: **0 warnings** | `blood test`: **553/553 pass** | `tools/verify_site_wasm.mjs`: **65/65 presets, 455/455 Twoslash pills pass** | `tools/corpora.sh check --quick`: **10/10 pass**

---

## Executive Summary

The 13 commits since `AUDIT_FEEDBACK_4.md` represent a massive, disciplined remediation push:

- **Real-world corpus precision recovered by `-91.4%` (`6,292 -> 540` total errors across 18 repositories; `14/18` repositories at `0` non-JSDoc runtime crash errors)**, backed by an automated `./tools/corpora.sh check [--quick]` CI precision & wall-clock ratchet.
- **Manual verification of the remaining JSDoc errors** across `express/lib` (`utils.js:56, 171`), `koa/lib` (`response.js:323, 484`), `commander/lib` (`command.js:982`), `chartjs/src`, `undici/lib`, and `three.js/src` (`CameraHelper.js:11` instantiating `@abstract Camera`, `RenderTarget.js:150` writing `Texture`'s `@readonly`, `BufferAttributeNode.js:151` assigning `InterleavedBufferAttribute` to `?BufferAttribute`) confirms **those JSDoc findings are genuine upstream JSDoc mismatches**.
- **Every single explicit reproducer from `AUDIT_FEEDBACK_4.md` now passes**, including:
  - Higher-order `@template` functions (`runProducer(() => 42)`, `mapArr([1, 2], x => x.toFixed())`, throwing callbacks, and contravariant `capture(emit => emit(42))`);
  - Cross-module JSDoc contracts (`@abstract`, `@private`, `@protected`, `@readonly`, `{import("./lib.js").User}`, `@import`) and sequential HTML `<script>` persistence;
  - Intra-file bracket access (`b["token"]`, `b["port"] = 9090`), indirect `new Ctor()`, `@type {number[]} xs.push("bad")`, `Set<T>` / `Map<K, V>`, and `@template T @typedef Box<T>`;
  - `isNaN(1n)` / `isNaN(Symbol())` / `[Symbol()] / 2` `TypeError`s and `warning[guaranteed_nan]` on `"hello" / 2` (`0` false positives across all 18 corpora);
  - All 4 fourth-order `try..finally` / `never`-helper CFG reproducers (plus fifth-order `throw` overridden by `finally { return }` and `return` overridden by `finally { throw }`);
  - Intrinsic interval producers (`.length >= 0`, `.size >= 0`, `indexOf >= -1`), `--stats` `open_poly` vs `unexplained` split, `Record<string, V>` pretty-printing, and LSP `@throws` quick-fixes.

### What Remains: 5 Genuine Soundness/Precision Bugs & 2 Architectural/Throughput Hotspots

Fresh V8-verified adversarial testing, real-corpus inspection of the `14` remaining non-JSDoc errors in `prettier` / `eslint` / `webpack`, and hardware PMU profiling uncovered **five concrete bugs in the new code**—including **two P0 soundness holes that silently mask guaranteed V8 `TypeError` crashes with `0` errors**—plus **monolith regrowth (`infer_expr.blood` at 5,369 lines, `infer_stmt.blood` at 5,248 lines) and `38.1M` heap allocations / `13.2%` L1i stalls** explaining why per-file throughput is still `6x–27x` slower than pre-JSDoc (`6dc267e`).

---

## 1. Two P0 V8-Verified Soundness Holes (Guaranteed Runtime Crashes Masked With `0` Errors)

### 1.1 `is_sentinel_null_ret` + `@returns` Caller Isolation + `jsdoc_type_allows_null_value` Mask Guaranteed `null` Dereferences (Even on `@returns {string}` and `@returns {!User}`!)

- **Where:**
  - `pkg/check/infer_stmt.blood:1173-1202` (`is_sentinel_null_ret`) and `1265-1299` (`jsdoc_final_ret` caller isolation)
  - `pkg/types/jsdoc_contract.blood:67-128` (`jsdoc_type_allows_null_value`)
  - `pkg/check/jsdoc_apply.blood:271-273` (`.JSDocNonNullable(inner)` discarding `!`)
- **Live V8-Verified Reproducers (ALL THREE crash Node V8 with `TypeError`, ALL THREE report `0 errors, 0 warnings` in `bs`!):**
  ```js
  // Case A: Primitive `@returns {string}` with conditional `return null`!
  /**
   * @param {boolean} missing
   * @returns {string}
   */
  function getLabel(missing) {
    if (missing) return null; // <-- skipped by `is_sentinel_null_ret` (`0` JSDoc errors!)
    return "ok";
  }
  console.log(getLabel(true).toUpperCase()); // V8: TypeError! `bs`: 0 errors!

  // Case B: Explicit JSDoc-3 non-nullable `@returns {!User}` (and `@returns {User}`)!
  class User {
    constructor(name) { this.name = name; }
  }
  /**
   * @param {boolean} missing
   * @returns {!User}
   */
  function findUser(missing) {
    if (missing) return null; // <-- `0` JSDoc errors even with explicit `!User`!
    return new User("Ada");
  }
  console.log(findUser(true).name.toUpperCase()); // V8: TypeError! `bs`: 0 errors!

  // Case C: Explicit `@type {string | undefined}` and `@type {!User}` accepting `null`!
  /** @type {string | undefined} */
  const s = null; // `0` errors (`jsdoc_type_allows_null_value` line 74: `if jsdoc_type_allows_undefined -> true`!)
  /** @type {!User} */
  const u = null; // `0` errors (`.JSDocNonNullable` strips `!` at `jsdoc_apply.blood:271`!)
  ```
- **Exact Three-Part Root Cause:**
  1. **`pkg/check/infer_stmt.blood:1184-1186` (`is_sentinel_null_ret`):**
     ```blood
     let is_sentinel_null_ret = has_non_nullish_value_return
         && ret_val_ty == types.TYPE_NULL
     if !is_bare_guard_ret && !is_sentinel_null_ret {
     ```
     Whenever a function has *any* non-nullish `return` (`return "ok"` or `return new User("Ada")`), `is_sentinel_null_ret` **completely suppresses the `@returns` contract `CrashCheck` on `return null`**—even when the annotation is `@returns {string}`, `@returns {number}`, or `@returns {!User}`!
  2. **`pkg/check/infer_stmt.blood:1265-1299` (`jsdoc_final_ret` caller override):**
     `ret_is_exhaustively_null` only preserves the body's `null` when *every* return leaf is `null`. For `if (missing) return null; return "ok";`, line 1298 **overwrites the caller-visible return type with `lowered` (`string` or `User`)**, erasing the `null` return branch that `getLabel(true)` / `findUser(true)` actually executes! Thus **neither** the callee (`return null`) **nor** the caller (`.toUpperCase()`) emits an error—adding JSDoc actively hides a guaranteed runtime crash that unannotated `bs` caught!
  3. **`pkg/types/jsdoc_contract.blood:74-76` & `pkg/check/jsdoc_apply.blood:271-273`:**
     - `jsdoc_contract.blood:74` (`if jsdoc_type_allows_undefined(arena, ty, 0) { return true }`) conflates `undefined` with `null`, making `string | undefined`, `number | undefined`, and `[optionalParam]` silently accept `null`.
     - `jsdoc_apply.blood:271` (`.JSDocNonNullable(inner)`) discards the JSDoc-3 `!` non-nullable operator instead of marking the lowered type non-nullable.
- **Concrete Fix:**
  1. **Never erase an unverified `null` or `undefined` return from callers!** Either:
     - Check `return null` honestly against `expected_body_ret` (removing `is_sentinel_null_ret` on primitives/non-nullable types!), **and** whenever `jsdoc_type_allows_null_value` (or `is_bare_guard_ret`) permits `null` / `undefined` in the body without emitting a JSDoc error, **union `TYPE_NULL` / `TYPE_UNDEFINED` into `jsdoc_final_ret`** (or preserve the conditional `ConditionalFlow` return `Var` when `missing` is `true`!) so `findUser(true).name` still catches the guaranteed `null` dereference!
  2. Remove `if jsdoc_type_allows_undefined(arena, ty, 0) { return true }` from `jsdoc_type_allows_null_value` (`T | undefined` allows `undefined`, **not** `null`).
  3. Track explicit `.JSDocNonNullable` (`!User`, `!Object`, `!Array`, `!Function`) on `TypeArena` (e.g. `non_nullable_jsdoc_types: Set<TypeId>`) so `!User` rejects `null` in `jsdoc_type_allows_null_value`.

---

### 1.2 `Math.max`, `Math.min`, and `Math.abs` Seed `not_nan` Intrinsic Bounds Without Proving Arguments Cannot Be `NaN`

- **Where:** `pkg/check/infer_expr.blood:823-861` (`try_seed_math_or_index_call_ret`) + `pkg/types/guard.blood:2609`.
- **Live V8-Verified Reproducer (V8 guaranteed throws `TypeError`; `bs` emits `0` errors + false `warning[unreachable_code]`!):**
  ```js
  function clampNonNeg(x) {
    const m = Math.max(0, x); // (identical bug on `Math.abs(x)` and `Math.min(0, x)`)
    if (Number.isNaN(m)) {
      throw new TypeError("got NaN");
    }
    return m;
  }
  clampNonNeg(undefined); // V8: uncaught TypeError: got NaN! `bs`: 0 errors + false warning[unreachable_code]!
  ```
- **Exact Root Cause:**
  In `pkg/check/infer_expr.blood:823-836`:
  ```blood
  let any_nan = for a_ty in arg_tys {
      if is_guaranteed_nan_ty(env.solver, a_ty) {
          break true
      }
  } else {
      false
  }
  if pname == "abs" && arg_tys.len() == 1 && !has_spread && !any_nan {
      ...
      return seed_intrinsic_num_var(mut env, ctx.level, span, 0.0, .None)
  }
  ```
  `!is_guaranteed_nan_ty(a_ty)` only checks that no argument is **100% guaranteed `NaN`**—it passes when `a_ty` is unconstrained `unknown`, `undefined`, `string`, or general `number` (all of which can evaluate/coerce to `NaN` in ECMA-262 `Math.max` / `Math.min` / `Math.abs`, which propagate `NaN` if *any* argument coerces to `NaN`!). Because `ProvenFacts` treats any variable in `intrinsic_num_bounds` as `not_nan` (`guard.blood:2609`), `Number.isNaN(m)` and `!(m >= 0)` are falsely proved `AlwaysFalse`, **emitting false `warning[unreachable_code]` and pruning guaranteed `throw`s/crashes inside the `NaN`-handling branch!**
- **Concrete Fix:**
  Add a helper `is_proven_non_nan_number(solver, ty)` (true for finite `LiteralNum`, `Var` with `intrinsic_num_bounds` or `ProvenFacts.not_nan && is_number`, `boolean`, `null`) and seed `intrinsic_num_bounds` on `Math.abs(x)`, `Math.max(...)`, and `Math.min(...)` **only when every argument satisfies `is_proven_non_nan_number`**.
  *(Note: `.length`, `.size`, `.byteLength`, `.byteOffset`, `indexOf`, `x >>> k`, and `x & mask` produce non-`NaN` IEEE-754 integers unconditionally in ECMA-262, so `divide(100, arr.length + 1)` remains `0` warnings; for `divide(100, Math.max(1, x))`, `Math.max(1, x)` is either `>= 1` or `NaN`, and in IEEE-754 **`NaN === 0` is ALSO `false`**, so you can add a separate `not_zero` / `IntrinsicNumFact { min_non_nan: 1.0, may_be_nan: true }` flag that proves `m === 0` is `AlwaysFalse` **without** falsely proving `Number.isNaN(m)` is `AlwaysFalse`!)*

---

## 2. Three Real-Corpus Non-JSDoc False Positives (`prettier` & `eslint`)

### 2.1 `prettier/src/language-js/parse/angular.js:48:1` — Bounded `@template` Skolems & Value-Identifier `@typedef`s (`error: cannot call value of type ParseMethod`)

- **Where:** `pkg/types/solver.blood:1816-1833` and `pkg/check/jsdoc_apply.blood:471-525`.
- **What `angular.js` Does:**
  ```js
  import { parseAction, parseBinding, ... } from "angular-estree-parser";
  /** @typedef { | parseAction | parseBinding | ... } Parsers */
  /**
   * @template {Parsers} ParseMethod
   * @param {ParseMethod} parseMethod
   */
  function createParser(parseMethod) {
    return { parse(text) { let node = parseMethod(text); ... } };
  }
  ```
- **Two Compounding Bugs:**
  1. In `jsdoc_apply.blood:471-525`, `.TypeRef` looks up `typedefs`, built-in constructors, and `class_infos`, but **never falls back to value bindings (`ctx.sym_schemes` / `ctx.sym_types`) as implicit `typeof parseAction`** (a common JSDoc idiom when referencing imported functions), so `Parsers` lowers to `TYPE_UNKNOWN`.
  2. In `pkg/types/solver.blood:1817`:
     ```blood
     if l is .Object { class_id: .Some(cid), .. } && s.arena.lookup_rigid_skolem(cid) is .Some((_, .None)) {
     ```
     `constrain` only exempts **unbounded** `@template T` Skolems (`.Some((_, .None))`) from `.NotCallable` (and `.Array`/`.Tuple` at line 1828)! Whenever `@template {Bound} T` has `.Some((_, .Some(bound_ty)))`—even if `bound_ty` is `TYPE_DYNAMIC`, `TYPE_UNKNOWN`, `.Func`, or a union of functions!—`constrain` treats the Skolem `.Object` leaf as provably non-callable (`is_non_callable_data(l) == true`) and emits a false Tier-1 `cannot call value of type ParseMethod` at function header `48:1`!
- **Fix:**
  1. In `solver.blood:1817` (and `1828`, plus `NotConstructor` / `NotIterable` in `phase5.blood`), when `lookup_rigid_skolem(cid)` returns `.Some((_, .Some(bound_ty)))`, delegate callability/iterability/constructibility to **`bound_ty`** instead of rejecting `Skolem(T)` as a plain `Object`!
  2. In `jsdoc_apply.blood`, when a `.TypeRef` matches neither a typedef, built-in type, nor class, check lexical value bindings (`typeof` fallback) before returning `TYPE_UNKNOWN`.

---

### 2.2 `prettier/src/language-js/print/ternary-old.js:238:7, 335:29` — Contradictory `cannot read element of undefined | unknown` (Emitted 3x at Same Span)

- **Where:** `pkg/check/phase5.blood:583-612` (`CrashCheckKind.NullishPropertyRead`) + `collect_leaves` on empty `is_flow_var` branches.
- **Observed Diagnostic:**
  ```text
  error[nullish_property_read]: cannot read element of `undefined | unknown` (`TypeError`)
    --> prettier/src/language-js/print/ternary-old.js:335:29 (emitted 3 duplicate times!)
     = note: ternary-old.js:227:17: indexed here: `(prop) => currentParent[prop] !== previousParent`
  ```
- **Exact Root Cause:**
  1. In `ternary-old.js:216-228`:
     ```js
     let currentParent;
     do {
       previousParent = currentParent || node;
       currentParent = path.getParentNode(i);
       i++;
     } while (currentParent && ... && testNodePropertyNames.every((prop) => currentParent[prop] !== previousParent));
     ```
     `let currentParent;` seeds `TYPE_UNDEFINED` into `sym_slots[currentParent]`, and `path.getParentNode(i)` (`path` is `@import AstPath`) flows an unpopulated `Var` into `sym_slots[currentParent]`. Inside the arrow `(prop) => currentParent[prop]`, `currentParent` reads the un-narrowed mutable slot (`undefined | Var`), which `format_type` prints as **`undefined | unknown`**—yet `collect_leaves(target)` in `phase5.blood:587` sees only `[TYPE_UNDEFINED]` with `cl.is_exhaustive_proof_set() == true`, proclaiming a guaranteed `TypeError` on a type whose own pretty-printer says `undefined | unknown`!
  2. Furthermore, `CrashDedupKey` (`phase5.blood:601`) sets `aux: target.index().to_u32()`, so three instantiated call-site `TypeId`s produce **three duplicate diagnostics at the exact same `report_span` (`335:29`)**.
- **Fix:**
  1. Never allow `NullishPropertyRead` (`phase5.blood:583-612`) to treat `target` as exhaustively nullish when `target` contains any empty `Var` branch projected/returned from a method call or open collection read (if `format_type(target)` contains `unknown`, `target` is **by definition** not provably `null | undefined`!).
  2. Also bonus precision win: inside `while (currentParent && arr.every((prop) => currentParent[prop]))`, synchronous `Array.prototype.every`/`some`/`map`/`filter`/`forEach` callbacks invoked immediately without intervening writes to `currentParent` can safely preserve `currentParent`'s enclosing guard narrowing!
  3. Deduplicate `NullishPropertyRead` on `(report_span.start, report_span.end, tag: 1)` (with `aux: 0` or deduplicated message string, matching line 541's `seen_jsdoc_msgs`) so call-site clones never spam duplicate errors on the same span.

---

### 2.3 `eslint/lib` Cascading Non-JSDoc Errors (`no-trailing-spaces.js:216`, `padded-blocks.js:301,322`, `eslint-helpers.js:1099:1`)

1. **Broken `@returns` Annotations Cascading Into Fake Caller Runtime Crashes (`no-trailing-spaces.js:216`, `padded-blocks.js:301,322`):**
   - In `no-trailing-spaces.js:121-138`, `getCommentLineNumbers` has a stale JSDoc `@returns {number[]}` annotation while its body returns `new Set()`.
   - `bs` properly reports `error[jsdoc_contract]` on `getCommentLineNumbers`—**and then `jsdoc_final_ret` (`infer_stmt.blood:1298`) forces callers to see `number[]` instead of `Set`**, causing `commentLineNumbers.has(lineNumber)` at line 216 to report a **second, false non-JSDoc runtime crash** (`error: cannot call value of type undefined`)! Same cascade in `padded-blocks.js:301,322` (stale `@returns {boolean}` on helpers returning `Token`).
   - **Fix (`infer_stmt.blood:1221-1300`):** Check whether the function body's concrete `ret_ty` leaves actually satisfy `check_jsdoc_assignable(ret_ty, lowered)`! When a function body **provably violates** its own `@returns {T}` contract (so `error[jsdoc_contract]` is already emitted on the callee!), **do not replace `ret_ty` with the broken `lowered` type for callers**—keep `ret_ty` (or `Union([ret_ty, lowered])`) so callers don't suffer cascading phantom runtime errors!
2. **Header Span on `@param` Property Access Conflict (`eslint-helpers.js:1099:1`):**
   - In `shouldMessageBeFixed` (`eslint-helpers.js:1099`), `@param {string[]} fixTypes` contradicts `fixTypes.has(...)` inside the body, but the diagnostic points to `1099:1` (`function shouldMessageBeFixed`) instead of the `fixTypes.has(...)` member-call expression span because `instantiate_for_body_verify` used the function's span when constraining `jsdoc_param_hint` against the body! Using each `upper_bound`'s recorded consumption span points the developer directly to `fixTypes.has(...)`.

---

### 2.4 Minor Polish Gaps Spotted in Round 5

1. **`.HasProp` (`"k" in obj`) Not Stripped Across Impure Calls / `await` (`pkg/check/narrow.blood:223-281`):**
   `guard_contains_prop` and `strip_mutable_prop_guards` strip `.Prop` and `.OptionalProp` from `ctx.throws.active_dnf_guard` across impure calls, `await`, and `yield`, **but omit `.HasProp { .. }`** (`if (!("ready" in obj)) { init(obj); if ("ready" in obj) ... }`). Add `.HasProp { .. } => true` / `.None` alongside `.Prop` and `.OptionalProp`.
2. **Misleading Diagnostic Text on `isNaN(1n)`:**
   `isNaN(1n)` reuses `CrashCheckKind.UnaryPlusBigInt`, printing `cannot convert bigint value to number with unary + (TypeError)` even though there is no unary `+`. Generalizing the message to `cannot convert bigint value to number (TypeError)` makes it accurate for unary `+`, `isNaN(1n)`, and future `ToNumber` sites.
3. **3 New Dead Functions in `tools/check_dead_code.py` (`zero_ref_dead: 6 -> 9`):**
   - `pkg/check/infer_stmt.blood:3846`: `priv fn reconcile_two_branch_alloc_writes`
   - `pkg/check/jsdoc_apply.blood:12`: `priv fn strip_poly_vars_for_jsdoc`
   - `pkg/check/explain.blood:594`: `pub fn explain_module_at_offset`

---

## 3. Architectural Health & Throughput Profile (`6x–27x` Gap vs. Pre-JSDoc)

While wall-clock time improved `5x` from `b95d893` (`three.js/src`: `40.0s -> 8.15s`, `webpack/lib`: `100.7s -> 55.7s`), it remains **`6x–27x` slower than `6dc267e`** (`three.js/src`: `0.30s -> 8.15s`, `webpack/lib`: `5.63s -> 55.7s`, `moment/src` [0 JSDoc errors!]: `0.42s -> 2.23s`).

Running `blood profile bs.main --release` on `three-full/src/nodes` (225 files) and `moment/src` (451 files) surfaced the exact hardware and structural culprits:

```text
[three-full/src/nodes — 225 files]
  wall: 4,200.82 ms | rss: 1,651.6 MiB | insns: 81.150B | cycles: 76.763B | ipc: 1.06 | br-miss: 192.31M

[moment/src — 451 files, 0 JSDoc errors]
  wall: 2,227.56 ms | rss: 478.1 MiB   | insns: 71.003B | allocs: 38.14M (84,500 heap allocs/file!) | fe-stall: 13.2%

STATIC FUNCTIONS (compiled x86-64 machine code size & stack spills):
  check.infer_stmt      : 51,752 B code | 4,096 B stack frame | 2,754 register spills
  check.infer_expr      : 49,638 B code | 4,096 B stack frame | 2,281 register spills
  check.infer_call_expr : 31,428 B code | 2,952 B stack frame | 1,257 register spills
```

### Three High-Leverage Fixes for Both Speed and Maintainability

1. **Eliminate Four Quadratic Linear Scans in `TypeArena` & `jsdoc_apply` (`pkg/types/arena.blood`, `pkg/check/jsdoc_apply.blood`):**
   - `TypeArena.collect_class_member_meta` (`arena.blood:1473-1496`) scans **every `(ClassId, AtomId)` key in `arena.class_member_meta`** on **every grafted class** (`summary.blood:64, 98, 111`)—*even when `find_class_by_origin` already found `existing_cid` in `dst`!* Store a per-class `Vec<(AtomId, ClassMemberMeta)>` indexed by `ClassId` (and skip `copy_class_member_meta` on cache hits when immutable).
   - `TypeArena.find_class_by_origin` (`arena.blood:1514-1530`) and `find_builtin_class` (`arena.blood:1499-1511`) linearly scan `0..arena.classes.len()` on every grafted class; replace with `Map<(u64, Span), ClassId>` and a fixed built-in `ClassId` table.
   - `TypeArena.collect_obj_ext_props` (`arena.blood:1356-1365`) scans **every key in `arena.obj_ext_props`** on every grafted `.Object` (`summary.blood:681`) and JSDoc dictionary check; guard with `if arena.obj_ext_props.is_empty() { return [] }` and index by `TypeId -> Vec<(AtomId, TypeId)>`.
   - `lower_ts_type_node` `.TypeRef` (`jsdoc_apply.blood:506`) linearly scans `for sym_id in class_infos.keys_view()` comparing `sem.symbol(sym_id).name == name` on every type reference; index `class_by_name: Map<AtomId, SymbolId>` once per file.
2. **Cut the `38.14M` Heap Allocations (`84,500` allocs/file on `moment/src`) in Branch/Loop Snapshot Maps:**
   - Every `if`, loop, and call allocates fresh `Map<PlaceKey, TypeId>` (`clone_place_map`), `Vec<GuardFact>`, `Set<VarId>` (`escaped_vars`), and per-call `InstCtx` maps even when `place_refinements` / `escaped_captured_syms` are empty or unchanged. Fast-pathing empty maps/sets and reusing scratch buffers will slash allocator pressure and `1.65 GiB` RSS on `three.js/src`.
3. **Break Up the Two `50 KB` Monolith Functions (`AGENTS.md` §1.10) & Wire `pkg/check/cfg.blood`:**
   - `pkg/check/infer_expr.blood` (**`5,369` lines**) and `pkg/check/infer_stmt.blood` (**`5,248` lines**) have regrown into massive monoliths whose single-function compiled machine code (`50 KB` + `52 KB`, `4 KB` stack frames, `>5,000` combined stack spills) overflows 32 KB L1i (`13.2%` front-end stall!).
   - Extracting cold JSDoc verification/refinement helpers into `jsdoc_apply.blood` (marking cold slow paths `@cold` or non-inlined) and migrating statement control flow onto `pkg/check/cfg.blood` (`2,629` lines, still unwired from inference) will shrink hot-loop instruction footprints and retire thousands of lines of AST rollback code.

---

## 4. Round 5 Verification Checklist

1. **[P0 — Soundness]** Fix `is_sentinel_null_ret` + `@returns` caller isolation (`pkg/check/infer_stmt.blood:1184-1299`), remove `jsdoc_type_allows_undefined -> true` from `jsdoc_type_allows_null_value` (`pkg/types/jsdoc_contract.blood:74`), and enforce `.JSDocNonNullable` (`!T` at `pkg/check/jsdoc_apply.blood:271`). Verify `getLabel(true).toUpperCase()` (`@returns {string}`) and `findUser(true).name` (`@returns {User}` and `@returns {!User}`) report Tier-1 errors.
2. **[P0 — Soundness]** Gate `Math.abs` / `Math.max` / `Math.min` `intrinsic_num_bounds` (`pkg/check/infer_expr.blood:823-860`) on all arguments being proven non-`NaN` numeric (`clampNonNeg(undefined)` must report uncaught `TypeError` with `0` `unreachable_code` warnings, while `divide(100, arr.length + 1)` stays `0` warnings under `--strict-throws`).
3. **[P1 — Real-Corpus Zero Non-JSDoc FPs]**
   - Delegate bounded `@template {Bound} T` Skolem callability/iterability/constructibility to `Bound` (`pkg/types/solver.blood:1817, 1828`) and add value-binding `typeof` fallback for JSDoc `.TypeRef` (`prettier/src/language-js/parse/angular.js` -> `0` errors).
   - Fix `NullishPropertyRead` on `undefined | unknown` + deduplicate `CrashDedupKey` (`pkg/check/phase5.blood:583-612`) (`prettier/src/language-js/print/ternary-old.js` -> `0` errors; tighten `prettier` `max_non_jsdoc` from `4 -> 0` in `tools/corpora.sh`!).
   - Stop overriding caller return types when a callee body provably violates its own `@returns` contract (`eslint` `no-trailing-spaces.js` / `padded-blocks.js` cascading runtime errors -> `0`, tightening `eslint` `max_non_jsdoc` in `tools/corpora.sh`).
4. **[P1 — Polish & Performance]**
   - Strip `.HasProp` alongside `.Prop`/`.OptionalProp` in `pkg/check/narrow.blood:227-247`, generalize the `UnaryPlusBigInt` message for `isNaN(1n)`, and delete the 3 unused helpers reported by `tools/check_dead_code.py`.
   - Replace the 4 linear scans in `TypeArena` / `jsdoc_apply` with O(1) indexed lookups, split the `50 KB` `infer_expr` / `infer_stmt` monoliths, and ratchet `max_wall_ms` downward in `tools/corpora.sh`.
