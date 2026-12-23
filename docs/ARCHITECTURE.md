# Architecture Blueprint

This document specifies the technical design of `bs`: a single-binary JavaScript static verifier, polymorphic type and exception inferencer, and Language Server written in **Blood**.

It incorporates every architectural win from our earlier Rust prototype (`js-analyzer-starter`) while redesigning the five subsystems where that prototype hit structural bugs or scaling limits:
1. **Pure-Blood `oxc`-style Arena Frontend** with global `AtomId(u32)` interning and LSP-native dot-recovery.
2. **True Intra-Procedural CFG + SSA + Path-Predicate Lowering** so pruned branches suppress *both* dead return types *and* dead branch diagnostics.
3. **Unified 3-Valued Place Guard Algebra** replacing split `NarrowFact` / `GuardKind` engines.
4. **Heap `AllocId` Escape & Container-Alias Graph** for sound local strong updates vs. aliased weak updates.
5. **First-Class Guarded Exception/Rejection Rows (`ConditionalThrow`, `Promise<T, E>`), Implicit `requires`/`ensures` Contracts, & Capability Bitsets**, backed by parallel Tarjan-SCC workspace checking and lazy early-cutoff per-export fingerprints.

---

## 1. Single Binary, Four Modes

One native Blood binary (`bs`) powers CI, local exploration, benchmarking, and editors over the exact same engine:

| Command | Purpose |
| :--- | :--- |
| `bs check [--strict-throws] [--stats] [--format pretty\|json] <paths...>` | Headless CI & CLI checker (with optional truncation/timing telemetry via `--stats`). Exits `0` when clean (warnings allowed unless `--strict-throws`), `1` on guaranteed Success-Typing errors or guaranteed uncaught throws, `2` on CLI/IO usage errors. |
| `bs inspect [--throws] [--effects] [--cfg] <file>` | Developer & debugging lens. Prints simplified inferred types, polymorphic `throws` rows, ambient capability bits, and deterministic CFG dumps (`--cfg`). |
| `bs explain <file>:<line>:<col>` | Expression-level provenance debugger (also accepts `<file> <line> <col>`). Prints `TypeId`/`VarId`, bounds with `OriginTag` + source provenance, deferred constraints, active guard, `AllocId`, and diagnostics. |
| `bs lsp` (or `bs --lsp`) | Stdio JSON-RPC 2.0 Language Server for `.js`/`.mjs`/`.cjs` and `.html`/`.htm` documents. |
| `bs bench [--check] [paths...]` | Built-in deterministic synthetic (500-file) and real-corpus cold + incremental LSP latency benchmark runner. |

---

## 2. Blood Workspace & Static Capability Isolation

Blood's `package.blood` capability declarations (`caps: []`) let the compiler **statically guarantee** that our parser, type solver, and analyzer core are 100% pure and cannot touch filesystem, network, clock, or stdio:

```text
workspace.blood
pkg/
├── common/      # [caps: []] AtomTable (AtomId), Span, UTF-8/UTF-16 LineMap, Completeness, Diagnostic
├── syntax/      # [caps: []] HTML script extractor, SIMD JS lexer, ES2024/JSDoc/.d.ts parser, Scope/TDZ binder
├── types/       # [caps: []] arena.blood, solver.blood, deferred.blood, guard.blood, leaves.blood, instantiate.blood, pretty.blood
├── check/       # [caps: []] infer.blood, builtins.blood, infer_pat.blood, infer_stmt.blood, infer_expr.blood, infer_class.blood,
│                #            narrow.blood, alloc.blood, cfg.blood, phase5.blood, diag_render.blood, explain.blood, jsdoc_apply.blood, module_api.blood
├── workspace/   # [needs WorkspaceFs, PoolTasks] dep_scan.blood, scc.blood, graph.blood, engine.blood, summary.blood, dom_lib.blood,
│                #            dts_lower.blood, dts_resolve.blood, resolve.blood, fs.blood, synth.blood, corpus_gate_tests.blood
└── lsp/         # [deps: jsonrpc; needs Stdio, Fs] UTF-16 position adapter, incremental sync, LSP handlers
app/
└── bs/          # [caps: [.Fs, .Stdio, .Env, .Clock, .Scheduler]] CLI (check/inspect/explain/lsp/bench) wiring live Host layers
tools/
└──              # corpora.sh, check_dead_code.py (dead-symbol audit across pkg/*)
```

### Package File Breakdown (Post-W1..W9)

| Package | Key Modules & Responsibilities |
| :--- | :--- |
| **`pkg/types`** | `arena.blood` (`OriginTag` on `BoundEdge`, `TruncationStats`, `AssertionContract`/`ContractId`, `VarState.projected_from`), `solver.blood`, `deferred.blood` (`DeferredConstraint.for_each_type`/`for_each_watched_type`, `CrashCheck`, `crash_check_count`), `guard.blood` (`GuardNode.OptionalProp`), `leaves.blood` (`has_unbound_source_var`), `instantiate.blood`, `pretty.blood`. |
| **`pkg/check`** | `infer.blood` (`ScriptEnv`, `InferCtx` with `ThrowTrackState`/`IdeCollector`, `PendingAllocRead`), `builtins.blood` (unified pure ES2024 stdlib), `infer_pat.blood`, `infer_stmt.blood`, `infer_expr.blood`, `infer_class.blood`, `narrow.blood` (Scoped Place-Refinement Overlay + `EffectBits.preserves_narrowing()`), `alloc.blood`, `cfg.blood` (`CfgBody` sparse `Map<ExprId, ValId>`, `implicit_fallthrough`, `format_cfg_dump`), `phase5.blood` (post-fixpoint `CrashCheck` & throw/promise diagnostics), `diag_render.blood`, `explain.blood`, `jsdoc_apply.blood`, `module_api.blood` (real `module_effects`). |
| **`pkg/workspace`** | `dep_scan.blood`, `scc.blood`, `graph.blood`, `engine.blood` (Critical-Path Dynamic DAG, `explain_at`, `inspect_control_flow`, `module_effects`), `summary.blood` (`AtomGraftMap`, `graft_contract_with_atoms`, `push_guard_fingerprint`), `dom_lib.blood` (`WEB_DOM_DTS` + `ES_CORE_DTS`), `dts_lower.blood`, `dts_resolve.blood`, `resolve.blood`, `fs.blood`, `synth.blood`, `corpus_gate_tests.blood` (8-file precision + 31-file recall bi-directional gate). |

---

## 3. End-to-End Pipeline

### 3.1 Actual Workspace & Analysis Lifecycle

```mermaid
flowchart TD
    Src["JS / HTML Sources"] --> Dep["DepScanner (pkg/workspace/dep_scan.blood)"]
    Dep --> SCC["Tarjan SCC & Critical-Path Dynamic DAG (scc.blood / engine.blood)"]
    SCC --> Env["ScriptEnv (unified ES2024 builtins.blood + HTML WEB_DOM_DTS)"]
    Env --> Infer["Statement & Expr Inference (Scoped Place-Refinement Overlay + Loop Narrowing + CFG can_fallthrough_implicitly)"]
    Infer --> Alloc["flush_pending_alloc_reads (deferred object reads)"]
    Alloc --> Flows["flush_pending_call_flows (conditional call/return flows)"]
    Flows --> Post["Post-Fixpoint CrashCheck & Throw Proofs (phase5.blood)"]
    Post --> Sum["ModuleSummary (AtomGraftMap, ContractId, module_effects)"]
    Post --> Diag["Diagnostics, bs explain & LSP"]
    Sum --> SCC
```

### 3.2 Epistemic & Guard Lattice

```mermaid
flowchart LR
    Never["Never (bottom / unreachable)"] --> Concrete["Concrete (exact leaves & literals)"]
    Concrete --> OpenVar["Open Var (projected_from <= 4)"]
    OpenVar --> Dynamic["Dynamic (BoundEdge.OriginTag)"]
    Dynamic --> Truncated["Truncated (TruncationStats)"]
    Concrete --> C["constrain"]
    Concrete --> GF["GuardFilter"]
    OpenVar --> CF["ConditionalFlow"]
    Dynamic --> CT["ConditionalThrow"]
    Truncated --> CC["CrashCheck (post-fixpoint)"]
```

| State | `constrain` | `GuardFilter` | `ConditionalFlow` | `ConditionalThrow` | `CrashCheck` (post-fixpoint) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`Never`** | Bottom; absorbs into unions | Always pruned | Branch suppressed | Zero throws (`never`) | Unreachable; no error |
| **`Concrete`** | Exact structural subtyping | Kleene 3-valued eval (`AlwaysTrue`/`AlwaysFalse`/`Either`) | Prunes `AlwaysFalse` branches | Guaranteed (`AlwaysTrue`) / Pruned (`AlwaysFalse`) / Potential (`Either`) | Emits Tier-1 error only when provably guaranteed |
| **`Open Var` (`projected_from`)** | Records bounds & projection source | Deferred / preserved as `Either` | Stays open until concrete call site | Kept symbolic until instantiated | Suppressed while `saw_unbound_var` is true |
| **`Dynamic` (`BoundEdge.OriginTag`)** | Propagates across consumers (`RuntimeDynamic`, `UnresolvedImport`, `UnmodeledSyntax`, `BudgetTruncated`) | Never falsely pruned | Keeps branch reachable | Prevents false-empty `try/catch` pruning | Suppresses Tier-1 crash (Success Typing) |
| **`Truncated` (`TruncationStats`)** | Increments bounded-walk telemetry counter | Treated conservatively as `Either` | Never drops flow edges | Never turns `never` into `Dynamic` throw | Never emits guaranteed crash from partial walk |

---

## 4. Stage-by-Stage Technical Design

### 4.1 Global `AtomTable` & Zero-Copy Source Coordinates (`pkg/common`)
- Every identifier, property name, keyword, and string literal is interned into `AtomTable`, yielding an `AtomId(u32)`. Pre-seeded constants (`Atom.LENGTH`, `Atom.PROTOTYPE`, `Atom.CONSTRUCTOR`, `Atom.THEN`, `Atom.CATCH`, `Atom.MESSAGE`, `Atom.DEFAULT`, `Atom.MISSING`, primitive typeof tags) reside at fixed low IDs (`0..64`) for `O(1)` integer comparison without string hashing.
- `Span { start: u32, end: u32 }` stores host-file byte offsets (`8` bytes, `@derive(Copy, Eq, Ord, Hash)`).
- `LineMap` precomputes newline offsets and ASCII-fast-path UTF-16 column tables for `O(log L)` LSP coordinate translation.

### 4.2 HTML `<script>` Scanner & Pure-Blood `oxc`-Style JS Parser (`pkg/syntax`)
1. **HTML `<script>` Extraction:**
   - Scans `.html`/`.htm` bytes without full DOM tree allocation, classifying `<script>` tags into:
     - `ClassicInline { span, base_offset }` (default or JS MIME types) → shared `ScriptEnv`.
     - `ModuleInline { span, base_offset }` (`type="module"`) → isolated module scope.
     - `ExternalClassic { src, span }` / `ExternalModule { src, span }` → workspace dependency graph edges.
     - `ImportMap { json_span }` (`type="importmap"`) → bare-specifier resolution table for the HTML document.
     - Other MIME types (`application/json`, `application/ld+json`, `text/template`) → ignored cleanly.
2. **SIMD-Assisted Lexer:**
   - Uses `std.simd` (`u8x32`) fast skips for ASCII whitespace, line comments, identifier runs, and string bodies.
   - Tracks `had_line_terminator_before` per token for exact Automatic Semicolon Insertion (ASI) and parser context flags for `/` (division vs. regex literal) and `` `...${...}...` `` template nesting.
   - Attaches leading `/** ... */` JSDoc comment spans to declaration offsets without parsing comment text until needed.
3. **Pratt + Recursive-Descent Arena Parser with LSP Recovery:**
   - Stores nodes in flat typed tables (`ExprId(u32)`, `StmtId(u32)`, `PatId(u32)`, `DeclId(u32)`).
   - **Mid-keystroke recovery:** Trailing `obj.` emits `Expr.StaticMember { object: obj, property: Atom.MISSING, prop_span }`, allowing `completions_at` to query `obj`'s exact `TypeId` directly with zero text-blanking re-parses! Broken statements synchronize at `;` / `}` / line-break statement starters and emit `Expr.Error` / `Stmt.Error` to suppress cascading noise.
4. **Single-Pass Semantic, Capture & TDZ Binder:**
   - Assigns `ScopeId(u32)` and `SymbolId(u32)` (`kind: Var | Let | Const | Param | Function | Class | Catch | Import`).
   - Records `const` write attempts (guaranteed `TypeError`), lexical Temporal Dead Zone reads prior to initialization in the same execution contour (guaranteed `ReferenceError`), and cross-function closure read/write capture bitmaps.

### 4.3 CFG Lowering (`cfg.blood`), Scoped Place-Refinement Overlay, & `AllocId` Aliasing (`pkg/check`)
`pkg/check/cfg.blood` lowers functions and scripts into `CfgBody` basic blocks (`BlockId(u32)`), sparse `Map<syntax.ExprId, ValId>` `expr_vals`, and explicit `implicit_fallthrough` tracking—avoiding whole-file `O(F × E)` arrays per function. Today, `cfg.blood` is wired directly into:
- **Function fallthrough proofs:** `func_body_can_fallthrough` (`can_fallthrough_implicitly`) drives implicit `undefined` return checks with a fast-path check for non-diverging bodies.
- **Inspection output:** `format_cfg_dump` powers `bs inspect --cfg <file>` via `Engine.inspect_control_flow`.
- **Loop narrowing:** `.While` / `.For` (with `sym_slots`-backed reassignment soundness) and `.DoWhile` entry semantics run directly in `infer_stmt.blood`.
*(Full migration from statement-level guard threading to block-by-block CFG-driven constraint generation remains a future evolution path.)*

Alongside `cfg.blood`, `pkg/check/infer.blood` and `pkg/check/narrow.blood` track:
- **Scoped Place-Refinement Overlay (`place_refinements`):** Keeps `AllocTable` as the unrefined heap store without deleting `sym_alloc` on pure property guards. Property narrowings (`x.p`, `this.p`, `scope.onLoad`) are stored in a branch-scoped overlay, consulted first on member reads and method calls, and invalidated on direct writes or calls where `!EffectBits.preserves_narrowing()`.
- **Post-Fixpoint `CrashCheck` & Throw Proofs (`phase5.blood`):** All crash obligations (`NotCallable`, `InvalidPropertyAccess`, `NotConstructible`, `NotIterable`, `InvalidInTarget`, `BigIntMix`) are stored as `DeferredConstraint.CrashCheck` inside `Solver.deferred`, cloned across polymorphic call sites and cross-module summaries, and evaluated once after `flush_pending_alloc_reads()` and `flush_pending_call_flows()`.
- **Heap `AllocId` Strong vs. Weak Updates:**
  - Object literals (`{}`), array literals (`[]`), and `new` expressions create an `AllocId(u32)` starting in `Ownership.UniqueLocal`.
  - Property/element writes on `UniqueLocal` allocations perform **strong updates** (`const o = {}; o.x = 1;` → `{ x: 1 }`; `const a = []; a.push(1);` → `1[]`).
  - Storing `AllocId(child)` into `AllocId(parent)` (e.g., `const targets = [last]`), capturing it in an escaping closure (including outer `ClassInstance` allocations), returning it, or passing it to a mutating/unknown callee transitions its alias state to **weak updates** (fixing `A01` without losing crisp builder inference!).

### 4.4 Interned `TypeArena` & Polar `Simple-sub` + Guard + Exception Solver (`pkg/types`)

#### Core `TypeData` Variants
- **Primitives & Hash-Consed Literals:** `Prim(Number | String | Boolean | Null | Undefined | Symbol | BigInt)`, `LiteralStr(AtomId)`, `LiteralBool(bool)`, `LiteralNum(u64)` (normalized IEEE-754 bits: canonical `NaN`, plus a 1-bit negative-zero marker or canonical `0.0` with division-safe handling; interned per arena so repeated literals share one `TypeId` while provenance `Span`s live on bound edges!).
- **Variables:** `Var(VarId)` holding `level: u32`, `lower_bounds: Vec<(TypeId, Provenance)>`, `upper_bounds: Vec<TypeId>`.
- **Composites:**
  - `Tuple(SliceId<TypeId>)` (`[A, B]`, subtype of `Array(A | B)` until length-mutated).
  - `Array(TypeId)` (`T[]`).
  - `Promise { value: TypeId, rejection: TypeId }` (`Promise<T, E>`).
  - `Object { fields: SliceId<(AtomId, PropField)>, open: bool, class_id: Option<ClassId> }` (sorted by `AtomId` for binary search / linear merge, zero per-object `BTreeMap` allocation; `PropField` distinguishes normal data fields, readonly fields, getters, and setters).
  - `Func { this_ty: Option<TypeId>, params: SliceId<TypeId>, rest: Option<TypeId>, ret: TypeId, throws: TypeId, effects: EffectBits, contract: Option<ContractId> }`.
- **Algebraic & Epistemic:** `Union(SliceId<TypeId>)`, `Inter(SliceId<TypeId>)`, `Unknown`, `Dynamic`, `Never`, `Error`.

#### Unified 3-Valued Place Guard Algebra (`PlaceGuard`)
Evaluates predicates in Kleene 3-valued logic (`AlwaysTrue | AlwaysFalse | Either`) over concrete leaves:
- `Truthy` / `Falsy` (`0`, `-0`, `NaN`, `""`, `false`, `null`, `undefined` are falsy; objects/functions/non-zero finite & `±Infinity` numbers/non-empty strings are truthy).
- `Nullish(bool)` (`== null` / `!= null`), `IsNull(bool)`, `IsUndefined(bool)`.
- `Typeof { tag: AtomId, positive: bool }`.
- `StrictEqStr(AtomId, bool)`, `StrictEqBool(bool, bool)`, `StrictEqNum(u64, bool)` (`NaN` always yields `AlwaysFalse` for `===` and `AlwaysTrue` for `!==`!).
- `NumCmp { op: Lt | Le | Gt | Ge, rhs_bits: u64 }` (strict on numbers/literals; `NaN` → `AlwaysFalse`; non-numeric primitive leaves respect JS `ToNumeric` coercion or return `Either` conservatively).
- `HasProp(AtomId)` (`"k" in obj`), `IsArray`, `InstanceOf(ClassId)`.
- Combinators: `Prop { prop: AtomId, inner }`, `And`, `Or`, `Not`.
- **Linear Conjunction Evaluation (Zero Cartesian Overflow):** Multi-scrutinee conjunctions group guards by resolved scrutinee identity (`VarId` / `PlaceId`), evaluate all guards per leaf once (`O(sum(leaves * guards))`), and combine independent groups with Kleene `and` so a later `AlwaysFalse` is never masked by an earlier `Either`.

#### Guarded Exception & Rejection Solver (`ConditionalThrow`)
1. Inside a function at generalization level `L`, each `throw expr` (or throwing operation / `await` rejection / transitive call) at block `B` emits a `ConditionalThrow { path_guard: B.guard, thrown_ty, out_throws: fn_throws_var, throw_span, call_span }`.
2. When `try { ... } catch (e)` wraps a region:
   - Exceptions inside `try` route into a local `try_throws_var` instead of `fn_throws_var`.
   - `e` receives `try_throws_var` (plus `Unknown` open safety *only* if an opaque `Dynamic` call executed inside `try`).
   - If `catch (e)` narrows `e` (e.g. `if (e instanceof SyntaxError) return fallback; throw e;`), a `GuardFilter(Not(InstanceOf(SyntaxError)))` forwards only the remaining unhandled exception leaves from `try_throws_var` into `fn_throws_var`!
   - If `try_throws_var` has zero reachable concrete leaves and zero `Dynamic`/`Unknown` producers, `bs` emits a Tier-2 `unreachable catch block` warning.
3. At every call site `f(a1, a2)`, instantiating `f`'s polymorphic summary clones its `ConditionalThrow` edges with fresh call-site variables:
   - Guards that evaluate to `AlwaysFalse` prune that exception completely (`divide(10, 2)` → `throws: never`).
   - Guards that evaluate to `AlwaysTrue` mark the throw **Guaranteed** (`divide(10, 0)` → guaranteed `RangeError`, terminating subsequent normal statements in the caller and reporting a Tier-1 Hard Error if uncaught!).
   - Guards that evaluate to `Either` propagate as **Potential** (`may throw RangeError`) into the caller's enclosing `try` or function `throws` row (surfacing a Tier-2 Warning if it escapes a module top-level or entrypoint uncaught).

#### Implicit Contracts (`ContractSummary`) & Capabilities (`EffectBits`)
- **Implicit `requires`:** If all normal `return` blocks of `fn` share a dominating guard `G(param_i)` while `!G(param_i)` unconditionally reaches `throw`, `fn` records `Requires(param_i, G)`. Callers immediately narrow `arg_i` by `G` after `fn(arg_i)` returns, and calls where `G(arg_i) == AlwaysFalse` report a precondition crash at the call site!
- **`EffectBits` (`u16` bitmask):** `PURE (0) | MUTATES_ARGS | MUTATES_THIS | MUTATES_GLOBALS | THROWS | ASYNC | NONDET | DOM | NET | NODE_HOST`. Propagates bottom-up across the call graph; pure calls (`effects & (MUTATES_ARGS | MUTATES_THIS | MUTATES_GLOBALS) == 0`) preserve in-flight property narrowings in callers!

### 4.5 Polar Coalescing & Deterministic Pretty-Printing (`pkg/types`)
1. Positive positions expand lower bounds (unions); negative positions expand upper bounds (intersections); single-occurrence single-polarity type variables inline directly; cyclic bounds fold into `μT`.
2. Redundant literal/primitive unions absorb cleanly for display when above cardinality thresholds while keeping exact singleton/small-union literals (`4`, `{ ok: true, count: 4 }`, `"num" | "str"`).
3. Canonical sorting ensures deterministic output across runs, platforms, and hash seeds.

### 4.6 Multi-File Workspace, Lazy Early-Cutoff & Parallel SCC Checking (`pkg/workspace`)
1. **Spec-Compliant Module Resolution:**
   - Supports ESM (`import`/`export`/`export *`), CommonJS (`require`/`module.exports`/`exports.x`), `package.json` `"exports"`/`"imports"`/`"main"`/`"module"`/`"types"`, HTML `<script src>` & `<script type="importmap">`, and ambient `.d.ts`.
2. **Compacted `ModuleSummary` & Per-Export Fingerprints:**
   - Grafts only the subgraph reachable from exports and classic globals into a self-contained `ModuleSummary`.
   - Computes BLAKE3 / structural 128-bit fingerprints **per individual export name** (covering value type + `throws` row + `EffectBits` + contract), plus `globals_fingerprint` and `open_proto_fingerprint`.
3. **Lazy Dirty-Flag Early Cutoff (Fixing Hub Signature Stalls):**
   - When `Vector3.js` changes export `foo`:
     1. Direct importers that do *not* import `foo` (and are not wildcard importers) are **not even marked dirty** (`0` work).
     2. Direct importers of `foo` are marked `Dirty` (not eagerly evicted!), and transitive dependents are marked `MaybeDirty`.
     3. When an open LSP tab requires a `MaybeDirty` dependency `M`, `M` re-verifies its direct dirty inputs first; if `M`'s own per-export fingerprint is unchanged, propagation **stops early** without re-analyzing downstream modules!
4. **Parallel Cold Workspace Checking (`std.tasks.PoolTasks`):**
   - Condenses the workspace dependency graph into Strongly Connected Components (Tarjan's SCC algorithm) to handle cyclic ESM/CJS imports deterministically, then checks independent modules within each topological level **in parallel** across worker threads!
5. **Mode-Aware IDE Queries (`AnalyzeMode`):**
   - `CheckOnly`: Skips hover table, member completion table, and semantic token materialization.
   - `DotCompletion { target_offset }`: Solves constraints and extracts members *only* for the narrowest receiver covering `target_offset`.
   - `FullIde`: Materializes hover spans, references, inlay hints, and document symbols for open editor tabs (cached and borrowed zero-clone).

### 4.7 Language Server (`pkg/lsp`)
- Built over `pkg/jsonrpc` + buffered `std.sys.Stdio` for `javascript` and `html` language IDs.
- Supports incremental `textDocument/didChange`, live `publishDiagnostics` (with multi-file provenance and throw-origin `relatedInformation`), `hover` (showing signature + `throws`), `completion` (structural members + inferred upper-bound requirements on uncalled params + workspace auto-imports), `definition`, `references`, `prepareRename`/`rename`, `signatureHelp`, `inlayHint`, `documentHighlight`, `documentSymbol`, `workspace/symbol`, `foldingRange`, `semanticTokens/full`, and smart `codeAction`s (wrap throwing call in `try/catch`, insert guard / optional chaining `?.`, auto-import, organize imports, generate JSDoc from inferred types).
