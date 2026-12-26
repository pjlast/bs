# Comprehensive Audit Report — Round 4 (`b891293..b95d893`)

**Audited Commit:** `b95d893` (`HEAD`, `feat(check): enforce authoritative JSDoc type contracts`)
**Delta Since `AUDIT_FEEDBACK_3.md`:** `b891293..b95d893` (12 commits, 108 files changed, `+13,627 / -2,057` lines)
**Compiler & Gate Status:** `blood 0.0.23` | `blood check`: **pass** | `blood lint`: **0 warnings** | `blood test`: **454/454 pass** | `tools/check_dead_code.py`: `zero_ref_dead=6` (3 bench entrypoints + 3 test helpers)

---

## Executive Summary

The 12 commits since `AUDIT_FEEDBACK_3.md` delivered impressive engineering across five fronts:

1. **LSP Cyclic SCC Convergence, Single-Pass Edits & Lazy Workspace Indexing (`5968f72`):** Genuinely and decisively solved Round 3's LSP gaps. `bs lsp` `initialize` dropped from **`12,820 ms -> 46.0 ms` (278x faster)** on `eslint/lib` (390 files) and **`~120,000 ms -> 162.3 ms` (740x faster)** on `webpack/lib` (986 files); open documents are analyzed once per edit; and mutual-recursion `a.js <-> b.js -> c.js` edits now converge across `didChange` over live stdio JSON-RPC.
2. **ECMA-262 `StringToNumber` Folding & `isNaN` Narrowing (`3bf07b7`):** `"hello" / 2` now folds deterministically to `number: NaN`, `"6" / "2"` folds to `number: 3`, `"   " * 5` folds to `number: 0`, `"0x10" - 1` folds to `number: 15`, and `Number.isNaN` / `isNaN` narrow through `.IsNaN { coercing, positive }`.
3. **Rich Proven-Constraint Display, IEEE-754 Interval Scaling & `warning[unreachable_code]` (`f1d8705`, `4ddfb1a`):** Hovers and Twoslash pills now surface `number: 5`, `number: NaN`, and `number (x > 10)` across `*`, `/`, `-`, and unary `+/-`, and provably dead conditions emit `warning[unreachable_code]`.
4. **Freestanding WebAssembly Playground Bridge (`4fb14aa`, `ef3fd06`):** `pkg/wasm/bridge.blood` runs multi-file ESM/CJS/HTML/`.d.ts` workspaces in memory via a zero-sync `NullFs` layer.
5. **Jump Snapshot Interception (`d12d3dc`, `9b260e3`) & Authoritative JSDoc Type Contracts (`b95d893`):** Extracted `pkg/check/infer_jump.blood` (fixing all 6 literal Round 3 CFG reproducers) and built a full JSDoc contract engine (`pkg/types/jsdoc_contract.blood` + `pkg/check/jsdoc_apply.blood`).

### Headline Audit Discovery: Unverified 17-Corpus Regression (`12 -> 6,292` Errors & `135x` Wall-Time Collapse)

While unit tests grew to `454/454`, **the 17-repository real-world corpus gate (`docs/CORPUS_TRIAGE.md`) was not re-run after landing `4ddfb1a` and `b95d893`**. Running the release binary across all 17 real-world repositories uncovered an immediate, severe regression in both **precision** and **throughput**:

- **Real-world Tier-1 Hard Errors exploded from `12` total across 17 repositories (`14/17` repos at `0` errors) to `5,690` errors on the standard 16 non-examples corpora (`6,292` including full `lodash/` directory), leaving only `3/17` repositories at `0` errors** (`acorn`, `dayjs`, `moment`):
  - `webpack/lib` (986 files): **`0 -> 2,613` errors** (`jsdoc_err = 2,609`)
  - `eslint/lib` (390 files): **`0 -> 938` errors** (`jsdoc_err = 918`, plus **`20` cascading/throws errors**)
  - `three.js/src` (766 files): **`0 -> 654` errors** (`jsdoc_err = 546`, plus **`108` cascading non-JSDoc Tier-1 errors!**)
  - `undici/lib` (115 files): **`0 -> 636` errors** (`jsdoc_err = 636`) + **`12` false `unreachable_code` warnings**
  - `lodash/lodash.js` (1 file): **`1 -> 382` errors** (`961` across `lodash/` 61 files)
  - `prettier/src` (587 files): **`0 -> 306` errors** (`jsdoc_err = 303`)
  - `chartjs/src` (31 files): **`0 -> 49` errors** | `fastify/lib` (32 files): **`5 -> 38` errors** | `axios/lib` (74 files): **`0 -> 36` errors** | `express/lib` (11 files): **`0 -> 9` errors** | `koa/lib` (8 files): **`0 -> 8` errors** | `commander/lib` (6 files): **`0 -> 5` errors**
- **Workspace wall-clock runtime regressed by `15x` to `135x`:**
  - `three.js/src` (766 files): **`0.30 s -> 40.03 s` (`135x` slower; `bs bench --check` = `41.23 s`)**
  - `webpack/lib` (986 files): **`5.63 s -> 100.71 s` (`18x` slower)**
  - `prettier/src` (587 files): **`0.34 s -> 9.87 s` (`29x` slower)**
  - `moment/src` (451 files): **`0.42 s -> 8.26 s` (`20x` slower)**
  - `eslint/lib` (390 files): **`0.29 s -> 5.15 s` (`18x` slower)**
  - `undici/lib` (115 files): **`0.12 s -> 2.97 s` (`25x` slower)**

Even better news: **every piece of this explosion traces back to concrete, fixable bugs**—led by a single cross-module `CrashCheck` snowballing bug in `pkg/workspace/summary.blood` that explains **both** the `135x` slowdown and hundreds of phantom EOF errors (`express.js:117:1`, `abort-signal.js:110:1`, `cli.js:554:1`), plus seven surgical bugs in `jsdoc_contract.blood`, `jsdoc_apply.blood`, `summary.blood`, and `guard.blood` (including `Map`/`Set`/`Int32Array` failing assignability to *themselves*, `unknown` failing assignability to `... | unknown | dynamic`, and `ConnectTimeoutError extends Error` losing its `Error` superclass across module boundaries).

Beyond the corpus triage, adversarial probing uncovered **critical holes in the new features** (higher-order `@template` functions degrading inference to `unknown`, cross-module and multi-`<script>` HTML JSDoc contracts evaporating completely, `isNaN(1n)` unsoundly folding to `boolean: false` instead of `TypeError`, stale `.Prop` guards in `active_dnf_guard` surviving impure calls and `await` to emit false `unreachable_code` warnings, and 4 fourth-order `try..finally` / throw-helper control-flow holes) as well as **major unrealised potential** ready to unlock on top of the new interval and `NaN` machinery.

---

## 1. Real-World Corpus Regression & `135x` Slowdown Triage (`b95d893`)

### 1.0 Full 17-Repository Scorecard (`6dc267e` Baseline vs. `b95d893` Release Binary)

| Corpus | Files | Errors (`6dc267e`) | Errors (`b95d893`) | `jsdoc_*` Errors | `unreachable_code` Warns | Wall (`6dc267e`) | Wall (`b95d893`) | Slowdown |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `acorn/acorn/src` | 26 | **0** | **0** | 0 | 0 | 0.04 s | 0.22 s | 5.5x |
| `express/lib` | 11 | **0** | **9** | 9 | 0 | 0.02 s | 0.72 s | 36.0x |
| `koa/lib` | 8 | **0** | **8** | 8 | 0 | 0.01 s | 0.02 s | 2.0x |
| `commander/lib` | 6 | **0** | **5** | 5 | 0 | 0.03 s | 0.19 s | 6.3x |
| `chartjs/src` | 31 | **0** | **49** | 49 | 0 | 0.04 s | 0.45 s | 11.3x |
| `axios/lib` | 74 | **0** | **36** | 35 | 0 | 0.26 s | 3.34 s | 12.8x |
| `undici/lib` | 115 | **0** | **636** | 636 | **12** | 0.12 s | 2.97 s | 24.8x |
| `jquery/src` | 138 | **0** | **5** | 0 | 0 | 0.18 s | 3.47 s | 19.3x |
| `dayjs/src` | 184 | **0** | **0** | 0 | 0 | 0.05 s | 0.09 s | 1.8x |
| `fastify/lib` | 32 | **5** | **38** | 34 | **4** | 0.05 s | 5.37 s | **107.4x** |
| `marked` | 479 | — | **34** | 0 | 0 | — | 0.58 s | — |
| `lodash/lodash.js` | 1 | **1** | **382** | 378 | 0 | 0.60 s | 8.94 s | 14.9x |
| `eslint/lib` | 390 | **0** | **938** | 918 | **2** | 0.29 s | 5.15 s | 17.8x |
| `moment/src` | 451 | **0** | **0** | 0 | 0 | 0.42 s | 8.26 s | 19.7x |
| `prettier/src` | 587 | **0** | **306** | 303 | **4** | 0.34 s | 9.87 s | 29.0x |
| `three.js/src` | 766 | **0** | **654** | 546 | 0 | 0.30 s | **40.03 s** | **133.4x** |
| `webpack/lib` | 986 | **0** | **2,613** | 2,609 | **36** | 5.63 s | **100.71 s** | **17.9x** |

---

### 1.1 Root Cause #1 (P0 — Performance & Phantom EOF Errors): `ModuleSummary` Snowballs Already-Evaluated `CrashCheck.JsdocContract` Obligations Across the Entire Import DAG

- **Where:** `pkg/workspace/summary.blood:274-291, 389-421` (`graft_deferred_with_atoms`) + `pkg/check/phase5.blood:350-356`.
- **Observed Symptom in Real Corpora:**
  - `express/lib/express.js:117:1` (`express.js` only has 116 lines!), `undici/lib/api/abort-signal.js:110:1` (`abort-signal.js` only has 109 lines!), and `eslint/lib/cli.js:554:1` (EOF of `cli.js`) report dozens of JSDoc `@param` and `@returns` contract errors **at column 1 of EOF in files that did not even make the offending call or declare the offending function**.
  - Simultaneously, `three.js/src` ballooned from **`0.30 s -> 40.03 s`** (`three-full/src/math` alone—just 29 files!—takes `4.51 s`) and `webpack/lib` ballooned from **`5.63 s -> 100.71 s`**.
- **Exact Mechanism:**
  1. When Module `A` (`express/lib/response.js`, `undici/lib/api/api-connect.js`, `three.js/src/math/Vector3.js`) is analyzed, `A.solver.deferred` contains three distinct classes of `CrashCheckKind.JsdocContract` entries:
     - **(a) Uninstantiated caller template obligations** (`jk in {.Param, .ThisBinding, .TemplateBound}` with `call_span.is_empty()`), waiting to be cloned at downstream call sites;
     - **(b) Callee implementation obligations** (`jk in {.Return, .TypeDecl, .TypeReassign, .Property, .EnumMember, .Implements, .Throws}` with `call_span.is_empty()`, carrying Module `A`'s byte-offset `span`);
     - **(c) Intra-module instantiated call-site clones** (`jk in {.Param, .ThisBinding, .TemplateBound}` with `!call_span.is_empty()`, carrying Module `A`'s byte-offset `call_span` where `A` called its own or an imported helper, e.g. `response.js:966` calling `this.type(false)` at byte offset `25,120`).
  2. Module `A`'s Phase 5 **already evaluates** (b) and (c). Yet when `A` is compacted/grafted into importer `B` (`express.js`, `abort-signal.js`, `Object3D.js`), `graft_deferred_with_atoms` transitively walks `deferred_refs` and **copies (b) and (c) verbatim into `B.solver.deferred`—preserving Module `A`'s raw byte-offset `span` and `call_span`!**
  3. Because `CrashCheck` obligations are **exempt from `MAX_DEFERRED_CONSTRAINTS` (`32,768`)** (`AGENTS.md` §1.3: `crash_check_count` exclusion), grafting `A -> B -> C -> D ...` across a 15-layer DAG like `three.js/src` or `webpack/lib` **accumulates tens of thousands of duplicate upstream `CrashCheck` obligations without bound**, re-running `check_jsdoc_assignable` + `collect_leaves` in every downstream module AND re-emitting Module `A`'s diagnostics in Module `B`, `C`, `D` with `A`'s byte offsets clamped by `LineMap` to EOF (`117:1`, `110:1`, `554:1`)!
- **Fix:**
  - During `ModuleSummary` compaction (`compact_module_summary`) and `graft_deferred_with_atoms`: **never export or graft any `CrashCheck` that is either a callee implementation contract (`!is_caller_contract`) or an already-instantiated call-site clone (`!call_span.is_empty() && call_span != span`)**. Only uninstantiated caller-contract templates (`call_span.is_empty()`) belong in a module's exported summary.
  - Also audit non-JSDoc `CrashCheck` variants (`NotIterable`, `NullishPropertyRead`, etc.) under the same rule: any `CrashCheck` with `!call_span.is_empty()` inside Module `A` was already instantiated and checked at Module `A`'s call site and must never leak into Module `B` with `A`'s `call_span` byte offsets.

---

### 1.2 Root Cause #2 (P0 — Type Algebra Bug): `Map`, `Set`, and `TypedArray` Are Not Assignable to *Themselves* in JSDoc (`Inter([NominalClass, Array])` Self-Rejection)

- **Where:** `pkg/types/jsdoc_contract.blood:410-447`.
- **Observed Symptom in Real Corpora:**
  - `webpack/lib/optimize/CircularModulesPlugin.js:240:23`:
    `error[jsdoc_contract]: JSDoc @type {Int32Array & number[]} on componentOf contract violation: type Int32Array & number[] is not assignable to number[]`
  - `webpack/lib/optimize/ConcatenatedModule.js:4337:31`:
    `error[jsdoc_contract]: JSDoc @param modulesMap contract violation: type Map & dynamic[] is not assignable to dynamic[] | Map & dynamic[]`
  - Same failure across `eslint/lib`, `webpack/lib`, `undici/lib`, and `three.js/src` whenever a `Map`, `Set`, `Uint8Array`, `Float32Array`, or `Int32Array` crosses a union, instantiation, or module boundary (so `actual != expected` by `TypeId`).
- **Exact Mechanism:**
  - Both built-in allocation (`new Map()`, `new Set()`, `new Int32Array()`) and JSDoc lowering (`@type {Map}`, `@type {Int32Array}`) represent iterable built-in collections as an intersection of their nominal class object and their iterable facet: `Inter([Object(class_id: Map), Array(dynamic)])` (`Map & dynamic[]`) or `Inter([Object(class_id: Int32Array), Array(number)])` (`Int32Array & number[]`).
  - To prevent `new Set()` from satisfying `@param {string[]} xs`, Step 3 (`jsdoc_contract.blood:435-443`) skips the `.Array(_)` member of `actual` `.Inter` whenever `actual` has a nominal class member and `expected` is `.Array(_)`:
    ```blood
    if has_nominal_class_obj && exp_is_array_or_tuple && solver.arena.get_type(m) is .Array(_) {
        continue
    }
    ```
  - **The trap:** Step 2 (`jsdoc_contract.blood:410-417`) decomposes `expected` `.Inter([Object(class_id: Int32Array), Array(number)])` **first**, calling `check_jsdoc_assignable_inner(actual = Int32Array & number[], m = number[])`! At that recursive call, `e_td` is `.Array(number)`, so Step 3 skips `actual`'s `number[]` member and **rejects `Int32Array` against `@type {Int32Array}` and `Map` against `@type {Map}`**!
- **Fix:**
  - Before decomposing `expected` `.Inter(er)` into independent subgoals, check if `expected` `.Inter` contains a nominal class facet (`Object { class_id: .Some(req_cid), .. }`): when `actual` `.Inter` satisfies `req_cid` (via `is_subclass_of`), permit `actual`'s companion `.Array(_)` iterable facet to match `expected`'s `.Array(_)` iterable facet! Only suppress `actual`'s `.Array(_)` facet when `expected` is a **plain `Array`/`Tuple`** (not part of a nominal `Set`/`Map`/`TypedArray` intersection).

---

### 1.3 Root Cause #3 (P0 — Cross-Module Nominal Identity): `graft_class_with_atoms` Mints Fresh Duplicate `ClassId`s for Built-in `Error` & Diamond-Imported Classes

- **Where:** `pkg/workspace/summary.blood:52-88` (`graft_class_with_atoms`) + `pkg/check/builtins.blood`.
- **Observed Symptom in Real Corpora:**
  - `undici/lib/api/abort-signal.js` / `api-connect.js` (hundreds of errors across `undici/lib`):
    `error[jsdoc_contract]: JSDoc @param err contract violation: type ConnectTimeoutError is not assignable to undefined | Error`
  - Even though `class ConnectTimeoutError extends UndiciError` and `class UndiciError extends Error` in `undici/lib/core/errors.js`!
- **Exact Mechanism:**
  - Every file creates its own `ScriptEnv` with fresh built-in `ClassId`s (`Error = ClassId(0)`, `TypeError = ClassId(1)`, ..., `RegExp`, `Map`, `Set`, `Date`, `TypedArray`s).
  - When `errors.js` exports `ConnectTimeoutError`, `graft_class_with_atoms` walks `ConnectTimeoutError -> UndiciError -> Error` and **unconditionally calls `dst.arena.alloc_class(...)` for `Error`**, creating a brand-new `ClassId(N)` in the importer's `TypeArena`!
  - Meanwhile, `@param {Error} err` in the importer resolves `Error` to `dst`'s built-in `ClassId(0)`. Because `ClassId(N) != ClassId(0)`, `is_subclass_of(ConnectTimeoutError, ClassId(0))` returns **`false`**!
  - **Same bug hits user classes under diamond imports (`A -> B -> V` and `A -> V`):** `A` gets two distinct `ClassId`s for the exact same class `V` (e.g., `Vector3` in `three.js` or `Compilation` in `webpack`), breaking both JSDoc nominal class checks and cross-module `x instanceof V` narrowing!
- **Fix:**
  1. Tag built-in classes in `ClassDef` with a canonical `builtin_kind: Option<BuiltinClassKind>` (or match `decl_span.is_empty()` + built-in class name in `dst`) so `graft_class_with_atoms` maps `Error`, `TypeError`, `RangeError`, `SyntaxError`, `ReferenceError`, `URIError`, `EvalError`, `RegExp`, `Map`, `Set`, `WeakMap`, `WeakSet`, `Date`, `Promise`, `ArrayBuffer`, `DataView`, and `TypedArray`s directly to `dst`'s existing built-in `ClassId`!
  2. Stamp user-declared `ClassDef`s with a deterministic origin identity `(module_id_hash: u64, decl_span: Span)` and deduplicate in `dst.arena` on `(module_id_hash, decl_span)` so diamond imports of `Vector3` always share one `ClassId`!

---

### 1.4 Root Cause #4 (P0 — Success Typing vs. Explicit `unknown`): Missing `.Var` Case in `jsdoc_type_accepts_unknown` & Rejecting Unannotated Open-JS `unknown` at JSDoc Boundaries

- **Where:** `pkg/types/jsdoc_contract.blood:62-84` (`jsdoc_type_accepts_unknown`) and `pkg/types/jsdoc_contract.blood:307-350`.
- **Observed Symptoms in Real Corpora:**
  1. **Bug A — Literal contradiction in `prettier/src/document/builders/align.js:33:14` (emitted 6 duplicate times at the exact same span!):**
     `error[jsdoc_contract]: JSDoc @param doc contract violation: type unknown is not assignable to undefined | { contents: dynamic, type: dynamic } | { contents: dynamic, n: dynamic } & dynamic | unknown | dynamic`
     Look closely: `expected` **literally contains `| unknown | dynamic`**, yet `jsdoc_type_accepts_unknown(solver.arena, expected, 0)` returned **`false`** because `expected` is wrapped in a `.Var(ev)` and `jsdoc_type_accepts_unknown` (`lines 62-84`) **forgot the `.Var(v)` match arm** (unlike `jsdoc_type_allows_undefined` right above it at `lines 38-57`)!
     *(Bonus bug: `align.js:33:14` printed 6 identical diagnostics because `CrashDedupKey` did not deduplicate identical `(span, message)` across union/instantiation clones.)*
  2. **Bug B — Epistemic conflation between explicit JSDoc `{unknown}` and unannotated open-JS `TYPE_UNKNOWN` (`three.js/src/math` 49 errors, `commander`, `eslint`, `webpack`, `axios`):**
     - `three-full/src/math/Color.js:465`: `JSDoc @property r contract violation: type unknown is not assignable to number`
     - `commander/lib/command.js:103`: `this._helpCommand = sourceCommand._helpCommand` -> `type unknown is not assignable to Command`
     - `eslint/lib/config/config-loader.js:128`: `type unknown is not assignable to {}`
     - Why? In `bs`, `solver.blood` flows **`TYPE_UNKNOWN`** when reading a missing property off an open object (`{ open: true }`, landed in `6bb3aaf` so open objects don't poison fields with `undefined`), or from unannotated parameters/callbacks. That `TYPE_UNKNOWN` means **"unannotated open JS value (not yet constrained)"**, **NOT** **"user explicitly wrote `@param {unknown} x`"**!
     - Yet `jsdoc_contract.blood:339` treats **every** `cl.saw_unknown` and `actual == TYPE_UNKNOWN` as an explicit TypeScript `unknown` top-type violation, firing thousands of Tier-1 errors whenever unannotated dynamic JS passes a property or parameter into a JSDoc-annotated helper!
- **Fix:**
  1. Add the missing `.Var(v)` traversal to `jsdoc_type_accepts_unknown` (mirroring `jsdoc_type_allows_undefined`).
  2. Distinguish **explicit JSDoc `{unknown}` contract provenance** (e.g., `OriginTag.ExplicitUnknown` or a distinct `TYPE_JSDOC_UNKNOWN` / `VarState.jsdoc_param_hint == TYPE_JSDOC_UNKNOWN`) from **open polymorphic / open-object `TYPE_UNKNOWN`**. Requiring narrowing on an explicit `@param {unknown} raw` parameter is great; rejecting unannotated JS `sourceCommand._helpCommand` when `sourceCommand` had no JSDoc annotation violates `AGENTS.md` §1.5 Success Typing!

---

### 1.5 Root Cause #5 (P1 — JSDoc Object Subtyping): Optional Properties Reject Explicit `undefined` (`exactOptionalPropertyTypes` Trap)

- **Where:** `pkg/types/jsdoc_contract.blood:554-563`.
- **Observed Symptom in Real Corpora:**
  - `eslint/lib/cli.js:384:31`:
    `error[jsdoc_contract]: JSDoc @param options contract violation: type { prefix: string("suppressions_") | undefined } is not assignable to undefined | { prefix?: string }`
  - `axios/lib/adapters/http.js:988:27`:
    `error[jsdoc_contract]: JSDoc @param options contract violation: in property Blob: type undefined is not assignable to null | ((...dynamic[]) => dynamic)`
- **Exact Mechanism:**
  - In JSDoc, `@param {Object} [options]` + `@param {string} [options.prefix]` creates `ObjField { name: prefix, ty: TYPE_STRING, optional: true }`.
  - In `jsdoc_contract.blood:559`, when `actual` provides `prefix` (`lookup_actual_obj_field` returns `.Some((af_ty, af_opt))`), `check_jsdoc_assignable_inner(af_ty, rf.ty)` checks `string | undefined` against `rf.ty` (`string`) **ignoring `rf.optional == true`**!
  - In JavaScript (and TypeScript's default non-`exactOptionalPropertyTypes` semantics), `{ prefix: maybeStr }` where `maybeStr: string | undefined` is universally valid for `[options.prefix]`.
- **Fix:** When `rf.optional` is `true` and `af_ty` contains `TYPE_UNDEFINED`, allow `TYPE_UNDEFINED` against an optional target property (effectively testing `af_ty` against `rf.ty | undefined`).

---

### 1.6 Root Cause #6 (P1 — JSDoc Class Semantics): `@readonly` Rejects Internal State Updates Inside Methods of the Owning Class

- **Where:** `pkg/check/infer_expr.blood` (`check_jsdoc_readonly_prop_write` / member assignment check) + `pkg/check/jsdoc_apply.blood`.
- **Observed Symptom in Real Corpora:**
  - `three-full/src/audio/Audio.js:278-298` (and across Three.js classes):
    ```js
    // Inside Audio.prototype.setMediaElementSource(mediaElement):
    this.hasPlaybackControl = false; // error: cannot assign to JSDoc `@readonly` property `hasPlaybackControl`
    this.sourceType = ' mediaNode';  // error: cannot assign to JSDoc `@readonly` property `sourceType`
    this.source = source;            // error: cannot assign to JSDoc `@readonly` property `source`
    ```
- **Exact Mechanism:**
  - Unlike TypeScript's `readonly` keyword (which restricts writes strictly to `constructor`), **JSDoc `@readonly` in standard JavaScript codebases (Three.js, Closure, ESDoc, JSDoc 3) documents public API mutability**—external consumers must not write `audio.source = ...`, while methods on `class Audio` itself (`setBuffer`, `setMediaElementSource`, `connect`, `disconnect`) update `this.source` and `this.hasPlaybackControl`.
  - `b95d893` only exempted writes when `ctx.in_class_constructor` is `true`, rejecting `this.prop = ...` inside methods of the declaring class (`ctx.enclosing_class_id == .Some(owner_cid)`).
- **Fix:** Exempt `this.prop = ...` writes to `@readonly` class properties inside methods of the declaring class (or subclass if not `@private`), while continuing to report Tier-1 errors on external writes (`audio.hasPlaybackControl = false`) and on `@readonly` lexical constants/module exports!

---

### 1.7 Root Cause #7 (P1 — Delayed Initialization & ES5 Callable Mixins): Constructor `this.x = undefined` Shape Pre-Allocation, `Object.create(proto)`, & `Object.assign(fn, proto)`

- **Observed Symptoms in Real Corpora:**
  1. **V8 hidden-class shape pre-allocation in constructors (`commander/lib/command.js:82`, `chartjs/src/core/core.controller.js:169,1155`, `chartjs/src/core/core.scale.js:183-189`):**
     ```js
     /** @type {Command} */
     this._helpCommand = undefined; // lazy initialised, inherited
     ```
     Real JS performance-conscious libraries initialize `this.prop = undefined` or `this.prop = null` in `constructor` to stabilize V8 hidden classes, then populate or tear down the property in lifecycle methods, while annotating `@type {Command}` or `@type {number}` without `| undefined`.
  2. **`Object.create(proto)` + multi-statement property population (`koa/lib/application.js:243`):**
     ```js
     /** @type {Context} */
     const context = Object.create(this.context);
     context.app = this;
     context.req = req;
     context.originalUrl = req.url;
     ```
     `Object.create(this.context)` currently returns a bare `{}` without inheriting `this.context`'s prototype properties AND `@type` checks `context` at line 243 **before** lines 244–250 populate `UniqueLocal` `AllocId` fields (`context.originalUrl = ...`)!
  3. **Callable function objects mutated with `mixin` / `Object.assign` (`express/lib/application.js:152,515`, `axios/lib/adapters/adapters.js:114`):**
     In Express, `var app = function(req, res, next) { app.handle(req, res, next); }; mixin(app, EventEmitter.prototype, false); mixin(app, proto, false);`. Inside `proto.lazyrouter = function()`, `this` was inferred from the object literal `proto` (`{}`), losing that `this` is the callable `app` function (`(...args) => ...`), so `middleware.init(this)` fails `@param {Function} app` with `type {} is not assignable to (...dynamic[]) => dynamic`!
  4. **Getters / functions with defensive early `if (!this.req) return` (`koa/lib/request.js:736`, `koa/lib/response.js:323,484,693`, `express/lib/application.js:145`):**
     - `express/lib/application.js:144`: `app.lazyrouter` has **no `@returns` tag at all** (its JSDoc block at lines 137–143 only has `@private`!), yet it reported `JSDoc @returns {(...dynamic[]) => dynamic} contract violation` because an earlier or neighboring JSDoc block / assignment attached! **(Check `build_jsdoc_index` attachment on `app.lazyrouter = function()`!)**

---

### 1.8 Root Cause #8 (P1 — Caller Isolation Cascade): Lossy JSDoc `@returns` Lowering Triggers `108` New Non-JSDoc Crash Errors in `three.js/src`

- **Where:** `pkg/check/jsdoc_apply.blood:180-240` + `pkg/check/infer_expr.blood` (`@returns` caller isolation).
- **Why `three.js/src` has `654` total errors when only `546` are `jsdoc_*` (`108` non-JSDoc errors!):**
  - Under `AGENTS.md` §1.5, `@returns {T}` **isolates callers to `T`** instead of the function body's inferred return type.
  - That design only preserves precision when `lower_jsdoc_type(T)` is **at least as accurate as inference**! Currently, several common JSDoc return annotations lower **lossily**:
    1. `@returns {Object}` lowers to a **closed empty `{}` (`open: false`)** or bare `{}` without inferred fields—so `const info = getInfo(); info.foo.bar` (which previously succeeded via `getInfo()`'s inferred return shape!) now sees `info.foo` as `undefined` and emits a false Tier-1 `cannot read property 'bar' of undefined`!
    2. `@returns {this}` outside or across class hierarchies / fluent builders.
    3. `@returns {Array}` / `@returns {Set<Foo>}` / `@returns {Map<string, Bar>}` dropping element types or inferred tuple structure.
- **Fix:**
  - Lower bare `{Object}` / `{object}` in JSDoc as **`{ open: true }`** (`alloc_object([], true, .None)`), NEVER closed `{}`! (In JSDoc, `@returns {Object}` means *"some object with unspecified properties"*, never *"an empty object with zero properties"*!)
  - When `@returns {Object}` (untyped open object) or `@returns {Array}` (untyped array) is written without structural fields, **intersect or refine with the inferred return shape** (when the body satisfies `Object`/`Array`) rather than erasing all inferred properties for callers!

---

## 2. Soundness Holes, Bypasses & Interaction Bugs in New Features

Even on clean greenfield code, targeted V8-verified adversarial testing uncovered six distinct classes of bugs across the new Round 4 features:

### 2.1 Higher-Order `@template` Functions Actively Degrade Inference to `unknown` (`b95d893`)

- **Where:** `pkg/check/jsdoc_apply.blood:945-1012` (`bind_jsdoc_template_param`).
- **Live V8-Verified Reproducer (`0` errors in `bs`, guaranteed `TypeError` in V8!):**
  ```js
  /**
   * @template T
   * @param {() => T} producer
   * @returns {T}
   */
  function runProducer(producer) {
    return producer();
  }
  const n = runProducer(() => 42);
  //    ^? unknown   (WITHOUT JSDoc, `bs` inferred `number: 42` and caught the crash below!)
  n.notAMethodOnNumber(); // V8: TypeError! `bs`: 0 errors!

  /**
   * @template T, U
   * @param {T[]} xs
   * @param {(item: T) => U} fn
   * @returns {U[]}
   */
  function mapArr(xs, fn) {
    return xs.map(fn);
  }
  const out = mapArr([1, 2], x => x.toFixed());
  //    ^? unknown[]
  out[0].notAStringMethod(); // V8: TypeError! `bs`: 0 errors!
  ```
- **Root Cause:** `bind_jsdoc_template_param` only recurses into `.Var`, `.Array`, `.Tuple`, `.Object`, `.Promise`, and nullish `.Union`—falling into `_ => {}` on **`.Func`**, **`.Inter`**, **`Set<T>`**, and **`Map<K, V>`**! Because `@returns {T}` isolates callers to `T`'s template `Var`, `T` and `U` receive **zero lower bounds** at the call site and remain permanently `unknown`, making annotated code **strictly worse** than unannotated code!
- **Fix:** Teach `bind_jsdoc_template_param` to traverse `.Func` (`params`, `rest`, `ret`, `this_ty`—feeding inferred concrete argument `T` into callback parameter hints before inferring inline arrow callbacks so `x => x.toFixed()` knows `x: number`!), `.Inter`, and generic nominal collections (`Set<T>`, `Map<K, V>`).

---

### 2.2 Cross-Module & Multi-`<script>` HTML JSDoc Contract Evaporation (`b95d893`)

1. **All 5 Cross-Module JSDoc Features Evaporate Across ESM/CJS Imports (`0` errors on all 5!):**
   - Verified live across `lib.js -> use.js`:
     - `new AbstractService()` in `use.js` (`0` errors — `ctx.jsdoc_abstract_classes` is file-local, never stored on `ClassDef` or `ModuleSummary`).
     - `svc.secretKey` (`@private`) and `svc.internalToken` (`@protected`) in `use.js` (`0` errors — `ctx.jsdoc_class_member_access` is never exported in `ClassDef` / `ModuleSummary`).
     - `svc.version = 2` (`@readonly`) in `use.js` (`0` errors — `ctx.jsdoc_readonly_class_props` / `ObjField.access` is not enforced across grafted class instances).
     - `/** @param {import("./lib.js").User} u */` in `use.js` (`0` errors on `{ id: "wrong_type" }` — `pkg/check/jsdoc_apply.blood:230` literally lowers `.ImportType` to **`types.TYPE_DYNAMIC`**, directly violating `AGENTS.md` §1.4 *"Never Surrender to `Any`"* on the single most common cross-file JSDoc syntax in modern JavaScript!).
2. **All 5 JSDoc Features Also Evaporate Across Sequential Classic `<script>` Blocks in `.html` Files (`0` errors on all 5!):**
   - Verified live on a single `.html` file with two sequential `<script>` blocks (`AGENTS.md` §1.8 requires sequential classic `<script>` blocks to share document global scope):
     - `<script>` 1 declares `/** @typedef {{ x: number }} Point */`, `/** @abstract */ class Base` with `@private this.secret` and `@readonly this.version`, and `/** @readonly */ var GLOBAL_PORT = 8080`.
     - `<script>` 2 writes `/** @type {Point} */ const bad = { x: "str" }; new Base(); sub.secret; sub.version = 2; GLOBAL_PORT = 9090;` -> **`0` errors, `0` warnings!**
   - **Root Cause:** `ScriptEnv` (`pkg/check/infer.blood:29-36`) only persists `atoms`, `solver`, `globals`, `builtin_methods`, and `err_classes`—discarding `jsdoc_typedefs`, `jsdoc_abstract_classes`, `jsdoc_class_member_access`, `jsdoc_readonly_class_props`, and `jsdoc_readonly_syms` at the end of each `<script>` block!
   - **Fix:** Store `is_abstract: bool` and field visibility/readonly metadata directly on `types.ClassDef` / `types.ObjField` in `TypeArena` (fixing **both** `ScriptEnv` HTML `<script>` sharing and `ModuleSummary` cross-module grafting in one clean representation!), persist `jsdoc_typedefs` and global `@readonly` flags on `ScriptEnv`, and export file-level `@typedef`s in `ModuleSummary.type_exports` so `import("./lib.js").User` resolves to the real grafted `TypeId`!

---

### 2.3 Intra-File JSDoc Bypasses & Silently Dropped Generics (`b95d893`)

All five verified live with `0` errors at `b95d893`:

1. **Computed string-literal bracket access bypasses `@readonly`, `@private`, and `@protected`:**
   - `cfg["port"] = 9090` on `@readonly port` -> **`0` errors** (dot write `cfg.port = 9090` errors).
   - `box["token"]` on `@private token` -> **`0` errors** (dot read `box.token` errors).
2. **Constructor aliasing bypasses `@abstract`:**
   - `const Ctor = AbstractBase; new Ctor();` -> **`0` errors** (`pkg/check/infer_expr.blood:2423` only checks `@abstract` on direct syntactic `Ident` `new AbstractBase()`, not via `ClassDef.is_abstract` on the constructor's type).
3. **In-place array mutations bypass `@type {T[]}`:**
   - `/** @type {number[]} */ const xs = [1, 2]; xs.push("not_a_number"); xs[0] = "not_a_number";` -> **`0` errors** (even though `Record<string, number>` *does* enforce `dict.bad = "not_a_number"`!). Constrain the `AllocId` / array element type upper bound against `T` or attach an element contract check on `ArrayPush` / index assignment.
4. **Built-in generic collections and `@template` `@typedef`s silently drop `<...>` type arguments (`pkg/check/jsdoc_apply.blood:187-198`):**
   - `/** @type {Set<number>} */ const s = new Set(["not_a_number"]);` -> **`0` errors**.
   - `/** @type {Map<string, number>} */ const m = new Map([["k", "not_a_number"]]);` -> **`0` errors**.
   - `/** @template T @typedef {{ value: T }} Box */ /** @type {Box<number>} */ const b = { value: "wrong" };` -> **`0` errors** (`jsdoc_typedefs` stores a monomorphic `TypeId` rather than a parameterized template).
5. **Multi-signature JSDoc `@overload` blocks are ignored.**

---

### 2.4 Two Classes of False `warning[unreachable_code]` (`4ddfb1a` + `b95d893`)

1. **Class A (Critical — Real Corpus Hits in `undici/lib`): Stale `.Prop` Guards in `ctx.throws.active_dnf_guard` Survive Impure Calls, `await`, and `yield`!**
   - **Real-world hits:** `undici/lib/dispatcher/client-h1.js:1156, 1164, 1173` and `undici/lib/handler/deduplication-handler.js:238, 278, 481`:
     ```js
     // Earlier in scope: we know `!socket.destroyed` (or `!waitingController.aborted`)
     socket[kParser].readMore(); // <-- IMPURE CALL that can synchronously destroy `socket`!
     if (socket.destroyed) {     // <-- FALSE `warning[unreachable_code]: condition is always false`!
       return;
     }
     ```
     And similarly across `await`:
     ```js
     if (controller.aborted) return;
     await doAsyncWork();        // <-- `controller.aborted` can flip to `true` while suspended!
     if (controller.aborted) {   // <-- FALSE `warning[unreachable_code]: condition is always false`!
     ```
   - **Root Cause:** Impure calls (`!effects.preserves_narrowing()`), `await`, and `yield` invalidate `ctx.place_refinements`, **but they NEVER strip `.Prop` / `.OptionalProp` guards (or outer-captured mutable `let` guards) from `ctx.throws.active_dnf_guard`**! Because `ctx.branch_checks` (`pkg/check/phase5.blood:901-965`) and `ConditionalThrow` / `CrashCheck` reachability evaluate against `active_dnf_guard`, stale pre-call/pre-`await` property guards both **emit false `unreachable_code` warnings** AND **can unsoundly mark post-call/post-`await` throws or crashes as unreachable (`AlwaysFalse`)**!
   - **Fix:** Whenever `ctx.place_refinements` invalidates mutable properties (on direct property writes, `!effects.preserves_narrowing()` calls, `await`, and `yield`), strip `.Prop` / `.OptionalProp` clauses (and any `escaped_captured_syms` scrutinees on `await`/impure calls) from `ctx.throws.active_dnf_guard`!

2. **Class B: Two-Step Defensive Runtime `typeof` Checks on `@param`-Annotated Parameters (`pkg/types/guard.blood:1352`):**
   - **Reproducer:**
     ```js
     /** @param {number} x */
     export function validateNum(x) {
       if (x != null) {
         if (typeof x !== "number") throw new TypeError("expected number"); // <-- FALSE `warning[unreachable_code]`!
         return x + 1;
       }
       return 0;
     }
     ```
   - **Root Cause:** `AGENTS.md` §1.5 guarantees that *"defensive runtime `typeof` checks on `@param`-typed parameters never trigger false `unreachable_code` warnings."* `check_guard_contradiction` (`pkg/types/guard.blood:1352`) checks `if param_vars.contains(sv)` on the immediate scrutinee `VarId`. After `if (x != null)`, `x`'s symbol type is a **new `GuardFilter` output `VarId`**, which is **not** in `param_vars`, yet its `typeof === "number"` proof still came solely from `effective_var_jsdoc_hint`!
   - **Fix:** Propagate `is_jsdoc_param_derived` across `GuardFilter` outputs (or walk `GuardFilter` / `projected_from` / `effective_var_jsdoc_hint` in `check_guard_contradiction` so any fact that holds *only* because of `jsdoc_param_hint` never triggers `warning[unreachable_code]`).

---

### 2.5 ECMA-262 `isNaN(1n)`, `isNaN(Symbol())`, and `[Symbol()] / 2` Soundness Bugs (`3bf07b7`)

All three verified against V8 (`node -e`):

1. **`isNaN(1n)` unsoundly folds to `boolean: false` with `0` errors (`pkg/types/guard.blood:281`):**
   - Look at `pkg/types/guard.blood:281` inside `.IsNaN { coercing: true, positive }`:
     ```blood
     .Prim(.Boolean) | .Prim(.BigInt) => bool_outcome(false, positive)
     ```
   - **ECMA-262 §19.2.3 (`isNaN ( number )`) vs. §21.1.2.4 (`Number.isNaN ( number )`):** `Number.isNaN(1n)` does **not** coerce and returns `false`, **whereas global `isNaN(1n)` calls `ToNumber(1n)` which unconditionally throws `TypeError: Cannot convert a BigInt value to a number`!**
   - Because `guard.blood:281` grouped `.Prim(.BigInt)` with `.Prim(.Boolean)` under `coercing: true`, `const b = isNaN(1n)` folds to `boolean: false` with `0` errors (and `if (!isNaN(1n))` thinks the branch is `AlwaysTrue` instead of crashing before entry!).
2. **`isNaN(Symbol("x"))` misses guaranteed `TypeError` (`0` errors):**
   - Global `isNaN(arg)` calls `ToNumber(arg)`, crashing on `Symbol` just like `+arg`, yet `infer_call_expr` never emits `UnaryPlusBigInt` + `SymbolCoercion` crash checks on global `isNaN(arg)`.
3. **`[Symbol("x")] / 2` misses guaranteed `TypeError` (`0` errors):**
   - In V8, `ToPrimitive([Symbol("x")], number)` calls `[Symbol("x")].toString()` -> `[Symbol("x")].join(",")` -> `ToString(Symbol("x"))`, throwing `TypeError: Cannot convert a Symbol value to a string`. `js_num.blood` avoids folding non-numeric tuple elements, and `emit_symbol_coercion_check` only checks top-level `Prim(.Symbol)` leaves, missing `.Tuple` elements that are provably `Prim(.Symbol)`.

---

### 2.6 Fourth-Order Control-Flow Holes (`d12d3dc` — `infer_jump.blood` vs. Unwired `cfg.blood`)

`pkg/check/infer_jump.blood` (1,796 lines) cleanly fixed all 6 literal Round 3 reproducers, **but `pkg/check/cfg.blood` (2,629 lines) is still only wired to `bs inspect --cfg`**. As a result, four fourth-order AST-walk holes remain (all 4 verified in V8 to crash with `TypeError`, all 4 currently `0` errors in `bs`):

1. **`finally` overriding `return` value (`try { return () => 1; } finally { return null; } retOverride()();` -> `0` errors):**
   `return` is not pushed onto `ctx.jump_targets`, so `try`'s `return () => 1` eagerly constrains `() => 1` into `ctx.ret_var` before `finally` unconditionally overrides the function's return to `null` (`retOverride()` infers `(() => 1) | null` instead of `null`).
2. **`finally` mutating a `UniqueLocal` object returned by `try` (`const o = { fn: () => 1 }; try { return o; } finally { o.fn = null; } makeObj().fn();` -> `0` errors):**
   `return o` snapshots `o` as `{ fn: () => 1 }` into `ret_var` *before* `finally` mutates `o.fn = null`!
3. **Destructuring assignment inside `finally` (`let fn = () => 1; block: { try { break block; } finally { [fn] = [null]; } } fn();` -> `0` errors):**
   `stmt_definitely_assigns_sym` (`pkg/check/infer_jump.blood:410-467`) only matches `ExprKind.Ident` on assignment LHS, missing array/object destructuring assignments (`[fn] = [null]`, `({ fn } = { fn: null })`)!
4. **Calls to unconditionally-throwing (`ret == never`) helpers inside `try` (`let fn = null; try { die(); fn = () => 1; } catch {} fn();` -> `0` errors):**
   `stmt_always_exits_block` (`pkg/check/infer_jump.blood:60`) is a purely syntactic `AstArena` walk, so it cannot see that `die()` has return type `never` and never reaches `fn = () => 1`!

---

## 3. What Can Be Done Better (Architecture, Polish & Tooling)

### 3.1 Unify the Three Competing Type Surface Syntaxes & Fix `Record<K, V>` Printing `{}`

1. **`Record<string, number>` and `Object.<string, number>` print as `{}` everywhere (`pkg/types/pretty.blood`):**
   - Hovering, running `bs explain`, or reading a JSDoc error message on `/** @type {Record<string, number>} */ const dict = { ok: 1, bad: "oops" }` prints:
     `JSDoc @type {{}} on dict contract violation: in property bad: type string: "oops" is not assignable to number`
   - Why? `pkg/types/pretty.blood` formats `.Object { fields: empty, .. }` as `"{}"` without checking `arena.lookup_dict_val_type(ty)`! Checking `lookup_dict_val_type(ty)` in `pretty.blood` and printing `Record<string, V>` makes hovers, `explain`, and diagnostics immediately intelligible.
2. **Three different literal type syntaxes now coexist across user-facing outputs:**
   - Top-level hover / Twoslash (`format_rich_type`): `number: 5`, `string: "hi"`, `boolean: true`
   - Nested inside unions/objects (`format_rich_type` / `pretty_refine.blood`): `number(5) | number(6)`, `{ x: number(5) }`
   - Non-JSDoc diagnostics & expected JSDoc types (`format_type`): `5`, `"hi"`, `true` (`cannot call value of type 42`)
   - **Recommendation:** Pick **one** canonical literal notation for nested + diagnostic contexts (standard TS/JS literal syntax `5 | 6`, `{ x: 5 }`, `NaN` is shorter, familiar to every JS developer, and avoids `string("suppressions_") | undefined` noise in diagnostics!), reserving the `: 5` refinement suffix (or `number (= 5)`) strictly for top-level hover headers if desired.

### 3.2 Eliminate Quadruple Re-Parsing / Re-Analysis in `pkg/wasm/bridge.blood` (`4fb14aa`)

- In `pkg/wasm/bridge.blood:475-527, 802-808`:
  - A single `bs_wasm_analyze` call on a JSDoc-commented file with `include_cfg: true` and `explain_line > 0` currently parses/analyzes the active file **four separate times**:
    1. `eng.check_cold_sequential(["/"])`
    2. `resolve_wasm_hover_docs(...)` (re-parses AST, re-binds `SemanticTable`, and rebuilds `JsdocIndex` just to populate hover markdown!)
    3. `eng.inspect_control_flow(active_norm)` (re-parses AST and re-binds `SemanticTable`)
    4. `eng.explain_at_sequential(...)` (re-parses and re-runs full solver inference!)
  - Additionally, `scalar_col_to_byte_offset` (`bridge.blood:271-294`) counts UTF-8 Unicode scalars rather than UTF-16 code units / expanded tab stops when aligning `// ^?` carets beneath lines containing non-BMP characters or `\t`.
- **Fix:** Emit hover doc strings alongside `hover_entries` when `opts.include_ide_info` is `true` (eliminating `resolve_wasm_hover_docs` completely), and align `// ^?` carets by UTF-16 column (matching CodeMirror 6's `Pos.col`!).

### 3.3 Stop Growing `infer_jump.blood`; Drive Intra-Procedural Flow from `pkg/check/cfg.blood`

- `pkg/check/` now has `infer_stmt.blood` (~1,950 lines) + `infer_jump.blood` (1,796 lines) = **3,746 lines of AST snapshot/rollback machinery** duplicating control-flow edges that `pkg/check/cfg.blood` (2,629 lines) already computes explicitly (`Terminator.Return`, `finally` interception blocks, SSA phi joins). Routing function bodies through `cfg.blood` will delete ~1,800 lines of rollback code and automatically close the `try { return ... } finally { ... }` holes in §2.6.

### 3.4 Enforce the 17-Repository Corpus Precision & Speed Ratchet Before Every Commit

- Add a fast `--quick-corpora` mode to `./tools/corpora.sh` (e.g., `acorn`, `express`, `koa`, `commander`, `chartjs`, `axios`, `undici`, `eslint`, `three.js/src`—which at baseline takes **under `1.2 seconds` total!**) with hard CI floors on **both** Tier-1 error count and wall-clock time so a `0 -> 6,292` error spike or `0.30s -> 40s` regression can never slip past `blood test`.

---

## 4. Unrealised Potential (High-Leverage Capabilities Ready to Unlock)

The new `ProvenFacts` interval engine (`4ddfb1a`), ECMA-262 `NaN` folding (`3bf07b7`), and JSDoc contract representation (`b95d893`) have laid foundation stones that are **one short step away** from extraordinary capabilities:

### 4.1 Seed Intrinsic Non-Negative & `Math.*` Interval Producers into `ProvenFacts`

Right now, `ProvenFacts` (`pkg/types/guard.blood`) only learns numeric intervals from **explicit `if (x > 0)` branch guards** and scales them across `+`, `-`, `*`, `/`. It does **not** seed intrinsic bounds from built-in properties and `Math` functions! Verified live at `b95d893`:

```js
function divide(a, b) {
  if (b === 0) throw new RangeError("div by zero");
  return a / b;
}
export function avgPlusOne(arr) {
  return divide(100, arr.length + 1); // <-- FALSE `warning[may_throw]` under `--strict-throws`!
}
export function clamped(x) {
  return divide(100, Math.max(1, x)); // <-- FALSE `warning[may_throw]` under `--strict-throws`!
}
```

Because the interval arithmetic engine **already exists**, seeding intrinsic `GuardNode.NumCmp` / lower-bound facts on:
- `Array.length`, `String.length`, `TypedArray.length` / `byteLength`, `Map.size`, `Set.size` -> **`>= 0` and `not_nan`** (so `arr.length + 1` automatically proves **`>= 1 > 0`**, discharging `b === 0` with **zero** user `if` guards!)
- `Math.abs(x)` -> **`>= 0`** (and `> 0` when `x !== 0 && !isNaN(x)`)
- `Math.max(c, x)` -> **`>= c`** (when operands are `not_nan`) and `Math.min(c, x)` -> **`<= c`**
- `String.prototype.indexOf` / `Array.prototype.indexOf` / `findIndex` -> **`>= -1`**
- Bitwise `x >>> 0` -> **`[0, 4294967295]` (`not_nan`)** and `(x & mask)` for non-negative `mask` -> **`[0, mask]`**

will immediately make `bs`'s exception & array-bounds reasoning feel magical on idiomatic numeric and buffer-parsing JS!

### 4.2 Emit Actionable Tier-2 `warning[guaranteed_nan]` When Arithmetic Folds to `NaN`

`"hello" / 2` now infers `number: NaN` on hover (`3bf07b7`), **but `bs check` still exits with `0` errors and `0` warnings** unless the user subsequently writes a dead comparison like `if (x === x)`. Almost nobody intentionally writes `"hello" / 2`, `undefined + 1`, `Math.sqrt(-1)`, or `{ a: 1 } * 3` expecting `NaN`—in JavaScript, accidental `NaN` silently corrupts downstream coordinates, prices, and DOM styles without throwing!
- **Unlock:** Whenever a numeric operator or `Math.*` call on **non-`NaN` inputs** (excluding explicit `NaN` / `Number.NaN` / `0 / 0` idioms if desired) folds deterministically to `LiteralNum(NaN)`, emit a Tier-2 **`warning[guaranteed_nan]: arithmetic expression is guaranteed to evaluate to NaN`** with operand provenance labels!

### 4.3 Split `--stats` `unknown` Coverage into `open_param` vs. `unexplained_unknown = 0`

In `bs check --stats`, `coverage: exprs=... (unknown=63.3%)` currently lumps together two completely different things:
1. **Legitimate open polymorphism (`open_param_derived`)**: expressions inside uncalled exported functions whose type depends on an unannotated parameter (`function add1(x) { return x.count; }`).
2. **Inference bugs (`unexplained_unknown`)**: closed concrete expressions with **zero** open parameter dependencies that collapsed to `unknown` anyway—like `const n = runProducer(() => 42)` (§2.1)!

Splitting `ep.expr_unknown` into `expr_open_poly` vs. `expr_unexplained_unknown` and asserting **`expr_unexplained_unknown == 0`** in `corpus_gate_tests.blood` creates an automatic epistemic ratchet that catches every future `@template` / stdlib / operator `unknown`-collapse bug immediately!

### 4.4 First-Class Cross-Module `@typedef` & `{import("./mod.js").Type}` Grafting

Adding `pub type_exports: Vec<(str, TypeScheme)>` to `ModuleSummary` (`pkg/workspace/summary.blood`) lets `bs` export every top-level JSDoc `@typedef`, `@callback`, and `@enum` automatically. Then `/** @param {import("./types.js").Config} cfg */` resolves through the already-indexed `eng.file_imports` graph and grafts `Config` cleanly—giving multi-file vanilla-JS projects full TypeScript-grade cross-module JSDoc checking at native Blood speed without `.d.ts` build steps and without surrendering to `TYPE_DYNAMIC`!

### 4.5 Bidirectional JSDoc `@throws` Synthesis & LSP Quick-Fixes

`bs` now has **both** inferred guarded exception rows (`@throws: RangeError when b === 0`) **and** JSDoc `@throws {E}` validation (`b95d893`). Connecting them in `pkg/lsp/server.blood` unlocks:
- One-click **`textDocument/codeAction`** quick-fixes on `error[jsdoc_throws_mismatch]` or undocumented throwing exports: *"Update JSDoc to `@throws {RangeError}`"*.
- Supporting **`@throws {never}`** (or `@nothrow`) as an explicit infallibility contract checked by `bs` for critical hot-path/event-loop functions!

---

## 5. Priority-Ordered Round 4 Remediation Checklist

1. **[P0 — Throughput & Phantom EOF Fix]** Strip callee implementation `CrashCheck`s and already-instantiated (`!call_span.is_empty()`) call-site `CrashCheck` clones during `ModuleSummary` compaction/grafting (`pkg/workspace/summary.blood:274-421`). Verify `three.js/src` returns from `40.0s` to `<0.5s` and EOF phantom errors (`express.js:117:1`, `abort-signal.js:110:1`, `cli.js:554:1`) drop to `0`.
2. **[P0 — JSDoc Precision Restoration Across All 17 Corpora]**
   - Fix `Inter([NominalClass, Array])` self-assignability for `Map`, `Set`, and `TypedArray` (`pkg/types/jsdoc_contract.blood:410-447`).
   - Map built-in `ClassId`s (`Error`, `TypeError`, `RegExp`, `Map`, `Set`, `Date`, `TypedArray`s) to `dst`'s built-in `ClassId`s and deduplicate user `ClassDef`s by `(module_id, decl_span)` in `graft_class_with_atoms` (`pkg/workspace/summary.blood:52-88`).
   - Add `.Var(v)` handling to `jsdoc_type_accepts_unknown` (`jsdoc_contract.blood:62-84`), deduplicate identical `(span, tag, message)` diagnostics, and separate explicit JSDoc `{unknown}` from unannotated open-JS `TYPE_UNKNOWN` (`jsdoc_contract.blood:339`).
   - Allow `undefined` on `rf.optional == true` properties (`jsdoc_contract.blood:554-563`), lower bare `{Object}` as `{ open: true }`, and allow `@readonly` `this.prop` writes inside methods of the declaring class (`Audio.js`).
   - Re-run all 17 corpora and restore `docs/CORPUS_TRIAGE.md` precision (`<= 15` genuine errors across all 17 repos, `< 10s` total wall time).
3. **[P0 — Soundness & New-Feature Completeness]**
   - Fix `isNaN(1n)` (`pkg/types/guard.blood:281` when `coercing: true`), `isNaN(Symbol())`, and `[Symbol()] / 2` to emit guaranteed `TypeError` crash checks.
   - Strip `.Prop` / `.OptionalProp` guards from `ctx.throws.active_dnf_guard` across impure calls, property writes, `await`, and `yield` (`undici` false `unreachable_code` warnings), and propagate `jsdoc_param_hint` provenance across `GuardFilter` in `check_guard_contradiction`.
   - Recurse into `.Func`, `.Inter`, `Set<T>`, and `Map<K, V>` in `bind_jsdoc_template_param` (`pkg/check/jsdoc_apply.blood:945-1012`) so higher-order `@template` calls (`runProducer(() => 42)`) infer `number: 42` instead of `unknown`.
   - Persist class `@abstract` / `@private` / `@protected` / `@readonly` metadata on `ClassDef`/`ObjField` and `@typedef`s on `ScriptEnv` + `ModuleSummary` (closing cross-module, `{import("./...").T}`, and multi-`<script>` HTML evaporation), plus bracket-literal access, indirect `new Ctor()`, `@type {T[]}` element mutations, and `Set<T>`/`Map<K, V>`/generic `@typedef` type arguments.
4. **[P1 — CFG Unification & High-Leverage Unlocks]**
   - Format `lookup_dict_val_type` as `Record<string, V>` in `pkg/types/pretty.blood` and unify literal display syntax.
   - Wire `pkg/check/cfg.blood` to close the 4 `try..finally` / `never`-call control-flow holes (§2.6) and shrink `infer_jump.blood`.
   - Unlock intrinsic interval producers (`.length >= 0`, `.size >= 0`, `Math.abs`, `Math.max`/`min`), `warning[guaranteed_nan]`, and `unexplained_unknown == 0` in `--stats`.
