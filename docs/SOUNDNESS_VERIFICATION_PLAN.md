# Soundness, Differential Verification & External Proof Plan

**Target Execution Window:** Immediately following remediation of [`AUDIT_FEEDBACK_5.md`](../AUDIT_FEEDBACK_5.md)
**Scope:** End-to-end automated soundness verification, metamorphic law fuzzing, self-checking compiler invariants, TC39 `test262` conformance, blind holdout corpora, real historical bug recall, and epistemic non-collapse proofs (all non-mechanized verification layers; Lean 4 mechanization intentionally excluded).

---

## 0. Motivation: Why Unit Tests + Static Corpora Were Not Enough

Across five audit rounds, `bs` repeatedly passed **100% of unit tests (`553/553`)**, **18 real-world repository checks**, and **79/80 static regex mutations**, yet still harbored subtle soundness and cross-module interaction holes (e.g., `@returns` `is_sentinel_null_ret` masking `return null` crashes on callers, `Math.max(0, undefined)` seeding `not_nan` intervals and pruning reachable `Number.isNaN` branches, `isNaN(1n)` folding to `boolean: false`, cross-module `ClassId` duplication, and `undefined | unknown` claiming guaranteed nullish crash).

Three structural blind spots caused those escapes:

1. **Author-written unit tests have confirmation bias:** They test features one at a time on expected inputs (`Math.max(1, 5)`), rarely testing adversarial ECMA-262 corner interactions (`Math.max(1, undefined)` + `if (Number.isNaN(m)) throw ...`).
2. **Real-world corpus checks only measure false positives on working code:** Any heuristic that *suppresses* diagnostics makes the 18-corpus error count look *better* while silently eroding soundness.
3. **No automated differential oracle against V8 (`node`):** `node` is directly on `PATH` and `site/wasm/bs.wasm` runs in-process in Node in `~1–7 ms`, yet nothing was checking that V8's actual runtime values inhabit `bs`'s inferred types and proven intervals.

This plan closes all three blind spots permanently and produces **public, reproducible, third-party-verifiable evidence** that `bs` is fast, sound within its stated boundary, and not secretly collapsing to `unknown`/`dynamic`.

---

## 1. The Four Falsifiable Semantic Laws of `bs`

Every tool and invariant in this plan tests one of four exact mathematical claims relative to concrete ECMA-262 execution in Node V8 ($\Downarrow_{\text{V8}}$):

### Law 1 — Value & Interval Abstraction Soundness ($v \in \gamma(\hat{\tau})$)
For any program $P$ with **zero JSDoc contract errors** (`jsdoc_* == 0`) and **zero traversed opaque `Dynamic` boundaries** (`eval`, `Proxy`, `Function()`, unmodeled FFI):
If expression $e$ evaluates in V8 to concrete value $v$ ($e \Downarrow_{\text{V8}} v$), then **$v$ MUST satisfy `bs`'s inferred type and proven refinement predicate $\gamma(\hat{\tau}_e)$**:
- If `bs` infers `number: 5`, V8 `v` must be `typeof v === "number"` with `Object.is(v, 5)` (or `v === 0` when `-0`/`+0` is not distinguished).
- If `bs` infers `number: NaN`, V8 `v` must satisfy `Number.isNaN(v)`.
- If `bs` infers `number (x >= 0)` or `number (x > 5)`, V8 `v` must satisfy **`typeof v === "number" && !Number.isNaN(v)`** AND the inequality (`v >= 0`, `v > 5`).
- If `bs` infers `string` or `User`, V8 `v` must **never** be `null` or `undefined`.
- If `bs` infers `never`, V8 execution must **never** produce a normal value at $e$.

### Law 2 — Unreachable-Branch & Kleene Guard Soundness
- Whenever `bs` emits `warning[unreachable_code]` on a branch or statement $S$ (in a program with `0` JSDoc contract errors at enclosing call sites), **V8 concrete execution MUST NEVER reach $S$**.
- For every concrete leaf type $L$ and `GuardNode` $g$:
  - `eval_guard(L, g) == AlwaysTrue` $\implies$ **every** concrete JS value $v \in \gamma(L)$ evaluates $g(v)$ in V8 to `true` without throwing.
  - `eval_guard(L, g) == AlwaysFalse` $\implies$ **every** concrete JS value $v \in \gamma(L)$ evaluates $g(v)$ in V8 to `false` without throwing.
  - `eval_guard(L, Not(g)) == eval_guard(L, g).negate()` (Kleene duality).

### Law 3 — Exception-Row Soundness
For any `Dynamic`-free program $P$ (`dynamic_exprs == 0`, `truncations_total == 0`, `jsdoc_* == 0`):
- If `node P` terminates with an uncaught exception $E$ (`TypeError`, `RangeError`, `ReferenceError`, `SyntaxError`, `URIError`, or user `throw`), then `bs check --strict-throws P` **MUST** report $\ge 1$ diagnostic (either a Tier-1 guaranteed error or a Tier-2 `may_throw` / `floating_promise` warning whose exception row covers $E$).
- If `bs` infers `@throws: never` on a function `f` (with `0` JSDoc errors on `f`'s callers), calling `f` in V8 must **never** throw an uncaught synchronous exception or return a rejecting Promise.

### Law 4 — Success-Typing & Findler–Felleisen Contract Blame Soundness
1. **Zero False Tier-1 Hard Errors on Succeeding Unannotated Runs:** If an unannotated straight-line (or single-path) JS program $P$ executes to completion in `node P` with exit code `0`, `bs check P` **MUST** emit `0` Tier-1 Hard Errors.
2. **Contract Boundary Non-Masking:** Adding JSDoc comments (`/** ... */`) cannot alter V8 runtime behavior ($\llbracket P_{\text{jsdoc}} \rrbracket_{\text{V8}} \equiv \llbracket P \rrbracket_{\text{V8}}$). Therefore, if unannotated $P$ crashes in V8 and `bs check P` emits $\ge 1$ Tier-1 error, **adding ANY combination of JSDoc comments to form $P'$ MUST STILL produce $\ge 1$ Tier-1 error** (either blaming a violated JSDoc contract or blaming the runtime crash—never `0` errors!).

---

## 2. Architecture Overview: Five Verification Layers

```text
+-----------------------------------------------------------------------------------+
| Layer 5: Public Credibility & Anti-Overfitting Benchmarks                         |
|   - TC39 test262 runner (`tools/test262_runner.py`)                               |
|   - 10-repo Blind Holdout Gate (`tools/corpora.sh check --holdout`)               |
|   - Historical OSS Bug-Fix Recall (`tools/historical_bugs.py`)                    |
|   - Epistemic Non-Collapse Ratchet & Feature Ablation (`tools/ablation_report.py`)|
+-----------------------------------------------------------------------------------+
| Layer 4: Incremental LSP <-> Cold Check Equivalence Fuzzer                        |
|   - Random stdio JSON-RPC edit sequences (`tools/fuzz_lsp_incremental.py`)        |
+-----------------------------------------------------------------------------------+
| Layer 3: Metamorphic Law Fuzzer (`tools/fuzz_metamorphic.mjs`)                    |
|   - JSDoc Non-Masking | Module/HTML Split Invariance | Dynamic Monotonicity       |
+-----------------------------------------------------------------------------------+
| Layer 2: Differential V8 Value-Inhabitation Fuzzer (`tools/fuzz_v8_soundness.mjs`)|
|   - AST Generator + `__obs`/`__reached` Instrumentation + `node:vm` vs `bs.wasm`  |
|   - Native `./bs check --format=json` parity check + Delta-Debugging Shrinker     |
+-----------------------------------------------------------------------------------+
| Layer 1: Self-Checking Internal Compiler Invariants (`--verify-invariants`)       |
|   - `pkg/check/verify_invariants.blood` + V8 Exhaustive Guard Truth Table         |
+-----------------------------------------------------------------------------------+
```

**Prerequisite Gate:** Complete [`AUDIT_FEEDBACK_5.md`](../AUDIT_FEEDBACK_5.md) §§1–3 first so Layers 1–3 start green at `0` violations.

---

## 3. Detailed Implementation Specification by Layer

---

### Layer 1: Self-Checking Internal Compiler Invariants & Exhaustive V8 Guard Table

#### 1A. Internal Invariant Verifier (`pkg/check/verify_invariants.blood`)
Add `pub verify_invariants: bool = false` to `check.AnalysisOptions` (enabled automatically across all `blood test` helpers in `pkg/check/diag_render.blood` and exposed on the CLI as `bs check --verify-invariants`, with **zero cost** when `false`).

At the end of `analyze_parsed_module_with_env` (post-Phase 5) and `compact_module_summary`:

1. **Proof-Set ↔ Pretty-Printer Consistency Check:**
   - For every emitted Tier-1 runtime crash diagnostic (`nullish_property_read`, `nullish_property_write`, `not_callable`, `not_constructor`, `not_iterable`, `invalid_in_target`, `class_without_new`):
     - Format the offending target `TypeId` via `types.format_type(env.solver.arena, env.atoms, target)`.
     - **Assert** the rendered string does **not** contain top-level union member `"unknown"` or `"dynamic"` (would have immediately caught `prettier/src/language-js/print/ternary-old.js`'s contradictory `cannot read element of undefined | unknown`).
2. **Diagnostic Deduplication Check:**
   - **Assert** no two diagnostics in `FileAnalysisReport.diagnostics` have identical `(severity, span.start, span.end, message)`.
3. **`ModuleSummary` Hygiene & Graft Idempotence Check (`pkg/workspace/summary.blood`):**
   - On every produced `ModuleSummary`, **assert**:
     - Every `.CrashCheck` in `ms.solver.deferred` has `call_span.is_empty()` and (if `.JsdocContract`) `jk in {.Param, .ThisBinding, .TemplateBound}`.
     - Grafting `ms` twice into a fresh test `Solver` via two separate `AtomGraftMap`s maps every user class (`!def.is_builtin && !def.decl_span.is_empty()`) and every built-in class (`Error`, `TypeError`, `Map`, `Set`, `RegExp`, `Date`, `TypedArray`s) to the **exact same `ClassId`**.
     - Re-computing `ExportedSymbolSummary.fingerprint` on the grafted exports equals the original `ms.exports[i].fingerprint`.
4. **`EpistemicStats` Accounting Identity:**
   - When `collect_stats` is `true`, **assert**:
     `ep.expr_concrete + ep.expr_mixed_dynamic + ep.expr_unknown + dyn_total == ep.expr_total`
     and `ep.expr_open_poly + ep.expr_unexplained_unknown == ep.expr_unknown`.

#### 1B. Exhaustive V8-Generated Guard Truth-Table Test (`tools/gen_v8_guard_truth_table.mjs` + `pkg/types/guard_v8_table_tests.blood`)
Instead of hand-writing guard unit tests where the author might misremember an ECMA-262 corner (like `isNaN(1n)` throwing `TypeError`), generate the ground truth directly from Node V8:

1. `tools/gen_v8_guard_truth_table.mjs` evaluates **32 canonical JS runtime representatives** covering every `TypeData` leaf in `bs`:
   - Numbers: `0`, `-0`, `1`, `-1`, `42`, `0.5`, `Infinity`, `-Infinity`, `NaN`
   - Strings: `""`, `"0"`, `"   "`, `"false"`, `"0x10"`, `"hello"`
   - Booleans: `true`, `false`
   - Nullish: `null`, `undefined`
   - BigInt: `0n`, `1n`
   - Symbol: `Symbol("x")`
   - Objects/Collections/Callables: `{}`, `{ a: 1 }`, `{ a: undefined }`, `[]`, `[1]`, `[1, 2]`, `() => 1`, `class C {}`, `new C()`, `new Error("e")`, `new Map()`, `new Set()`, `Promise.resolve(1)`
2. Against **every `GuardNode` predicate family**:
   - `Boolean(x)` (`.Truthy`), `x == null` / `x != null` (`.Nullish`), `x === null`, `x === undefined`, `Array.isArray(x)`, `Number.isNaN(x)`, `isNaN(x)`, `typeof x === T` (for all 8 typeof tags), `x === lit`, `x < c` / `x <= c` / `x > c` / `x >= c` (including `c = 0`, `c = -0`, `c = NaN`), `"a" in x`, `x instanceof C`, `x.a === 1`, `x?.a === undefined`, plus `.And`, `.Or`, `.Not`.
3. For each `(leaf_group, guard)` pair, Node records `{ allTrue: bool, allFalse: bool, anyThrows: bool }` and writes a deterministic Blood test file (or JSON fixture read by `pkg/types/guard_v8_table_tests.blood`) asserting:
   - If `anyThrows == true` in V8: `eval_guard_on_leaf` **MUST** return `.Either` (never `AlwaysTrue` or `AlwaysFalse`!).
   - If `eval_guard_on_leaf` returns `.AlwaysTrue`: V8 `allTrue` **MUST** be `true` and `anyThrows == false`.
   - If `eval_guard_on_leaf` returns `.AlwaysFalse`: V8 `allFalse` **MUST** be `true` and `anyThrows == false`.

---

### Layer 2: Differential V8 Value-Inhabitation & Reachability Fuzzer (`tools/fuzz_v8_soundness.mjs`)

This is the centerpiece soundness engine. Because `site/wasm/bs.wasm` (`BsWasmClient`) and `node:vm` run inside the **same Node.js process**, we can analyze, instrument, execute in V8, and cross-check **hundreds of programs per second**.

#### 2A. CLI Interface
```sh
node tools/fuzz_v8_soundness.mjs \
  [--iterations 5000] \
  [--seed 0x5EED] \
  [--time-budget-ms 15000] \
  [--native-parity-every 50] \
  [--save-regressions corpus/fuzz_regressions]
```
- Deterministic xoshiro128** / Mulberry32 PRNG keyed by `--seed` so any failure reproduces via `--seed <N>`.
- `--native-parity-every 50` (and always on any failure!) runs native `./bs check --verify-invariants --format=json` on the exact same program to guarantee `site/wasm/bs.wasm` and native `./bs` agree 100%.

#### 2B. Compositional Program Generator (Bounded Termination Guaranteed)
Generate well-scoped, guaranteed-terminating ES2024 programs (`15–60` LOC, loop trip counts bounded to `<= 4` via synthetic loop counter guards `let __fuel = 0; while (... && __fuel++ < 4)`) by composing weighted building blocks:

1. **Adversarial Value Pool:** All 32 values from Layer 1B, plus custom `valueOf()` / `toString()` objects (both pure `{ valueOf() { return 3; } }` and throwing `{ valueOf() { throw new RangeError("vo"); } }`) and getters (`{ get p() { ... } }`).
2. **Expression Grammar (depth 1..4):**
   - Binary/unary arithmetic, bitwise (`>>>`, `&`, `|`, `^`, `<<`, `>>`), comparisons, loose/strict equality, short-circuit `&&` / `||` / `??`, optional chaining `a?.b`, computed indexing `a[k]`, template literals, destructuring `const { a = def } = rhs` and `[x, y = def] = rhs`.
   - Built-in calls: `Math.{abs,max,min,sqrt,floor,trunc,pow}`, `isNaN`, `Number.{isNaN,isFinite,parseInt}`, `Array.isArray`, `arr.{map,filter,every,some,find,indexOf,push,at,flat}`, `Object.{create,assign,freeze,keys,values,hasOwn}`, `new Map`, `new Set`, `new Int32Array`.
3. **Control-Flow Contours:**
   - `if / else` chains with compound type guards (`typeof`, `instanceof`, `=== null`, `!= null`, `in`, `Number.isNaN`, numeric `<`/`>=`, truthiness, user predicate `function isFoo(x) { return ... }`).
   - `try { ... } catch (e) { ... } finally { ... }` where `try`, `catch`, and `finally` may each contain `return`, `throw`, `break label`, variable mutation, or `UniqueLocal` object field mutation (`o.fn = null`).
   - `do { ... } while (...)` and `for` loops with captured mutable `let` variables read inside synchronous callbacks (`arr.every(k => cur[k] !== prev)`) and escaping closures.
   - `async function` + `await` + impure helper calls interleaved between repeated property checks (`if (s.destroyed) return; mutate(s); if (s.destroyed) ...`).
4. **Optional JSDoc Mode (50% unannotated, 50% JSDoc-annotated):**
   - Attaches valid or intentionally mismatched JSDoc (`@param`, `@returns`, `@type`, `@template T`, `@template {Bound} T`, `?ClassName`, `!ClassName`, `T | undefined`, `@readonly`, `@private`, `@abstract`).

#### 2C. Source-to-Source Instrumentation & Runtime Type-Inhabitation Checker
Given generated program $P$ and `BsWasmClient.analyze(P)` response `resp`:

1. **Record Static Predictions:**
   - Map every `BindingItem` and `HoverSpan` `(line, col) -> ty_str`.
   - Map every `Diagnostic` with `code === "unreachable_code"` to its branch/statement span.
   - Check whether `resp.diagnostics` contains any `jsdoc_*` contract violation (`hasJsdocViolation`) or `resp.stats.dynamic_exprs > 0` (`hasDynamic`) or `resp.stats.truncations_total > 0` (`hasTruncation`).
2. **Emit Instrumented $P_{\text{inst}}$:**
   - At every `const v_k = <expr>;` (and return site / expression statement), emit `__obs(k, v_k);` so observation never alters evaluation order, `this` binding, or short-circuiting.
   - At the entry of every `if` / `else` / `switch` / post-statement block, emit `__branch(b_id);`.
3. **Execute $P_{\text{inst}}$ in `node:vm` (`timeout: 50` ms)** collecting `observedValues: Map<k, Value[]>` (`Object.is`-accurate, preserving `-0` and `NaN`), `reachedBranches: Set<b_id>`, and `uncaughtException: Error | null` (plus unhandled Promise rejections).
4. **Evaluate the `satisfiesBsType(val, tyStr, classRegistry)` Oracle:**
   Parse `tyStr` (recursive-descent parser over `bs`'s `DisplayType` grammar, ~150 lines of JS) and verify:
   - `never` -> always **`false`** (reaching an expression typed `never` is an immediate soundness bug!).
   - `unknown` | `dynamic` -> `true`.
   - `undefined` -> `val === undefined`; `null` -> `val === null`.
   - `boolean` -> `typeof val === "boolean"`; `boolean: true` / `boolean(true)` -> `val === true`.
   - `number` -> `typeof val === "number"` (note: plain `number` in JS includes `NaN` and `±Infinity`);
     `number: NaN` / `number(NaN)` -> `Number.isNaN(val)`;
     `number: <lit>` / `number(<lit>)` -> `typeof val === "number" && !Number.isNaN(val) && val === Number(lit)`;
     `number (<pred>)` (e.g. `x > 5`, `5 < x <= 10`, `x !== 0`) -> **`typeof val === "number" && !Number.isNaN(val)`** AND `<pred>(val) === true`!
   - `string` -> `typeof val === "string"`; `string: "..."` / `string("...")` -> `val === lit`.
   - `bigint` -> `typeof val === "bigint"`; `symbol` -> `typeof val === "symbol"`.
   - `A | B` -> `satisfies(val, A) || satisfies(val, B)`.
   - `A & B` -> `satisfies(val, A) && satisfies(val, B)`.
   - `T[]` -> `Array.isArray(val) && val.every(el => satisfies(el, T))` (checked up to 16 elements).
   - `[T0, T1, ...]` -> `Array.isArray(val) && val.length <= N && val.every((el, i) => satisfies(el, Ti))`.
   - `Record<string, V>` -> `typeof val === "object" && val !== null && !Array.isArray(val) && Object.values(val).every(v => satisfies(v, V))`.
   - `{ f1: T1, f2?: T2 }` -> `typeof val === "object" && val !== null && satisfies(val.f1, T1) && (!("f2" in val) || val.f2 === undefined || satisfies(val.f2, T2))`.
   - `(...args) => R` -> `typeof val === "function"`.
   - `Promise<T>` -> `val instanceof Promise`.
   - `ClassName` (`Error`, `TypeError`, `Map`, `Set`, `RegExp`, `Date`, `Int32Array`, or user class `C`) -> `typeof val === "object" && val !== null && val instanceof classRegistry[ClassName]`.
5. **Enforce All Four Laws (When `!hasJsdocViolation`):**
   - **V1 (Value Inhabitation):** Any `(k, val)` where `!hasDynamic && !hasTruncation && !satisfiesBsType(val, ty_k)` -> **FAIL (Soundness Bug)**.
   - **V2 (Unreachable Branch Reached):** Any `b_id` flagged `warning[unreachable_code]` by `bs` that appears in `reachedBranches` -> **FAIL (False Unreachable / Guard Unsoundness)**.
   - **V3 (Silent Crash / Uncaught Throw):** `uncaughtException !== null && !hasDynamic && !hasTruncation` while `bs` (`strict_throws: true`) emitted `0` errors and `0` warnings -> **FAIL (Missed Crash / Exception Row Leak)**.
   - **V4 (False Positive Hard Error):** Unannotated program where every generated branch executed (`reachedBranches.size === totalBranches`), `uncaughtException === null`, and `resp.stats.error_count > 0` -> **FAIL (False Tier-1 Hard Error)**.
6. **Automatic Delta-Debugging Shrinker:**
   - Whenever V1–V4 triggers, shrink statements/functions/JSDoc tags greedily while preserving the failure failure signature, print the minimal 5–15 line reproducer + `explain_text`, and write it to `corpus/fuzz_regressions/seed_<hex>.js`.

---

### Layer 3: Metamorphic Law Fuzzer (`tools/fuzz_metamorphic.mjs`)

Metamorphic fuzzing catches interaction bugs **without needing V8 to hit a lucky input**, by testing algebraic equivalences across semantics-preserving source transformations:

#### 3A. Transformation Suite
1. **Law M1 — JSDoc Non-Masking (Comment-Erasure Crash Preservation):**
   - Start from any program $P$ (from `corpus/`, `pkg/check/*_tests.blood` `@error` cases, `mutation_recall.py` mutants, and Layer 2 crashing programs) where `node P` exits non-zero with an uncaught runtime error and unannotated `bs(P)` reports `errors >= 1`.
   - Generate 8 annotated variants $P_1 \dots P_8$ by injecting JSDoc blocks onto functions/variables/classes in $P$:
     - Accurate annotations (`@returns {string}`, `@param {boolean} flag`);
     - Partial/lying annotations (`@returns {string}` on a function returning `string | null`; `@returns {User}` and `@returns {!User}` on `User | null`);
     - Generic wrappers (`@template T @param {() => T} fn @returns {T}`);
     - Broad JSDoc-3 annotations (`@returns {Object}`, `@returns {Array}`, `@param {*} x`).
   - **Assertion:** Every variant where JSDoc does not explicitly declare `@param {*}` / `any` dynamic escape on the crashing dataflow path **MUST still report `tier1_errors(bs(P_i)) >= 1`!**
2. **Law M2 — Module-Split & HTML `<script>` Equivalence:**
   - Take a single-file program $P$ containing top-level classes, `@typedef`s, helper functions, and consumer calls.
   - Automatically partition $P$ into 5 equivalent multi-unit layouts:
     1. **2-file ESM** (`lib.js` `export` -> `main.js` `import`);
     2. **2-file CJS** (`lib.cjs` `module.exports` -> `main.cjs` `require`);
     3. **4-file Diamond ESM** (`base.js` -> `left.js`, `right.js` -> `main.js`, passing `Base` instances from `left` into `@param {Base}` on `right`);
     4. **2-file Cyclic ESM + JSDoc `@import`** (`a.js <-> b.js` with `{import("./a.js").MyType}`);
     5. **Single `.html` file with 2 sequential classic `<script>` blocks** (`<script>/* defs */</script><script>/* uses */</script>`).
   - **Assertion:**
     - `error_count` on `main` matches single-file $P$ (`0 == 0` for valid programs; `>= 1` for invalid/crashing programs, including `@abstract`, `@private`, `@protected`, `@readonly`, `@throws`, `@typedef`, and `intrinsic_num_bounds` consumers!).
     - Zero diagnostics have line/col clamped to EOF (`line == total_lines && col == 1`) from leaked upstream spans.
3. **Law M3 — Dynamic Monotonicity & Call-Site Specialization Monotonicity:**
   - Replacing a literal initializer `const x = 42` with `const x = JSON.parse(raw)` (`Dynamic`) must satisfy `non_jsdoc_errors(P_dyn) <= non_jsdoc_errors(P_concrete)`.
   - Duplicating a polymorphic call site `id(42)` by adding a second unrelated call `id("hello")` elsewhere in the file must **never** alter the hover type or diagnostics of `id(42)`.

---

### Layer 4: Incremental LSP ↔ Cold-Check Equivalence Fuzzer (`tools/fuzz_lsp_incremental.py`)

Verifies that lazy workspace indexing, per-export FNV-1a early cutoff, and cyclic SCC convergence in `pkg/lsp/server.blood` + `pkg/workspace/engine.blood` **never drift** from a clean cold `bs check`:

1. Spawn `./bs lsp` once over stdio pipes on a temporary 4–6 file workspace (including a mutual cycle `a.js <-> b.js`, a diamond importer `d.js`, a JSDoc `@import`-only edge, and an `.html` file).
2. Execute 25 randomized edit steps per episode:
   - `textDocument/didOpen`
   - `textDocument/didChange` (body-only edit preserving export types -> tests early-cutoff)
   - `textDocument/didChange` (changing exported return type `number -> null`, adding `@readonly` / `@private`, or adding `throw new RangeError()` -> tests invalidation propagation)
   - `textDocument/didChange` (adding/removing `import` edges to form or break a cycle -> tests dynamic SCC re-condensation)
   - Creating a previously-unresolved imported file on disk + `didOpen` -> tests `has_unresolved_imports` recovery
   - `textDocument/didClose` (after unsaved overlay edits -> tests revert-to-disk recheck!)
3. Every 5 steps (and at the end of every episode), write the current virtual state of open + disk files to a scratch directory, run `./bs check --format=json`, and **assert exact per-file diagnostic set equality** across all open tabs and their dependents.

---

### Layer 5: Public Credibility & Anti-Overfitting Benchmarks

These four deliverables give external engineers and reviewers hard, auditable proof that `bs` works on JavaScript writ large—not just on hand-tuned benchmarks.

#### 5A. Official TC39 `test262` Conformance Runner (`tools/test262_runner.py`)
1. Extend `./tools/corpora.sh fetch --test262` to shallow-fetch a pinned SHA of `https://github.com/tc39/test262.git` (`test/` + `harness/`) into `.cache/test262`.
2. `tools/test262_runner.py` parses official `/*--- ... ---*/` YAML frontmatter (`flags: [module, onlyStrict, async, raw]`, `negative: { phase: parse|resolution|runtime, type: ... }`, `features: [...]`) and evaluates three buckets in parallel workers:
   - **Bucket 1 — Parser Conformance (`phase: parse` negative + all positive ES2024 files, excluding Stage < 4 proposals):**
     - Negative parse tests must produce $\ge 1$ syntax error; positive tests must produce `0` syntax errors and `0` traps.
   - **Bucket 2 — Zero-FP Success-Typing Runtime Gate (Positive non-`eval`, non-`with` tests):**
     - Concatenate minimal `assert.js` / `sta.js` harness declarations and run `bs check`.
     - **Hard Gate:** **`0` traps** and tracked ceiling (target `0`) on false Tier-1 runtime crash errors across thousands of official ECMA-262 corner-case tests!
   - **Bucket 3 — Negative Runtime Crash Recall (`negative: { phase: runtime, type: TypeError|ReferenceError|RangeError }`):**
     - Report exact % caught by Tier-1 errors and by `--strict-throws` Tier-2 warnings (broken down by ECMA-262 directory: `built-ins/`, `language/expressions/`, `language/statements/`, `language/types/`).
3. Emit `benchmarks/test262_scorecard.json` + Markdown summary table for `docs/BENCHMARKS.md`.

#### 5B. Blind 10-Repository Holdout Corpus (`./tools/corpora.sh check --holdout`)
1. Pin 10 untouched real-world JavaScript repositories spanning CLI tools, HTTP/WebSockets, HTML parsers, and JSDoc-heavy libraries in `tools/corpora.sh` (`fetch --holdout` / `check --holdout`):
   - `semver`, `chalk`, `ws`, `cheerio` (JS/ESM dist or JSDoc src), `p-limit`, `minimist`, `dotenv`, `mitt`, `kleur`, `acorn-walk`.
2. **Non-Negotiable Holdout Governance Rule (add to `AGENTS.md` §3):**
   - Engineers and AI agents must **never** add library-specific identifier/path heuristics to pass a holdout repo. Any change motivated by a holdout false positive must cite an ECMA-262 / JSDoc specification rule and include a Layer 2/3 fuzzer test.

#### 5C. Historical Open-Source Bug-Fix Recall Benchmark (`tools/historical_bugs.py` + `benchmarks/historical_bugs/`)
Move beyond synthetic regex mutations by curating **40+ real historical bug-fix pairs** from open-source JS projects (each stored as a minimal, self-contained 1–3 file reproduction extracted from real `parent_sha` vs `fix_sha` commits with its V8 crash command):
- Categories: null/undefined dereference on partial return, unhandled `JSON.parse`/URI/Range throw, wrong callback arity/type across module boundary, `this`-binding loss on unbound method pass, mutated `@readonly` shared config, async race across `await` mutating state, accidental `NaN` arithmetic propagation, TDZ / `const` reassignment, ES6 class constructor / `super()` omission.
- **Bi-Directional Scoring:** A case counts as **SOLVED** *only* if `bs` flags the defective `buggy/` snapshot **AND** reports **`0` errors** on the patched `fixed/` snapshot!

#### 5D. Epistemic Non-Collapse Ratchet & Ablation Report (`tools/ablation_report.py`)
1. **Extend `tools/corpora.sh` Ratchet Columns:**
   - Run `bs check --stats` in `tools/corpora.sh check` and enforce two additional per-repo ceilings alongside `(max_non_jsdoc, max_total, max_wall_ms)`:
     - **`max_unexplained_unknown`** (`== 0` on clean corpora, ratcheted strictly downward on all 18 corpora so regressions like `runProducer(() => 42) -> unknown` fail CI immediately!).
     - **`max_dynamic_pct`** (ratcheted within `+0.2%` of baseline so nobody can "fix" false positives by widening syntax/stdlib constructs to `TYPE_DYNAMIC`!).
2. **Automated Feature-Ablation Table (`tools/ablation_report.py`):**
   - Add four internal `AnalysisOptions` ablation flags (wired to hidden CLI flags `--ablate-no-alloc-strong`, `--ablate-no-place-guards`, `--ablate-no-throw-pruning`, `--ablate-no-projected-from`):
     1. Disable `UniqueLocal` strong updates on `AllocId` (treat all objects as weak/escaped at birth);
     2. Disable 3-valued Kleene place/interval narrowing (`eval_guard` returns `.Either`);
     3. Disable call-site `ConditionalThrow` guard pruning (treat every `may throw` as unconditional);
     4. Disable `VarState.projected_from` open-parameter tracking.
   - `tools/ablation_report.py` runs `--quick` corpora + `mutation_recall.py` + `historical_bugs.py` under default vs. each ablated configuration and generates a Markdown table in `docs/BENCHMARKS.md` proving quantitatively how many false positives each pillar eliminates and how many true bugs it catches.

---

## 4. Parallel Execution Plan (4 Waves, Disjoint File Ownership)

Execute these waves **after** [`AUDIT_FEEDBACK_5.md`](../AUDIT_FEEDBACK_5.md) lands clean.

### Wave 1 — Internal Invariants, V8 Guard Table & Differential V8 Fuzzer (3 Parallel Worktrees)
- **Worker W1-A (`Internal Invariants Engineer`)**
  - **Files:** `pkg/check/verify_invariants.blood` *(new)*, `pkg/check/module_api.blood`, `pkg/check/diag_render.blood`, `pkg/workspace/summary.blood`, `pkg/workspace/summary_tests.blood`, `app/bs/main.blood`.
  - **Deliverable:** `--verify-invariants` flag (auto-enabled in `blood test` Twoslash helpers) enforcing Proof-Set ↔ Pretty-Printer consistency, diagnostic dedup, `ModuleSummary` `CrashCheck`/span hygiene, diamond `ClassId` graft idempotence, and `EpistemicStats` sum identities.
- **Worker W1-B (`V8 Guard Truth-Table Engineer`)**
  - **Files:** `tools/gen_v8_guard_truth_table.mjs` *(new)*, `pkg/types/guard_v8_table_tests.blood` *(new)*.
  - **Deliverable:** Node V8 truth-table generator across all 32 JS runtime value classes × all `GuardNode` predicates, plus exhaustive Blood unit test verifying 100% Kleene soundness (`AlwaysTrue`, `AlwaysFalse`, throwing coercions -> `Either`, negation duality).
- **Worker W1-C (`Differential V8 Fuzzer Engineer`)**
  - **Files:** `tools/fuzz_v8_soundness.mjs` *(new)*, `corpus/fuzz_regressions/README.md` *(new)*.
  - **Deliverable:** In-process `BsWasmClient` + `node:vm` differential value-inhabitation, unreachable-branch, exception-row, and zero-FP fuzzer with `--seed` reproducibility, native `./bs` parity checking, and delta-debugging counterexample shrinker. Run `25,000` seeds (`0` violations required before proceeding).

### Wave 2 — Metamorphic & Incremental LSP Fuzzers (2 Parallel Worktrees)
- **Worker W2-A (`Metamorphic Law Fuzzer Engineer`)**
  - **Files:** `tools/fuzz_metamorphic.mjs` *(new)*.
  - **Deliverable:** Automated JSDoc Non-Masking (`M1`), 5-layout Module/CJS/Diamond/Cyclic/HTML-`<script>` Split Equivalence (`M2`), and Dynamic/Specialization Monotonicity (`M3`) fuzzer. Run `5,000` metamorphic transformations (`0` violations required).
- **Worker W2-B (`Incremental LSP Equivalence Fuzzer Engineer`)**
  - **Files:** `tools/fuzz_lsp_incremental.py` *(new)*, `pkg/lsp/lsp_tests.blood`.
  - **Deliverable:** Stateful random JSON-RPC edit-sequence fuzzer checking `./bs lsp` diagnostics against cold `./bs check --format=json` across cyclic SCC edits, early-cutoff body edits, new-file resolution, and `didClose` overlay reverts (`200` 25-step episodes, `0` divergences).

### Wave 3 — External Ground-Truth Benchmarks (`test262`, Holdout Corpora, Historical Bugs) (3 Parallel Worktrees)
- **Worker W3-A (`Test262 Conformance Engineer`)**
  - **Files:** `tools/test262_runner.py` *(new)*.
  - **Deliverable:** Parallel TC39 `test262` parser conformance, positive runtime zero-FP gate, and negative runtime crash recall runner + JSON/Markdown scorecard.
- **Worker W3-B (`Holdout Corpora & Epistemic Ratchet Engineer`)**
  - **Files:** `tools/corpora.sh`, `AGENTS.md`.
  - **Deliverable:** `--test262` and `--holdout` (10 untouched pinned JS repositories) modes in `tools/corpora.sh`, plus `max_unexplained_unknown` and `max_dynamic_pct` enforcement columns in `tools/corpora.sh check`.
- **Worker W3-C (`Historical Bug-Fix Benchmark Engineer`)**
  - **Files:** `tools/historical_bugs.py` *(new)*, `benchmarks/historical_bugs/` *(new, 40+ paired `buggy/` + `fixed/` real-world JS commits)*.
  - **Deliverable:** Bi-directional historical bug recall & post-fix zero-FP verifier with `--check-floors`.

### Wave 4 — Feature-Ablation Proofs, Unified Verification Gate & Public Scorecard
- **Files:** `tools/ablation_report.py` *(new)*, `tools/verify_all.sh` *(new)*, `docs/BENCHMARKS.md`, `docs/ROADMAP.md`, `.github/workflows/`.
- **Deliverable:**
  1. Wire the 4 ablation flags and publish the quantitative ablation table in [`docs/BENCHMARKS.md`](./BENCHMARKS.md).
  2. Add a single two-tier verification entrypoint `tools/verify_all.sh`:
     - **`./tools/verify_all.sh --fast` (Mandatory Pre-Commit Gate, target `< 30s`):**
       1. `blood check && blood lint && blood test` (includes `--verify-invariants` + V8 guard truth table)
       2. `python3 tools/check_dead_code.py --summary`
       3. `node tools/verify_site_wasm.mjs`
       4. `node tools/fuzz_v8_soundness.mjs --iterations 2000`
       5. `node tools/fuzz_metamorphic.mjs --iterations 500`
       6. `./tools/corpora.sh check --quick` (with `max_unexplained_unknown` & `max_dynamic_pct` ratchets)
     - **`./tools/verify_all.sh --full` (CI / Pre-Release Proof Suite, target `< 10 min`):**
       Runs `--fast` plus `fuzz_v8_soundness.mjs --iterations 50000`, `fuzz_metamorphic.mjs --iterations 5000`, `fuzz_lsp_incremental.py --episodes 200`, `./tools/corpora.sh check` (all 18 primary + 10 holdout corpora), `tools/mutation_recall.py --check-floors`, `tools/historical_bugs.py --check-floors`, and `tools/test262_runner.py --check-floors`.

---

## 5. Exit Criteria ("Definition of Proven")

We can credibly claim—and demonstrate to any external engineer or PL reviewer—that `bs` does what it claims when all seven gates hold simultaneously on `HEAD`:

1. **`0` Internal Invariant Traps:** `--verify-invariants` passes across all `blood test` suites, all 28 corpora (18 primary + 10 holdout), and all fuzzer runs.
2. **`100%` V8 Guard Table Soundness:** Every `(leaf, GuardNode)` outcome in `pkg/types/guard.blood` agrees with concrete Node V8 execution across all 32 JS runtime value classes (`0` unsound `AlwaysTrue`/`AlwaysFalse` folds on `NaN`, `-0`, `BigInt`, `Symbol`, or nullish values).
3. **`50,000 / 50,000` Differential V8 Soundness Seeds Passing (`0` Counterexamples):** Zero observed `v ∉ γ(bs_type)` violations, zero executed `unreachable_code` branches, and zero silent uncaught exceptions on `Dynamic`-free runs.
4. **`5,000 / 5,000` Metamorphic & `200 / 200` Incremental LSP Episodes Passing:** Adding JSDoc never masks a V8 crash to `0` errors; splitting code across ESM, CJS, diamond/cyclic modules, or sequential HTML `<script>` blocks never loses contracts or fabricates EOF errors; `bs lsp` matches cold `bs check` bit-for-bit.
5. **Published TC39 `test262` Conformance & Zero-Trap Guarantee:** Exact parser conformance % and `0` traps / `0` false Tier-1 errors on positive ES2024 runtime tests recorded in [`docs/BENCHMARKS.md`](./BENCHMARKS.md).
6. **Blind Holdout + Historical Bug Bi-Directional Proof:** `10/10` untouched holdout repositories pass cold with zero repo-specific heuristics, paired with high recall + `0` post-fix FPs on the 40+ real historical JS bug-fix benchmark.
7. **Epistemic Non-Collapse + Ablation Proof:** `unexplained_unknown` and `dynamic_blind %` are hard-ratcheted in CI, and the ablation table proves each core mechanism (`AllocId` strong updates, 3-valued place/interval guards, `ConditionalThrow` pruning, `projected_from`) is measurably indispensable.
