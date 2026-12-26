# AGENTS.md — Contributor & AI Agent Playbook

`bs` is a long-horizon compiler/analyzer project written in **Blood** (`blood` is directly on `PATH`, and the upstream Blood repository is cloned locally at `../blood` for inspecting `docs/blood-style.md`, `docs/lexicon.md`, `std/`, `pkg/`, and `compiler/`). Multiple humans and AI agents will iterate on this codebase across many sessions. Read this document before touching code so every commit preserves our invariants, speed, diagnostic precision, and research clarity.

---

## 1. Core Architectural Invariants (Non-Negotiable)

### 1.1 Flat `Copy`-ID Arenas & Global `AtomId(u32)` Interning Only
Type graphs, ASTs, CFGs, heap alias graphs, and module dependency graphs in a dynamic JS analyzer are **inherently cyclic**.
- **ALWAYS** represent AST nodes, symbols, scopes, CFG blocks, SSA values, heap allocations, types, and type variables as 4-byte `@derive(Copy, Eq, Ord, Hash, Show)` integer IDs (`AtomId`, `ExprId`, `StmtId`, `BlockId`, `ValId`, `AllocId`, `TypeId`, `VarId`) indexing flat `Vec` or `@derive(std.SoA)` arenas.
- **ALWAYS** intern identifiers, property keys, and string literals once into an `AtomTable` (`AtomId(u32)`). Never store `Map<str, TypeId>` or heap-allocated `str` property names inside `TypeData.Object` or `GuardKind`.
- **NEVER** build pointer-cyclic heap structures or duplicate source slices across solver nodes.

### 1.2 Compiler-Enforced Pure Core (`caps: []`)
In Blood, architectural boundaries are enforced by the compiler's capability system:
- `pkg/common`, `pkg/syntax`, `pkg/types`, and `pkg/check` **MUST** declare `caps: []` in their `package.blood` manifests and carry **empty `needs`** on public functions.
- They must have **zero** dependencies on filesystem I/O, stdio, network, clocks, or LSP transport.
- `pkg/workspace` abstracts file access behind a `WorkspaceFs` service (`std.sys.Fs` in production, `std.sys.MemFs` or in-memory overlays in tests/benchmarks).
- `app/bs` (CLI) and `pkg/lsp` (stdio JSON-RPC) are thin surfaces over `pkg/workspace`.

### 1.3 Cycle, Stack, & Truncation Safety (`Completeness`)
Every traversal over types, constraint bounds, guard predicates, object prototypes, or call graphs **MUST** terminate with bounded stack and bounded work—even on pathological or adversarial JS (`const Y = f => (x => x(x))(x => f(y => x(x)(y)))`, `function nest(n) { return n <= 0 ? 0 : [nest(n - 1)]; }`).
- **No unbounded recursion:** Blood does **not** guarantee tail-call elimination. Any graph walk that can exceed fixed small depth must either use an explicit iterative worklist (`Vec` + `loop (...) { continue(...) }`) or enforce an explicit depth cap (`MAX_DEPTH`).
- **Coinductive cycle caches:** Maintain visited pair sets (`Set<(TypeId, TypeId)>`) in `constrain`, coalescing, equivalence, and pretty-printing.
- **Explicit `Completeness` (`Exact | Truncated`):** Whenever a bounded walk (e.g., leaf collection capped at 64 distinct leaves) stops early, it **MUST** return `Completeness.Truncated`. Downstream consumers must **never** treat a `Truncated` set as exhaustive (never prune a branch, drop a default parameter, drop a mutation/throw effect, or claim a crash is guaranteed from partial observations).
- **Separate Effect Summaries & Crash Obligations from Deferred Watchers:** Mutation effects (`WriteProp`, `ArrayPush`), exception rows (`ConditionalThrow`), post-fixpoint `CrashCheck` obligations, and capability bits must never be silently dropped if `MAX_DEFERRED_CONSTRAINTS` saturates; non-watched `CrashCheck` obligations are excluded from the watcher cap (`crash_check_count`), and saturating a budget on an infallible function's `throws` / `Promise.rejection` **must** fall back to `TYPE_NEVER` (never `TYPE_DYNAMIC`).
- **Single-Source `DeferredConstraint` Combinators & `TruncationStats`:** Whenever adding or modifying a `DeferredConstraint` variant, update `DeferredConstraint.for_each_type` and `DeferredConstraint.for_each_watched_type` (taking disjoint `guard_pairs: [ScrutineeGuard]` for zero-alloc closures) rather than duplicating `match dc` blocks, and record every bounded-work cap hit in `Solver.truncations` (`TruncationStats`, inspectable via `bs check --stats`).

### 1.4 Never Surrender to `Any`
Never add a silent `Any` escape hatch to make an unimplemented JS construct pass. Keep epistemic states strictly distinct:
- `Unknown` — Unconstrained / not yet observed polymorphic input (open polymorphism). Track projections out of open variables via `VarState.projected_from` (capped at 4, remapped across `instantiate`/`graft`) so fallback patterns like `param || {}` never poison destructured fields with sole-bound `undefined` while concrete calls (`fn(null)`, `const o = {}; o.a.b`) still fail.
- `Dynamic` — Explicit opaque runtime boundary (`eval`, `Proxy`, `JSON.parse`, unmodeled FFI, dynamic computed property reads with unknown key space). **Keep `TYPE_DYNAMIC = TypeId(13)` as a singleton** so hot paths stay single-instruction (`ty.index() <= TYPE_ERROR.index()`); distinguish provenance causes via the 1-byte `BoundEdge.OriginTag` (`Concrete | RuntimeDynamic | UnresolvedImport | UnmodeledSyntax | BudgetTruncated`).
- `Never` — Unreachable flow / bottom type (post-`throw`, impossible branch, empty exception row).
- `Error` — Syntax error recovered by `pkg/syntax` (suppresses cascading downstream diagnostics).

### 1.5 Two-Tier Success-Typing, JSDoc Contracts & Exception Diagnostic Policy
Diagnostics follow Erlang Dialyzer's **Success Typing** law for unannotated JavaScript, paired with **Authoritative JSDoc Type Contracts** and Blood-inspired **Exception & Effect Rows**:
- **Tier 1 — Hard Errors (`Severity.Error`, CI exit code `1`):**
  Emitted **ONLY** when a runtime crash or uncaught exception is **provably guaranteed** along a reachable path (e.g., calling a guaranteed `number`, reading a property on guaranteed `null`/`undefined`, `divide(10, 0)` where `RangeError` is provably thrown and uncaught, TDZ `ReferenceError`, `const` mutation `TypeError`, `"k" in 42`), **OR** when code violates an explicit **JSDoc type contract** (`@param`, `@returns` including missing/partial `return` statements, `@type`, `@property`, `@template` rigid body & bounded call-site checks, `@callback`, `@this`, `@throws`, `@enum`, `@readonly`, `@implements`, `@abstract` direct instantiation, `@private`/`@protected` visibility, and disjoint parenthesized `/** @type {T} */ (expr)` casts).
  - **JSDoc Contract Semantics:** Explicit JSDoc expresses developer intent and drives signatures—`@returns {T}` reports implementation mismatches inside the function while isolating callers to `T` (exempting `@abstract` stubs and unconditionally-throwing functions from missing-`return` errors), `@param` validates both uncalled function bodies and call sites while keeping literal specialization (`double(6) -> number: 12`), and defensive runtime `typeof` checks on `@param`-typed parameters never trigger false `unreachable_code` warnings.
  - **Post-Fixpoint Crash & Contract Obligations:** Never emit new Tier-1 runtime crashes from eager mid-solve `solver.conflicts` or non-crashing `ConflictReason.IncompatibleTypes` (Departure 007). Model runtime crash checks (`NotIterable`, `InvalidInTarget`, `BigIntMix`, `NotConstructor`, etc.) and `CrashCheckKind.JsdocContract` obligations as `DeferredConstraint.CrashCheck` nodes so they clone across polymorphic calls and graft across modules automatically, yet evaluate **once post-fixpoint** via exhaustive `collect_leaves`.
  - **Path-Conditioned Reachability Rule:** Every conflict, crash obligation, and throw recorded inside a branch carries its enclosing **Path Predicate**. If call-site arguments prove that branch's path predicate `AlwaysFalse`, **neither** its return flow **nor** its internal diagnostics/throws may fire!
- **Tier 2 — Actionable Warnings (`Severity.Warning`, promotable via `--strict-throws`):**
  - Potential (`may throw E`) uncaught exceptions escaping top-level scripts or entrypoints (`divide(10, userNum)`, unguarded `JSON.parse(raw)`).
  - Unhandled floating Promises whose rejection row `E` is non-`Never`.
  - Provably unreachable `catch` blocks (`try` body is provably infallible with no `Dynamic` calls).
  - Discarded return values of provably pure calls (`arr.map(...)` or `str.trim()` as a statement) and mutating an array while iterating it (`for (const x of arr)`).
  - Cross-environment capability mismatches (e.g., `DOM` API called from a Node-only entrypoint).
- **Zero False-Positive Hard Errors:** Valid dynamic JavaScript that *can* succeed at runtime must **never** produce a Tier 1 Hard Error.

### 1.6 Unified 3-Valued Place Guard Algebra & `AllocId` Aliasing
Two lessons learned directly from our earlier Rust prototype (`../js-analyzer-starter`):
1. **One Guard Algebra + Scoped Place-Refinement Overlay:** Never split narrowing into separate "intra-procedural fact" and "inter-procedural guard" representations. Use a single Kleene 3-valued (`AlwaysTrue | AlwaysFalse | Either`) predicate algebra over general **Places** (`Local`, `This`, `Prop`, `OptionalProp`), handling JS coercions honestly (`NaN` is falsy and unequal to itself; `-0 === 0` is true; `null?.p` / `undefined?.p` evaluates to `undefined` via `GuardNode.OptionalProp`; loose `==` coerces `"1" == 1`, so exact primitive literal guards come from strict `===`/`!==` while `== null`/`!= null` checks nullishness). Because `GuardFilter` on a single `Object` leaf returns `.Either` when a field is a nullable `Var`, **always narrow property places through `ctx.place_refinements` (`PlaceKey`, consulted first on member/call reads)** rather than deleting `sym_alloc`, and invalidate mutable property refinements on writes and across calls where `!effects.preserves_narrowing()`.
2. **Heap `AllocId` vs. Lexical Bindings:** Track object/array allocations by `AllocId`. Perform **strong updates** (`const o = {}; o.x = 1;`) *only* while `AllocId` is uniquely owned and unaliased; transition `AllocId` to **weak updates** (`AliasedOrEscaped`) as soon as it escapes into another container (`const arr = [o]`), closure (`ctx.level > cell.level` for `ObjectLit` & `ClassInstance`), return, or unknown call. Missing property reads on outer `ObjectLit` allocations inside closures defer via `PendingAllocRead` at `cell.level` and flush right before `flush_pending_call_flows()` (Departure 008).

### 1.7 Multi-Span Provenance & Blame
Every lower-bound edge, conflict, and `ConditionalThrow` carries compact provenance (`Span` + `BlameKind`):
- Type crash diagnostics point to **both** where the bad value was consumed (`port()`) **and** where it originated (`return 8080` in `getPort`).
- Exception diagnostics point to **where the uncaught call occurred**, **any intermediate propagation calls**, and **the exact `throw` (or built-in thrower) site**.

### 1.8 First-Class HTML `<script>` Span Fidelity
`.html`/`.htm` files are a primary target surface:
- Every extracted `<script>` block stores its exact `base_offset: u32` in the host `.html` file; all lexer, AST, hover, completion, and diagnostic `Span`s are shifted to exact host byte offsets.
- Sequential classic `<script>` blocks share a document global scope; `<script type="module">` blocks are isolated modules; `<script type="importmap">` configures bare-specifier resolution for the document; non-JS MIME `<script>` blocks (`application/json`, `text/template`, etc.) are skipped cleanly.

### 1.9 Research Attribution & Freedom to Invent
We stand on the shoulders of decades of PL research—and we are **not constrained by it** when JavaScript needs something new.
- **Credit prior art:** Whenever you implement an algorithm or rule from prior research or systems (Simple-sub, HM, Success Typing, Leroy–Pessaux exception analysis, Occurrence Typing, SSA, TAJS, Flow Types-First, Blood's failure/capability rows), add or update its entry in [`docs/REFERENCES.md`](./docs/REFERENCES.md) with a working DOI/URL and cite it in the Blood file's top `///` doc comment.
- **Invent freely & document departures:** If a textbook approach breaks down on real JavaScript (too slow, too rigid, false positives, exponential blowup), **throw it out and invent a better mechanism**. Document original inventions under **Section 5 (Novel Extensions)** and notable departures/lessons under **Section 6 (Departures & Lab Notes)** of [`docs/REFERENCES.md`](./docs/REFERENCES.md).

### 1.10 Unified Pure Stdlib & Modular File Boundaries
- **Single ES2024 Stdlib (`pkg/check/builtins.blood`):** Seed all core ECMAScript globals and prototype methods in `pkg/check/builtins.blood` (keeping `ES_CORE_DTS` in `pkg/workspace/dom_lib.blood` in sync for `.d.ts`/completion tests) so single-file `analyze_js` / Twoslash tests, `bs check`, `bs explain`, and `bs lsp` execute against the **exact same** JS stdlib. Browser/DOM APIs live in `WEB_DOM_DTS` (`pkg/workspace/dom_lib.blood`) and remain open (`[key: string]: any`) on subset interfaces.
- **Keep Modules Focused (No Regrowing Monoliths):** Use Blood's sibling-file `priv fn` visibility to keep responsibilities separated: `pkg/check/{infer,builtins,infer_pat,infer_stmt,infer_func,infer_expr,infer_call,infer_class,narrow,alloc,cfg,phase5,diag_render,explain,jsdoc_apply,module_api}.blood` and `pkg/workspace/{dep_scan,scc,graph,engine,summary,dom_lib,dts_lower,dts_resolve,resolve,fs,synth}.blood`. Delete superseded code immediately rather than leaving dead shadow pipelines behind.

---

## 2. Writing Idiomatic, Fast Blood (`v0.0.19`)

`blood` is directly on `PATH`. Load the `@blood` skill, run `blood guide <topic>`, or consult `../blood/docs/blood-style.md` and `../blood/docs/lexicon.md` whenever unsure.

### 2.1 Daily Commands & Built-in Debugging Tools
- **Bind workspace once:** `blood load .`
- **Fast inner loop (edit → test):** `blood test` (or `blood test -k <substr>` / `blood test <target>`). Skip `check`/`lint` during rapid iteration; remember `blood test` exits `2` if zero tests match.
- **Finish gate (mandatory before every commit):**
  ```sh
  blood check
  blood lint
  blood test
  ```
  (Plus `blood build --release app/bs -o /tmp/bs` whenever touching `app/bs` or binary wiring, and `python3 tools/check_dead_code.py --summary` whenever refactoring `pkg/*`—since `blood lint` `unwired_export` only checks binaries!)
- **Reach for built-in inspection tools FIRST when debugging unexpected types, crashes, or caps:**
  - `bs explain <file>:<line>:<col>` — Dumps the exact expression/symbol `TypeId`/`VarId`, lower bounds (with `OriginTag` + `line:col`), upper bounds (with `PathGuard` reachability), attached `DeferredConstraint`s, `AllocId` cell, diagnostics, and `TruncationStats`. Use this **before** manually bisecting!
  - `bs check --stats <path>...` — Prints workspace `TruncationStats` (`constrain_calls`, `constrain_depth`, `deferred_cap`, `instantiate_vars`, `graft_nodes`, etc.) and `EpistemicStats` (`unknown [open_poly=..., unexplained=...]`) so silent cap cliffs or unexplained `Unknown` leaks surface immediately.
  - `./tools/corpora.sh check [--quick] [--holdout]` — Enforces per-repository Tier-1 precision (`max_non_jsdoc`, `max_total`), wall-clock (`max_wall_ms`), epistemic non-collapse (`max_unexplained_unknown`, `max_dynamic_pct`), `--verify-invariants`, and zero-trap ratchets across the 18 pinned primary corpora (`--quick` runs the 10-repo fast subset) and the 10 blind holdout repositories (`--holdout`).
  - `./tools/verify_all.sh --fast` / `--full` — Unified two-tier verification entrypoint running Blood checks/tests, dead-code checks, WASM smoke tests, differential V8 & metamorphic fuzzers, and corpus/holdout/conformance gates.
  - `bs inspect --cfg <file>` — Prints deterministic CFG basic blocks, SSA phi nodes, and `implicit_fallthrough` flags for every contour in a JS/HTML file.
  - `blood profile bs.main --release --sample -- check /tmp/three.js/src` — Hardware PMU profiling for performance-sensitive changes (always run sequentially without competing CPU load).

### 2.2 Sharp Blood Language Rules (Avoid Compiler Traps)
- **Comments:** `//` and `///` only. Block comments (`/* ... */`) are a syntax refusal!
- **Visibility:** Bare items are currently public and trigger `unwired_export` lints in binaries. Always write explicit `pub` on exported items/fields and `priv` on internal items/fields. Note: `priv fn Type.method(...)` is file-private, whereas a free `priv fn helper(...)` is callable from sibling files in the same package & namespace!
- **Mutability & Modes:** `let x = 0` is mutable by default (`let mut` is rejected!). Parameters borrow by default; mark `mut` or `move` on parameter declarations **and** at non-receiver call sites (`step(mut ctx)`, `consume(move buf)`). Receiver dot-calls pass `mut` automatically (`vec.push(x)`).
- **No Imports:** Blood uses `namespace pkg.sub` and qualified paths (plus bare `@prelude` items: `Vec`, `Box`, `Option`, `Result`, `Map`, `Set`, `Ordering`, `NotFound`, `Eq`, `Copy`, `Shared`, `Mutex`, `Atomic`).
- **Variants & Pattern Matching:** Write `.Some(x)`, `.None`, `.Ok(x)`, `.Err(e)`. Use `if x is .Some(v) { ... }`, `while next() is .Some(tok) { ... }`, and `let .Some(v) = x else { return }`.
- **Second-Class Closures:** Brace syntax `{ x => x.ok }` (0-arg: `retry() { ... }` or `{ => ... }`). Closures **cannot** be stored in locals or struct fields—pass literals directly at call sites, and parenthesize trailing closures inside `if (...)` / `while (...)` / `for` headers.
- **Stateful Loops (No TCO):** Write `loop (i: u64 = 0, acc: u64 = 0) { if i >= n { break acc }; continue(i + 1, acc + i) }`. Every `loop` must have a `break` or `return`.
- **Zero Hidden Clones (Hot-Path Discipline):**
  - `v.get(i)` and `m.get(k)` **clone**! Prefer `v[i]` (in-bounds borrow), `v.get_view(i)`, and `m.get_view(k)` (`Option<view V>`).
  - Keep `: view str` on string slices (`let slice: view str = src[a..b]`) so slicing stays zero-alloc!
  - Prefer `std.mem.take` / `std.mem.replace` and `Vec.append_move` / `Vec.append_copy` over `.clone()`.
  - Avoid `str.clear()` in pure code (it taints pure test caching to `HostEffectful`); use `let s: str = ""` or reuse `std.bytes.Bytes` (`b.clear()` is pure).
- **Determinism Everywhere:** Never allow hash-map iteration order to leak into union member order, pretty-printed types, fingerprints, or diagnostic ordering. Sort via `AtomId` / canonical `DisplayType` ordering (`Ord`).

---

## 3. Testing, Fuzzing & Commit Discipline

### 3.1 One Logical Slice Per Commit
- Keep commits small, focused, and atomic: **one feature, one inference rule, one parser production group, or one bug fix per commit**.
- **Never** mix structural refactoring with behavioral changes in the same commit.
- Use Conventional Commits:
  - `feat(syntax): parse template literals with nested expressions`
  - `feat(throws): prune guarded exception rows at concrete call sites`
  - `fix(check): suppress branch diagnostics when path guard is AlwaysFalse`
  - `perf(types): intern object shapes by sorted AtomId slice`
  - `docs(refs): document call-site exception pruning extension`

### 3.2 Every Feature Requires Four Test Dimensions
1. **Positive inference assertions:** Exact simplified user-facing type & exception row (`// ^?`, `// @throws`).
2. **Polymorphic call-site isolation:** Instantiating a function at call site A (`wrap("hi")`, `divide(10, 0)`) must **never** pollute call site B (`wrap(42)`, `divide(10, 2)`).
3. **Diagnostic + Success-Typing negative control (Bi-Directional Gate):** Prove guaranteed crashes/throws emit the exact expected diagnostic & blame span (`// @error`), **and** prove the guarded/dynamic equivalent emits zero hard errors (`// @no-error`). Whenever fixing a real-world false positive or adding a crash rule, extend [`pkg/workspace/corpus_gate_tests.blood`](./pkg/workspace/corpus_gate_tests.blood) (both the multi-paradigm 0-FP precision gate and the mutation-seeded true-positive recall gate) so precision never erodes recall.
4. **Termination & Algebraic Property Laws:** Add cyclic/self-referential cases, and preserve all three algebraic law suites when changing the solver, guards, or grafting:
   - **Kleene & ES2024 Guard Law** (`pkg/types/guard_tests.blood`: negation, De Morgan, `OptionalProp` on `null`/`undefined`, `NaN`/`-0`).
   - **Dynamic Monotonicity Law** (`pkg/check/phase6_tests.blood`: adding a `JSON.parse` / `Dynamic` branch must never increase Tier-1 error count).
   - **Truncation Safety Law** (`pkg/types/instantiate_tests.blood` & `pkg/workspace/summary_tests.blood`: saturating caps on infallible code must never fabricate throws or drop `WriteProp`/`CrashCheck`).

### 3.3 Inline Twoslash Fixture Notation
Keep expectation tests readable and decoupled from internal `TypeId`/`VarId` numbers:

```js
function divide(a, b) {
  if (b === 0) throw new RangeError("div by zero");
  return a / b;
}

const ok = divide(10, 2);
//    ^? number
//    @no-error

const bad = divide(10, 0);
//          ^^^^^^^^^^^^^ @error: uncaught `RangeError` guaranteed to be thrown
```

### 3.4 Blind Holdout Corpus & Soundness Verification Governance
- **No holdout-specific heuristics:** Engineers and AI agents must **never** add library-specific identifier, package-name, or file-path heuristics to pass a blind holdout repository (`./tools/corpora.sh check --holdout`).
- **Specification-backed fixes & fuzzer coverage:** Every fix motivated by a holdout finding must implement a general ECMA-262, CommonJS/ESM, or JSDoc specification rule and be backed by general unit, metamorphic, or differential fuzzer tests (`tools/fuzz_v8_soundness.mjs`, `tools/fuzz_metamorphic.mjs`).
- **Never weaken verification oracles:** Never weaken `satisfiesBsType`, V1–V4, M1–M3, the V8 guard truth table, `--verify-invariants`, or the `max_unexplained_unknown` / `max_dynamic_pct` epistemic non-collapse ratchets to mask a bug.

---

## 4. Multi-Session Continuity Protocol

When starting a new session in this repository:
1. Check `blood --version`, `git status`, and `git log -n 10 --oneline` (and consult `../blood` whenever checking stdlib/package internals or compiler idioms).
2. Read [`docs/ROADMAP.md`](./docs/ROADMAP.md), [`docs/CORPUS_TRIAGE.md`](./docs/CORPUS_TRIAGE.md), and [`docs/ARCHITECTURAL_WISHLIST.md`](./docs/ARCHITECTURAL_WISHLIST.md) to see active work, known corpus gaps, and recent structural decisions.
3. Read [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) for package boundaries, the lifecycle & epistemic lattice diagrams, and data-structure layouts.
4. When triaging a false positive or missed crash, run `bs explain <file>:<line>:<col>` and `bs check --stats` first to pinpoint the exact bound/origin/cap before editing code.
5. Write failing tests first (inline Twoslash fixtures in `*_tests.blood` + bi-directional cases in `pkg/workspace/corpus_gate_tests.blood` + unit invariants).
6. Implement the slice cleanly following Sections 1 & 2, running `blood test` in the inner loop.
7. Run the full finish gate: `blood check && blood lint && blood test` (or `./tools/verify_all.sh --fast`; use `--full` for CI/pre-release proofs, `python3 tools/check_dead_code.py --summary` after refactors, and `./tools/corpora.sh check [--quick] [--holdout]` / `python3 tools/mutation_recall.py --check-floors` / release `bs bench` when working on parser, solver, JSDoc contracts, or workspace performance/diagnostics).
8. Update [`docs/ROADMAP.md`](./docs/ROADMAP.md), [`docs/CORPUS_TRIAGE.md`](./docs/CORPUS_TRIAGE.md), [`docs/TEST_CORPUS.md`](./docs/TEST_CORPUS.md), and [`docs/REFERENCES.md`](./docs/REFERENCES.md) as items land, and commit atomically.
