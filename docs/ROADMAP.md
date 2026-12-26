# Development Roadmap

Each checkbox below represents **one focused, atomic vertical slice (1 commit)** paired with inline Twoslash tests (`*_tests.blood`) and passing `blood check && blood lint && blood test`.

---

## Phase 0: Blood Workspace Foundation, `AtomTable`, Diagnostics & Test Harness

Goal: A clean, capability-isolated Blood workspace (`caps: []` on core packages) with string interning, byte/UTF-16 line mapping, multi-span blame formatting, Twoslash inline test parsing, and the `bs` CLI skeleton.

- [x] Repository documentation, `AGENTS.md`, `blood-lint.json`, user guides, research bibliography, and reproducible corpus script (`tools/corpora.sh`).
- [x] Initialize `workspace.blood`, `pkg/common` (`caps: []`), and `app/bs` (`bs --help`, `bs --version`, `bs check`, `bs inspect` stubs).
- [x] Implement `AtomTable` (`AtomId(u32)`) with pre-seeded JS keywords/well-known property names, `Span`, and `Completeness` (`Exact | Truncated`).
- [x] Implement `LineMap` (byte offset ↔ 1-based line/UTF-8 col/UTF-16 col) and terminal/JSON multi-span `Diagnostic` blame renderer.
- [x] Build the Twoslash expectation parser (`// ^?`, `// @throws:`, `// @error:`, `// @warn:`, `// @no-error`) in `pkg/common` so every subsequent commit is fixture-tested.

**Phase 0 Exit Gate:** `blood check && blood lint && blood test && blood build` pass with zero warnings.

---

## Phase 1: Pure-Blood `oxc`-Style JS Parser, HTML `<script>` Scanner & Scope Binder (`pkg/syntax`)

Goal: Fast, zero-FFI, error-recovering ES2024 + HTML `<script>` frontend with global `AtomId` interning and integrated lexical scope / capture / TDZ analysis.

- [x] Fault-tolerant HTML `<script>` & `<script type="importmap">` scanner with exact `+ base_offset` span shifting (classic vs. `module` vs. external `src` vs. non-JS MIME skipping).
- [x] Fast byte/SIMD JS lexer: identifiers/keywords (`AtomId`), numeric/BigInt/string literals, comments + leading JSDoc span capture, and `had_line_terminator_before` ASI tracking.
- [x] Contextual lexing for template literals (with nested `${...}` depth stack) and regular-expression vs. division `/` disambiguation.
- [x] Pratt expression parser (precedence climbing, calls, member chains, trailing `obj.` `Atom.MISSING` LSP recovery, optional chaining `?.`, arrow functions, object/array literals, spread, assignments, update `++`/`--`).
- [x] Recursive-descent statement, declaration, & pattern parser (`let`/`const`/`var`, destructuring patterns & defaults, `if`/`switch`/`try`/`catch`/`finally`/`throw`, loops, `for..of`/`for..in`, `function`/`function*`/`async`, `class`/`extends`/getters/setters/static/private `#fields`, ESM `import`/`export`, ASI & synchronization error recovery).
- [x] Single-pass semantic binder: `ScopeId`, `SymbolId`, `var`/function hoisting, closure capture sets, `const`-reassignment flags, and Temporal Dead Zone (TDZ) use-before-init detection.
- [x] `pkg/verify` parser fuzz/property tests + real-world corpus sweep (`three.js`, `acorn`, `express`).

**Phase 1 Exit Gate:** Parses 100% of `three.js` (`src/` + `examples/`), `acorn`, and `express` with zero panics/traps, exact HTML host spans, and benchmarked MB/s throughput via `blood bench`.

---

## Phase 2: Interned `TypeArena`, Polar `Simple-sub` Solver & Pretty-Printer (`pkg/types`)

Goal: Cycle-safe, truncation-aware polar algebraic subtyping engine with clean, deterministic type display.

- [x] Implement `TypeArena` with hash-consed primitives & normalized literals (`LiteralStr(AtomId)`, `LiteralBool`, `LiteralNum(u64)` with canonical `NaN`), `Tuple`, `Array`, `Promise { value, rejection }`, sorted-slice `Object`, `Func` (`this_ty`, `params`, `rest`, `ret`, `throws`, `effects`, `contract`), `Union`, `Inter`, `Unknown`, `Dynamic`, `Never`, `Error`.
- [x] Implement coinductive `constrain(lhs, rhs)` polar subtyping solver with `(TypeId, TypeId)` cycle cache, provenance origins on lower bounds, and bounded recursion depth.
- [x] Implement level-based let-polymorphism (`TypeScheme`), value restriction, and call-site instantiation.
- [x] Implement `Completeness`-carrying (`Exact | Truncated`) iterative leaf collectors (`64`-leaf proof cap without silent truncation assumptions).
- [x] Implement polar variable coalescing, single-polarity variable elimination, `μT` recursive cycle folding, and deterministic pretty-printer + structural member collector.

**Phase 2 Exit Gate:** `pkg/verify` property tests prove termination on cyclic/Y-combinator graphs and zero cross-call-site type pollution.

---

## Phase 3: Intra-Procedural CFG + SSA Lowering & Unified 3-Valued Place Guard Algebra (`pkg/check`)

Goal: Lower JS functions into basic blocks with SSA values and explicit `PathGuardId`s, driving one unified 3-valued narrowing and branch-pruning engine.

- [x] Lower AST statements/expressions into arena CFG blocks (`BlockId`), dense local `SlotId`s, SSA `ValId`s, `phi` joins, and block `PathGuardId`s.
- [x] Wire baseline pure-JS inference (`wrap(x) => [x]`, higher-order closures, uncalled parameter upper bounds, destructuring, `DefaultParam` explicit-`undefined` semantics, sequential classic HTML `<script>` scope sharing).
- [x] Implement deferred dynamic operators: `+` (`Add` with exact literal folding + JS primitive coercion rules), numeric arithmetic folding, template literals, and computed indexing (`GetProp`).
- [x] Implement the unified 3-valued `PlaceGuard` algebra (`Truthy` with `NaN`/`0`/`-0`, `Nullish`, `Typeof`, strict-only `StrictEq*` vs. coercing `==`, `NumCmp`, `HasProp`, `IsArray`, `InstanceOf`, `Prop` chains, derived SSA boolean/ternary locals, and linear per-scrutinee grouped conjunctions).
- [x] Attach `PathGuardId` to both `ConditionalFlow` return merges **and** `TypeConflict` reachability checks (suppressing dead-branch diagnostics!).
- [x] Implement loop fixed-point iteration (`while`, `do..while`, `for`, `for..of`, `for..in`) with widening and update-expression (`i++`/`--i`) writeback.

**Phase 3 Exit Gate:** `wrap`, `add`, `format`, derived-boolean guards, 65-leaf truncated arrays, and wide 48-parameter `&&` guards infer accurately with zero Cartesian overflow and zero dead-branch false positives.

---

## Phase 4: `AllocId` Aliasing, Objects, Arrays, Tuples, Classes & `this`

Goal: Soundly model imperative JS mutations, container aliasing, prototypes, classes, and `this` binding.

- [x] Implement `AllocId` ownership & container-alias tracking: strong updates on uniquely owned local `{}`/`[]` builders (including nested paths & branch-initialized fields) transitioning automatically to weak updates on container/closure/argument escape.
- [x] Implement effect-preserving instantiation fallbacks (`WriteProp` / `ArrayPush` widen immediately if watcher budgets saturate—never dropped).
- [x] Model `Tuple` creation, indexed reads, destructuring, and decay to `Array` on length-mutating operations.
- [x] Model `this` as hidden parameter, detached method crash diagnostics, `const self = this` aliasing, and `this.method = function() {}` instance binding.
- [x] Implement ES6 `class` declarations/expressions, `extends`, `super(...)` (preserving constructor guard pruning!), getters/setters, `instanceof`, `new this.constructor(...)` polymorphic cloning, and ES5 `Fn.prototype.m = ...` / dynamic open prototypes.
- [x] Implement correlated union dispatch (`handlers[msg.kind](msg.val)`) and auto-inferred predicate functions (including `this.prop` arguments).

**Phase 4 Exit Gate:** Stepwise builders, container-aliased writes (`targets[0].f = ...`), detached `this`, `super({})` `in`-guards, and correlated dispatch pass all positive and negative corpus tests.

---

## Phase 5: Guarded Exception & Rejection Proving, Implicit Contracts, Capabilities & Runtime Crash Checks

Goal: Deliver `bs`'s flagship Blood-inspired verification capabilities on plain JavaScript.

- [x] Implement `ConditionalThrow` inference on `throw` statements and transitive calls, with 3-valued call-site guard pruning (`AlwaysFalse` → `never`, `AlwaysTrue` → guaranteed crash error, `Either` → potential `may throw` warning at entrypoints / `--strict-throws`).
- [x] Implement typed `catch (e)` binding from `try`-region throw rows, `instanceof` catch narrowing & re-throw exception subtraction, `finally` semantics, and dead/unreachable `catch` block warnings.
- [x] Implement `Promise<T, E>` rejection propagation across `async` functions, `await`, `Promise.resolve`/`reject`/`all`, `.then()`, `.catch()`, and floating rejecting Promise warnings.
- [x] Implement implicit `requires` (plain-JS assertion function caller narrowing + guaranteed-violation caller blame) and `ensures` return refinements.
- [x] Implement bottom-up `EffectBits` capability & purity inference (`Pure`, `Mutates*`, `DOM`, `Net`, `NodeHost`), preserving property narrowings across pure calls, warning on discarded pure call results & iterator-invalidating array mutations, and flagging cross-environment capability mismatches.
- [x] Implement guaranteed JS runtime crash checks: TDZ `ReferenceError`, `const` mutation `TypeError`, non-constructible `new` (arrow functions, `Symbol`, `BigInt`), invalid `"k" in prim` / `instanceof`, non-iterable `[...x]` / `for..of`, and `BigInt` mixed arithmetic crashes.
- [x] Wire `bs check [--strict-throws] [--format pretty|json]` and `bs inspect [--throws] [--effects]` end-to-end.

**Phase 5 Exit Gate:** Full single-file `TEST_CORPUS.md` passes with exact multi-span provenance blame for both value crashes and uncaught exceptions.

---

## Phase 6: Multi-File Workspaces, Builtins, Parallel SCC Checking & Benchmark Showdown (`pkg/workspace`)

Goal: Scale across real multi-hundred-file JS & HTML repositories with zero false positives and sub-frame incremental invalidation.

- [x] Implement `WorkspaceFs` service (`std.sys.Fs` live + `std.sys.MemFs` / overlays) and `.gitignore`-aware directory discovery (`pkg/walk`), handling relative and absolute CLI paths cleanly.
- [x] Implement spec-compliant ESM, CommonJS, `package.json` (`exports`/`imports`/`main`/`module`), HTML `<script src>`, and `<script type="importmap">` resolution.
- [x] Model core JS built-ins (`Object`, `Array`, `String`, `Number`, `Boolean`, `Symbol`, `BigInt`, `Math`, `JSON`, `Map`, `Set`, `WeakMap`, `WeakSet`, `Promise`, `RegExp`, `Date`, `Error`/`TypeError`/`RangeError`/`SyntaxError`/`URIError`/`ReferenceError`, `URL`, `URLSearchParams`, `structuredClone`, timers) with accurate polymorphic types, `throws` rows, and `EffectBits`.
- [x] Implement compacted `ModuleSummary` grafting with **per-export structural + throw + effect fingerprints** and **lazy `Dirty`/`MaybeDirty` early-cutoff** invalidation.
- [x] Implement Tarjan SCC dependency condensation and parallel bottom-up cold checking via `std.tasks.PoolTasks`.
- [x] Build `bs bench [--check]` covering the 500-file synthetic workspace and pinned `three.js` / `acorn` / `express` corpora (`./tools/corpora.sh`).

**Phase 6 Exit Gate:** **0 false-positive hard errors** on Three.js `src/` (beating the Rust starter's 7 false positives), faster cold check latency than Rust's `9.46s`, and `<50ms` open-tab re-checks on hub signature edits.

---

## Phase 7: Language Server (`pkg/lsp` — `bs lsp`)

Goal: Deliver a fast, complete IDE experience over `pkg/jsonrpc` for `.js` and `.html`.

- [x] Wire `pkg/lsp` over `pkg/jsonrpc` + stdio (`initialize`, `didOpen`, incremental `didChange`, `didSave`, `didClose`) with live diagnostics + throw/origin `relatedInformation`.
- [x] Implement zero-clone `<0.03ms` warm `hover` (displaying simplified types, signatures, `throws` rows, and JSDoc prose) and mode-aware `AnalyzeMode.DotCompletion` `completion` (structural fields + uncalled parameter upper bounds + workspace auto-imports).
- [x] Implement cross-file `definition`, `references`, `documentHighlight`, and safe cross-file `prepareRename` / `rename`.
- [x] Implement `signatureHelp`, non-noisy `inlayHint` (inferred return types + uncaught throws), `documentSymbol`, `workspace/symbol`, `foldingRange`, and `semanticTokens/full`.
- [x] Implement smart `codeAction`s: wrap throwing call in `try / catch`, guard nullable access with `?.`, auto-import symbol, remove unused imports / `source.organizeImports`, and generate JSDoc from inferred types.

**Phase 7 Exit Gate:** All interactive LSP benchmarks pass latency budgets on the 500-file synthetic workspace and Three.js (`src/` + `examples/`).

---

## Phase 8: Pragmatic `.d.ts` Ingestion & Dynamic-First JSDoc Hints

Goal: Bridge Web/DOM APIs, Node built-ins, `node_modules` packages, and opaque `JSON.parse`/`fetch` boundaries without compromising vanilla-JS polymorphism.

- [x] Extend `pkg/syntax` to parse `.d.ts` declarations and JSDoc `{TypeExpr}` payloads.
- [x] Lower `.d.ts` interfaces (with inheritance & merging), classes, generic schemes, overloads, enums, namespaces, and utility types into compacted `ModuleSummary` graphs (graceful `Dynamic` fallback for conditional/mapped/`infer` types).
- [x] Embed pre-compiled Web/DOM library declarations, resolve `package.json` `"types"` / `@types/*`, and load ambient workspace `.d.ts` files for HTML CDN scripts.
- [x] Implement boundary-only JSDoc hints (`@type`, `@typedef`, `@property`, `@param`, `@returns`, `@throws`, and parenthesized casts) refining `Dynamic`/`Unknown`/empty/DOM boundaries with zero false positives on vague or stale comments.

**Phase 8 Exit Gate:** Full Three.js `examples/` (622 HTML demos + importmaps + DOM APIs) and npm-consuming projects analyze cleanly with rich DOM completions and zero false-positive hard errors.

---

## Phase 9: 36-Chapter Differential Corpus & Interactive WebAssembly Tutorial (`corpus/`, `pkg/wasm`, `site/`)

Goal: Pair an exhaustive bottom-up `bs` ↔ `node` specification suite with a zero-dependency interactive GitHub Pages tutorial backed by `bs` compiled to WebAssembly.

- [x] Author 36 progressive specification chapters (`corpus/01_primitives_and_let` .. `36_html_scripts_and_dom`) across 7 tiers with differential `bs` Twoslash and Node/V8 runtime & crash verification (`blood test corpus`).
- [x] Implement synchronization-free sequential workspace checking & explanation (`pkg/workspace/engine_seq.blood`) and freestanding `wasm32-unknown-unknown --emit cdylib` C-ABI bridge (`pkg/wasm`).
- [x] Build static Svelte-tutorial-style CodeMirror 6 workbench (`site/`), curriculum generator (`tools/build_site.py`), 64-preset Wasm verifier (`tools/verify_site_wasm.mjs`), and GitHub Pages deployment workflow (`.github/workflows/pages.yml`).

**Phase 9 Exit Gate:** All 36 chapters, 65 interactive presets, and 455 live Twoslash annotations pass end-to-end through `site/wasm/bs.wasm` with `0` failures alongside passing `blood check && blood lint && blood test`.

---

## Phase 10: Authoritative JSDoc Type Contracts, Intrinsic Interval Producers & Epistemic Telemetry (Round 4)

Goal: Enforce explicit JSDoc annotations as developer-intent contracts across multi-file JS/HTML workspaces while expanding numeric interval proving and ratcheting 18-corpus precision.

- [x] Enforce authoritative JSDoc contracts (`@param`, `@returns` including missing/partial returns, `@type`, `@typedef`/`@property`, `@callback`, `@template` rigid Skolem body & call-site bound checks, `@this`, `@throws` including `@throws {never}`, `@overload`, `@enum`, `@readonly`, `@class`/`@extends`/`@implements`/`@abstract`, `@private`/`@protected`, `{unknown}`, and parenthesized casts) via post-fixpoint `CrashCheckKind.JsdocContract`.
- [x] Resolve cross-module `@typedef`, `@import`, and `{import("./mod.js").Type}` annotations with condensation-DAG cycle breaking for type-only/lazy-`require` edges, coinductive nominal grounding, and sequential HTML `<script>` `ScriptEnv` persistence.
- [x] Seed intrinsic numeric interval producers (`.length`, `Map`/`Set.size`, `TypedArray`/`ArrayBuffer.byteLength` & `.byteOffset`, `Math.abs`, `Math.max`/`Math.min`, `indexOf`/`lastIndexOf`/`findIndex`/`findLastIndex`/`search`, `x >>> k`, `x & mask`) with concrete leaf validation and cross-module `ModuleSummary` grafting.
- [x] Emit non-cascading Tier-2 `warning[guaranteed_nan]` diagnostics when non-`NaN` arithmetic or out-of-domain `Math.*` calls fold deterministically to `NaN`, and add LSP `textDocument/codeAction` quick-fixes for `jsdoc_throws_mismatch`.
- [x] Split `bs check --stats` `Unknown` telemetry into `expr_open_poly` vs `expr_unexplained_unknown`, and enforce 18-repository precision & wall-clock ratchets via `./tools/corpora.sh check [--quick]`.

**Phase 10 Exit Gate:** `18/18` repositories pass `./tools/corpora.sh check` (`14/18` at `0` non-JSDoc errors, `0` traps), `79/80` (`98.8%`, `0` false negatives) mutation recall passes `--check-floors`, `expr_unexplained_unknown == 0` on clean gates, and `553/553` tests pass.

---

## Phase 11: 5-Layer Differential V8 Soundness, Metamorphic & External Conformance Proof Suite (`docs/SOUNDNESS_VERIFICATION_PLAN.md`)

Goal: Prove `bs`'s abstract semantics, guard algebra, exception/rejection rows, incremental LSP engine, and JSDoc contract verifier against concrete Node/V8 execution, metamorphic program transformations, official TC39 `test262`, blind holdout repositories, and real historical OSS bug-fix commits.

- [x] **Layer 1 (`--verify-invariants` & Exhaustive V8 Guard Truth Table):** Enforce Proof-Set ↔ Pretty-Printer consistency, diagnostic dedup, `ModuleSummary` `CrashCheck`/span hygiene, diamond `ClassId` graft idempotence, and `EpistemicStats` sum identities (`pkg/check/verify_invariants.blood`), plus `5,040 / 5,040` (`100%`) Kleene guard soundness against concrete Node V8 across 32 JS runtime value classes (`tools/gen_v8_guard_truth_table.mjs`, `pkg/types/guard_v8_table_tests.blood`, 4-valued `GuardOutcome.AlwaysThrows`).
- [x] **Layer 2 (Differential V8 Runtime Soundness Fuzzer):** Build in-process `site/wasm/bs.wasm` + `node:vm` differential value-inhabitation (`V1`), dead-branch (`V2`), exception-row (`V3`), zero-FP (`V4`), and native `./bs` parity fuzzer with delta-debugging shrinker (`tools/fuzz_v8_soundness.mjs`) and close all uncovered soundness edge cases (`50,000 / 50,000` seeds passing, `0` counterexamples).
- [x] **Layer 3 (Metamorphic Soundness Law Fuzzer):** Verify `M1` JSDoc Non-Masking, `M2` 5-layout Module/CJS/Diamond/Cyclic/HTML-`<script>` Split Equivalence, and `M3` Dynamic Monotonicity & Call-Site Isolation across `5,000` seeds / `68,949` program variants (`tools/fuzz_metamorphic.mjs`, `0` violations).
- [x] **Layer 4 (Stateful Incremental LSP vs. Cold `bs check` Equivalence Fuzzer):** Verify `bs lsp` JSON-RPC edit sequences (`didOpen`, `didChange` body/signature/cycle, new files, `didClose` revert) bit-for-bit against cold `bs check --format=json` (`tools/fuzz_lsp_incremental.py`, `200 / 200` 25-step episodes, `0` divergences).
- [x] **Layer 5 (TC39 `test262`, 10-Repo Blind Holdout, 45-Case Historical Bugs, Epistemic Ratchets, Feature Ablations & `verify_all.sh`):** Ship `tools/test262_runner.py` (`54,111` files, `0` traps, `99.98%` positive ES2024 parse, `96.39%` positive runtime), 10 blind holdout corpora (`10/10` `PASS` at `0` non-JSDoc errors) + `max_unexplained_unknown` & `max_dynamic_pct` CI ratchets in `tools/corpora.sh`, 45 bi-directional historical OSS bug-fix pairs (`tools/historical_bugs.py`, `42/45` solved, `0` post-fix FPs), 4 feature-ablation flags + `tools/ablation_report.py`, and unified `./tools/verify_all.sh --fast` / `--full`.

**Phase 11 Exit Gate:** All 7 Exit Criteria of [`docs/SOUNDNESS_VERIFICATION_PLAN.md`](./SOUNDNESS_VERIFICATION_PLAN.md) §5 hold simultaneously on `HEAD` (`607/607` Blood tests, `5,040/5,040` V8 guard cells, `50,000/50,000` differential V8 seeds, `5,000/5,000` metamorphic seeds, `200/200` LSP episodes, `28/28` primary + holdout corpora, `80/80` mutation recall, `42/45` historical bugs with `0` post-fix FPs, and `test262 --check-floors` with `0` traps).
