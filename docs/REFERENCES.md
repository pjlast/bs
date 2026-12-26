# Research References, Attribution & Novel Extensions

`bs` builds on five decades of programming language theory, static analysis, and compiler engineering—while freely inventing new mechanisms whenever JavaScript's dynamic semantics outgrow existing literature.

**Attribution rule (`AGENTS.md` §1.9):** Whenever we adopt an idea from prior research or systems, we credit it here with a working DOI/URL and cite it in the implementing Blood file's `///` header. Whenever prior art falls short and we invent a new rule or depart from a paper, we document it in **§5 (Novel Extensions)** or **§6 (Departures & Lab Notes)**.

---

## 1. Type Systems & Polymorphic Inference

### Hindley–Milner Type Inference & Let-Polymorphism
- **Origin:** J. Roger Hindley (1969); Robin Milner (*A theory of type polymorphism in programming*, JCSS 1978); Luis Damas & Robin Milner (*Principal type-schemes for functional programs*, POPL 1982).
- **Links:**
  - Damas & Milner (POPL 1982): <https://doi.org/10.1145/582153.582176>
  - Wikipedia: <https://en.wikipedia.org/wiki/Hindley%E2%80%93Milner_type_system>
- **How `bs` uses it:** Level-based generalization (`TypeScheme`) and call-site instantiation so unannotated JS functions (`function wrap(x) { return [x]; }`) infer principal polymorphic schemes (`<T>(x: T) => T[]`) with full call-site isolation.

### Value Restriction for Imperative Polymorphism
- **Origin:** Andrew K. Wright (*Simple Imperative Polymorphism*, LISP and Symbolic Computation, 1995).
- **Links:**
  - Paper DOI: <https://doi.org/10.1007/BF01018828>
  - Wikipedia: <https://en.wikipedia.org/wiki/Value_restriction>
- **How `bs` uses it:** Only syntactic functions/closures (and pure combinator returns) generalize into polymorphic `TypeScheme`s; mutable object and array allocations (`{}`, `[]`) stay monomorphic at their allocation site (`AllocId`) so mutations update the real cell rather than fresh copies.

### Algebraic Subtyping (`MLsub`)
- **Origin:** Stephen Dolan (*Algebraic Subtyping*, PhD Thesis, University of Cambridge, 2017); Stephen Dolan & Alan Mycroft (*Polymorphism, Subtyping, and Type Inference in MLsub*, POPL 2017).
- **Links:**
  - POPL 2017 DOI: <https://doi.org/10.1145/3009837.3009882>
  - PhD Thesis: <https://www.cl.cam.ac.uk/~sd601/thesis.pdf>
- **How `bs` uses it:** Polar type lattice separating positive producer outputs (unions) from negative consumer requirements (intersections), enabling principal inference with structural subtyping without manual annotations.

### Simple-sub
- **Origin:** Lionel Parreaux (*The Simple Essence of Algebraic Subtyping: Principal Type Inference with Subtyping Made Easy*, ICFP 2020).
- **Links:**
  - ICFP 2020 DOI: <https://doi.org/10.1145/3409006>
  - Reference implementation: <https://github.com/LPTK/simple-sub>
- **How `bs` uses it:** Core `constrain(lhs, rhs)` polar subtyping algorithm, level extrusion, and polar variable coalescing/simplification before rendering human-readable types.

### Refinement & Singleton Literal Types
- **Origin:** Tim Freeman & Frank Pfenning (*Refinement Types for ML*, PLDI 1991); TypeScript singleton/literal types (Microsoft).
- **Links:**
  - Freeman & Pfenning (PLDI 1991): <https://doi.org/10.1145/113445.113468>
  - TypeScript Literal Types: <https://www.typescriptlang.org/docs/handbook/2/everyday-types.html#literal-types>
- **How `bs` uses it:** `LiteralStr(AtomId)`, `LiteralBool(bool)`, and `LiteralNum(u64)` refine their base primitive types (`4 <: number`, `number !<: 4`), driving discriminant union narrowing, constant folding, and decidable comparison/equality guards (`b === 0`, `len >= 4`).

### Equirecursive Types & Coinductive Subtyping
- **Origin:** Roberto M. Amadio & Luca Cardelli (*Subtyping Recursive Types*, TOPLAS 1993).
- **Links:**
  - TOPLAS 1993 DOI: <https://doi.org/10.1145/155183.155231>
  - Wikipedia: <https://en.wikipedia.org/wiki/Coinduction>
- **How `bs` uses it:** Coinductive `(TypeId, TypeId)` assumption caches during subtyping and `μT` folding during simplification so cyclic JS objects, linked lists, `this.constructor`, and structurally growing recursion always terminate.

---

## 2. Exception Analysis, Effect Systems & Contracts

### Type-Based Analysis of Uncaught Exceptions
- **Origin:** Xavier Leroy & François Pessaux (*Type-Based Analysis of Uncaught Exceptions*, POPL 1999 / TOPLAS 2000).
- **Links:**
  - POPL 1999 DOI: <https://doi.org/10.1145/292540.292561>
  - TOPLAS 2000 DOI: <https://doi.org/10.1145/349214.349230>
- **How `bs` uses it:** Foundation for inferring polymorphic exception rows alongside value types, tracking thrown exception constructors/payloads across higher-order calls, and subtracting handled variants across `try`/`catch`. (`bs` extends Leroy–Pessaux significantly with **3-valued call-site guard pruning**—see §5.1.)

### Polymorphic Type-and-Effect Systems & Algebraic Effects
- **Origin:** Jean-Pierre Talpin & Pierre Jouvelot (*The Type and Effect Discipline*, Information and Computation, 1994); Gordon Plotkin & Matija Pretnar (*Handlers of Algebraic Effects*, ESOP 2009).
- **Links:**
  - Talpin & Jouvelot (1994): <https://doi.org/10.1006/inco.1994.1046>
  - Plotkin & Pretnar (ESOP 2009): <https://doi.org/10.1007/978-3-642-00590-9_7>
- **How `bs` uses it:** Attaching latent effect summaries (`throws` rows + `EffectBits` capability/mutation masks) to function types so purity, ambient host dependencies (`DOM` vs. `NodeHost`), and exceptions propagate bottom-up polymorphically.

### Blood's Failure Rows (`fails`), Capability Rows (`needs`), Ownership & Contracts (`requires`/`ensures`)
- **Origin:** The Blood programming language (`v0.0.19`); Bertrand Meyer (*Applying "Design by Contract"*, IEEE Computer, 1992, <https://doi.org/10.1109/2.161279>).
- **How `bs` uses it:**
  1. Inspired our **inferred failure rows** (`throws`), dead-`catch` diagnostics (analogous to Blood's `unreachable_catch_arm`), and floating rejecting `Promise<T, E>` checks (analogous to Blood's linear `Task<T, E>`).
  2. Inspired **implicit `requires` / `ensures` contract extraction** from plain JS `if (!cond) throw ...` guard clauses (blaming callers on guaranteed violation and narrowing caller continuations).
  3. Inspired **capability inference** (`DOM`, `Net`, `NodeHost`, `Pure`) and preserving property narrowings across pure calls.
  4. Used directly in `bs`'s implementation via `caps: []` manifest isolation, zero-RC flat buffers, `@derive(std.SoA)`, and `@budget`.

---

## 3. Dynamic Language Verification & Flow Narrowing

### Success Typing (Erlang Dialyzer)
- **Origin:** Tobias Lindahl & Konstantinos Sagonas (*Practical Type Inference Based on Success Typings*, PPDP 2006).
- **Links:**
  - PPDP 2006 DOI: <https://doi.org/10.1145/1140335.1140356>
  - Dialyzer docs: <https://www.erlang.org/doc/apps/dialyzer/dialyzer.html>
- **How `bs` uses it:** Our golden diagnostic rule—Tier-1 Hard Errors are emitted **only** when a runtime crash or uncaught exception is provably guaranteed along a reachable path.

### Occurrence Typing
- **Origin:** Sam Tobin-Hochstadt & Matthias Felleisen (*The Design and Implementation of Typed Scheme*, POPL 2008; *Logical Types for Untyped Languages*, ICFP 2010).
- **Links:**
  - POPL 2008 DOI: <https://doi.org/10.1145/1328438.1328486>
  - ICFP 2010 DOI: <https://doi.org/10.1145/1863543.1863561>
- **How `bs` uses it:** Propositional control-flow refinement from runtime predicates (`typeof`, `instanceof`, `Array.isArray`, `"k" in o`, user-defined predicate & assertion functions) over lexical variables and property paths.

### Soft Typing & Abstract Interpretation
- **Origin:** Robert Cartwright & Mike Fagan (*Soft Typing*, PLDI 1991, <https://doi.org/10.1145/113445.113469>); Patrick Cousot & Radhia Cousot (*Abstract Interpretation: A Unified Lattice Model for Static Analysis of Programs by Construction or Approximation of Fixpoints*, POPL 1977, <https://doi.org/10.1145/512950.512973>).
- **How `bs` uses it:** Three-valued Kleene guard evaluation (`AlwaysTrue | AlwaysFalse | Either`), loop fixed-point iteration, and explicit widening/truncation lattices (`Completeness`).

### Control-Flow Analysis (`k`-CFA)
- **Origin:** Olin Shivers (*Control-Flow Analysis of Higher-Order Languages*, PhD Thesis, CMU, 1991, <https://en.wikipedia.org/wiki/Control-flow_analysis>).
- **How `bs` uses it:** Bounded call-site specialization budgets for higher-order callbacks before widening.

---

## 4. JavaScript Semantics & Scalable Compiler Engineering

### TAJS (Type Analyzer for JavaScript)
- **Origin:** Simon Holm Jensen, Anders Møller, & Peter Thiemann (*Type Analysis for JavaScript*, SAS 2009, <https://doi.org/10.1007/978-3-642-03237-0_17>; <https://www.brics.dk/TAJS/>).
- **How `bs` uses it:** Exact modeling of JS runtime semantics: primitive coercions (`ToBoolean`, `ToNumeric`, `+` string dominance, loose `==` vs. strict `===`), prototype chains, `this` binding, TDZ, and strong vs. weak object updates.

### Escape Analysis for Object-Oriented Languages
- **Origin:** Bruno Blanchet (*Escape Analysis for Object-Oriented Languages: Application to Java*, OOPSLA 1999, <https://doi.org/10.1145/320384.320386>).
- **How `bs` uses it:** Tracking `AllocId` escape and container-aliasing transitions so uniquely owned local object/array builders receive exact strong updates while escaped/aliased cells receive sound weak updates.

### Tern.js & Julia Call-Site Specialization
- **Origin:** Marijn Haverbeke (*Tern.js*, <https://ternjs.net/>); Jeff Bezanson et al. (*Julia: A Fresh Approach to Numerical Computing*, SIAM Review 2017, <https://doi.org/10.1137/141000671>).
- **How `bs` uses it:** Usage-driven structural shape inference for unannotated JS editors (Tern) and call-site operator specialization (`add(1, 2) -> 3` vs. `add("a", "b") -> "ab"`, Julia).

### Meta Flow ("Types-First") & Early-Cutoff Incremental Recomputation
- **Origin:** Flow Team at Meta (2020, <https://medium.com/flow-type/types-first-a-scalable-new-architecture-for-flow-3d8c7ba1d4eb>); incremental early-cutoff dependency verification (`salsa` / Adapton, Hammer et al., PLDI 2014, <https://doi.org/10.1145/2594291.2594324>).
- **How `bs` uses it:** Compacted per-module export summaries (achieving `Types-First` isolation *without* requiring manual annotations!) combined with **per-export fingerprints** and **lazy dirty-flag early-cutoff** propagation.

### SSA, Tarjan SCCs, & Oxc Arena Frontend Design
- **Origin:** Ron Cytron et al. (*Efficiently Computing Static Single Assignment Form and the Control Dependence Graph*, TOPLAS 1991, <https://doi.org/10.1145/115372.115320>); Robert Tarjan (*Depth-First Search and Linear Graph Algorithms*, SIAM J. Comput. 1972, <https://doi.org/10.1137/0201010>); Oxidation Compiler (*Oxc*, <https://oxc.rs/>).
- **How `bs` uses it:** Intra-procedural CFG/SSA lowering, Tarjan SCC condensation for parallel multi-file checking over cyclic JS imports, and `oxc`-inspired arena AST design in `pkg/syntax`.

### Property-Based, Differential & Metamorphic Compiler Verification
- **Origin:** Koen Claessen & John Hughes (*QuickCheck: A Lightweight Tool for Random Testing of Haskell Programs*, ICFP 2000, <https://doi.org/10.1145/351240.351266>); Xuejun Yang, Yang Chen, Eric Eide, & John Regehr (*Finding and Understanding Bugs in C Compilers* / Csmith, PLDI 2011, <https://doi.org/10.1145/1993498.1993532>); Tsong Yueh Chen et al. (*Metamorphic Testing: A Review of Challenges and Opportunities*, ACM Computing Surveys 2018, <https://doi.org/10.1145/3143561>); Ecma TC39 (*Test262: Official ECMAScript Conformance Test Suite*, <https://github.com/tc39/test262>).
- **How `bs` uses it:** Drives `bs`'s 5-layer soundness architecture (`docs/SOUNDNESS_VERIFICATION_PLAN.md`): exhaustive V8 concrete truth-table verification of `GuardNode` predicates, Csmith-style differential `bs.wasm` ↔ Node V8 abstract-interpretation value/deadness/exception inhabitation fuzzing with delta-debugging shrinking, metamorphic equivalence across JSDoc annotations and 5 module/HTML split topologies, stateful incremental LSP vs. cold batch equivalence fuzzing, and official TC39 `test262` conformance gates.

---

## 5. Novel / Project-Specific Extensions in `bs`

### 5.1 Call-Site-Pruned Guarded Exception & Rejection Rows (`ConditionalThrow`)
- **Why prior art wasn't enough:** Classic ML exception analysis (Leroy & Pessaux 1999) treats exception rows purely type-structurally: if `divide(a, b)` contains `if (b === 0) throw new RangeError()`, its signature unconditionally carries `throws RangeError` at *every* call site—producing noisy false alarms on `divide(10, 2)` or `if (x !== 0) divide(10, x)`. Conversely, TypeScript ignores `throw` completely.
- **Our invention:** Each thrown exception (and async `Promise<T, E>` rejection) is paired with the 3-valued `PlaceGuard` path condition of its throwing CFG block and cloned on polymorphic instantiation:
  - Guards evaluating to `AlwaysFalse` at a call site **prune the exception to `never`** (proving infallibility).
  - Guards evaluating to `AlwaysTrue` promote the exception to a **Guaranteed Throw** (emitting a Tier-1 Success-Typing Hard Error if uncaught).
  - Guards evaluating to `Either` remain a **Potential Throw** (`may throw E`), discharged if caught or guarded upstream and surfaced as a Tier-2 Warning only if escaping an entrypoint.

### 5.2 Path-Conditioned Success-Typing Conflicts
- **Why needed:** In constraint-based subtyping solvers, generating constraints eagerly across both arms of `if (a && b) return a.item.value; return 0;` records a latent conflict inside the `then` arm even when a caller invokes `pick({}, false)` where `ConditionalFlow` prunes the return value to `0` (`js-analyzer-starter` finding `A02`).
- **How it works:** Every `TypeConflict` carries the `PathGuardId` of the CFG block where the consumption occurred. At finish/instantiation time, any conflict whose `PathGuardId` evaluates to `AlwaysFalse` under the active call-site bounds is suppressed as dead code.

### 5.3 Unified 3-Valued Place Guard Algebra (With Derived SSA Correlation & Linear Conjunctions)
- **Why needed:** Maintaining separate intra-procedural narrowing facts and inter-procedural branch guards caused semantic drift (`NaN` truthiness, loose `==` coercion, dropped `this.prop` predicates, and Cartesian-product overflow on wide `&&` chains).
- **How it works:** A single `PlaceGuard` algebra operates on general `Place`s (`Local`, `This`, `Prop`, and `SsaVal` derived booleans/ternaries), respects exact ES coercion boundaries (strict-only primitive equality guards vs. `== null` nullish checks, `NaN !== NaN`), and evaluates multi-scrutinee conjunctions linearly per scrutinee group (`O(sum(leaves * guards))`).

### 5.4 `AllocId` Container-Aware Local Strong Updates
- **Why needed:** Variable-keyed strong updates fail when a fresh local object `last = { f: 1 }` is placed inside a local array `targets = [last]` and mutated via `targets[0].f = () => {}` (`js-analyzer-starter` finding `A01`).
- **How it works:** `bs` tracks abstract allocation sites (`AllocId`) and container-element alias edges (`AllocId(targets).elem -> AllocId(last)`). Strong updates apply only while an `AllocId` has single unaliased path visibility; writing through a container element propagates weak updates to all aliased element `AllocId`s.

### 5.5 Implicit `requires` & `ensures` Extraction From Plain JS Throw Guards
- **Why needed:** Vanilla JS developers write `assert(cond)` and `validate(x)` functions without TypeScript `: asserts x is T` annotations.
- **How it works:** By comparing the dominating `PlaceGuard`s of normal `return` blocks against unconditional `throw` blocks during CFG summarization, `bs` automatically synthesizes caller continuation narrowings (`requires`) and return value refinements (`ensures`) from plain JavaScript control flow.

### 5.6 Truncation-Complete `Completeness` Lattice & Effect-Preserving Summaries
- **Why needed:** Capping leaf traversals at 64 leaves or deferred queues at 2,048 entries without tracking completeness caused false branch exclusions and dropped `arr.push` mutations on large files.
- **How it works:** Every bounded solver query returns `(Result, Completeness)` (`Exact | Truncated`). `Truncated` inputs widen computed outputs with `Dynamic` and forbid branch-exclusion or missing-default proofs, while function mutation/throw effects are summarized compactly per function so budget exhaustion widens immediately rather than dropping effects.

### 5.7 Opaque-Boundary Default Initializers, `.d.ts` Lowering & Authoritative JSDoc Contracts (`CrashCheckKind.JsdocContract`)
- Retained and extended from `js-analyzer-starter`:
  - `DefaultParam` contributes a parameter's default initializer *only* when a concrete `undefined` lower bound is observed (never inventing nullish flows on `Unknown`/`Dynamic` arguments, and never polluting concrete `"hi"` calls with the default's type).
  - `.d.ts` declarations lower into compacted `ModuleSummary` graphs (with `Dynamic` fallback for Turing-complete TS conditional/mapped types), while explicit JSDoc annotations (`@param`, `@returns`, `@type`, `@typedef`/`@property`, `@callback`, `@template` rigid & bounded, `@this`, `@throws`, `@enum`, `@readonly`, `@class`/`@constructor`, `@extends`, `@implements`, `@abstract`, `@private`/`@protected`, `Record<K, V>` / `Object<K, V>` dictionaries, and `{unknown}` narrowing) are enforced as **authoritative static contracts** (`Severity.Error` on mismatch, pure coinductive assignability oracle in `pkg/types/jsdoc_contract.blood`).
  - **Dual Template + Body-Verification Instantiation:** Rather than eagerly stuffing `VarState.lower_bounds` in the exported `FuncType` template (which would collapse call-site specialization `doubleNum(6) -> number: 12` and trigger false `unreachable_code` warnings on defensive `typeof x !== "number"` runtime checks), `bs` attaches `VarState.jsdoc_param_hint` + `CrashCheckKind.JsdocContract` obligations to parameter/receiver/template variables (cloning across same-file and cross-module call sites) **and** performs a dedicated intra-procedural body-verification instantiation (`call_span = Span.empty(0)`) feeding declared `@param`, `@this`, and rigid `@template T` sentinels (`VarState.rigid_template_atom`). Uncalled bodies validate immediately against their JSDoc spec, `@returns {T}` isolates callers to `T` (exempting `@abstract` stubs and throw-only functions from missing-`return` errors), and valid polymorphic call sites keep exact literal specialization.

### 5.8 Path-Conditioned Variable Reassignment & `projected_from` Open-Producer Propagation
- **Why needed:** In idiomatic JS (`let includes = arrayIncludes; if (comparator) includes = arrayIncludesWith; includes(seen, val, comparator);` in Lodash, or `const cfg = providedConfig || {}; const { opts } = cfg;` in ESLint), two complementary issues arise under polar Simple-sub:
  1. Unconditional assignments inside guarded `if` branches leak branch-only closures into the mutable slot even at call sites where the guard is `AlwaysFalse` (`comparator === undefined`).
  2. Variables fed by both an unconstrained parameter `Var` and a concrete fallback (`null` or `{}`) only see the concrete fallback in `lower_bounds` because `v1 <: v2` records `v2` in `v1.upper_bounds`, not `v1` in `v2.lower_bounds`.
- **How it works:**
  - Assignments to mutable `Var` slots inside guarded branches emit `DeferredConstraint.ConditionalFlow { guards, then_ty: val_ty, else_ty: TYPE_NEVER, out: slot_ty }`, cloning cleanly across polymorphic call sites so dead-branch assignments are pruned when call-site guards evaluate to `AlwaysFalse`.
  - Every `VarState` tracks up to 4 `projected_from: Vec<VarId>` edges across `Var <: Var`, property reads, `GuardFilter`, and `ConditionalFlow` (including guard scrutinees), remapped during `instantiate` and `graft`. `Solver.has_unbound_source_var` treats only *root* empty variables (`lower_bounds.is_empty() && projected_from.is_empty()`) or `Unknown`/`Dynamic` as open producers—suppressing false positives on unconstrained callers while preserving full crash recall on concrete calls (`maybeInit(false)`, `getScopeNode(null)`).

### 5.9 Kleene-Implication-Filtered Refinement & Singleton-Sort Display (`format_rich_type`)
- **Why needed:** Standard TypeScript/Simple-sub pretty-printers face two user-experience blind spots on JavaScript:
  1. Displaying bare literal types (`5` or `"ok"`) obscures the underlying primitive sort (`number` vs `string`), while widening literals hides known runtime constants (`NaN`, `5`, `"hello"`).
  2. When a variable of infinite-domain sort (`number`, `string`, `object`, or an uncalled parameter `unknown`) is narrowed by relational or negative guards (`if (x > 5)`, `if (!Number.isNaN(x))`, `if (s)`, `if (u.age >= 18)`), structural leaf coalescing still prints bare `number` / `string` / `unknown`—hiding the exact invariants the solver has proven at that program point.
- **How it works (`pkg/types/pretty.blood` & `pkg/types/pretty_refine.blood`):**
  - User-facing inspection surfaces (`bs lsp` hover, `bs inspect`, `bs explain`, and live `// ^?` Twoslash annotations) pair primitive sorts with known singleton values (`number: 5`, `number: NaN`, `boolean: true`, `string: "hello"` at top level; `number(5)`, `string("hello")` inside compound types), while `format_type` remains pure TypeScript/JSDoc syntax for codegen and summary fingerprints.
  - `format_rich_type` walks bounded `GuardFilter` & affine/multiplicative `ProvenFacts` provenance chains (`<= 12` hops, cycle-guarded `Set<VarId>`, propagating `+`, `-`, `*`, `/`, and unary `-` with exact IEEE-754 `f64_next_up`/`f64_next_down` underflow checks), synthesizes narrowed base sorts and upstream negative structural upper bounds on uncalled parameters (`{ age: number } (u.age >= 18)`), promotes `!Number.isNaN(x) && !(x > 5)` to `x <= 5`, joins numeric intervals across `ConditionalFlow` branches, and suppresses every guard clause already semantically entailed by the displayed base leaves (`∀leaf ∈ BaseLeaves: eval_guard_on_leaf(leaf, g) == AlwaysTrue`).
  - Post-fixpoint `Solver.check_guard_contradiction` evaluates necessary branch conjuncts against `ProvenFacts` while ignoring caller-specific parameter lower bounds (`param_vars`), distinguishing guaranteed dead conditions (`AlwaysUnreachable` when `typeof x === "number"` or local literals hold) from untyped relational contradictions (`UnreachableForPrimitives`, noting that only a stateful `valueOf`/`Symbol.toPrimitive` object could enter the branch).

### 5.10 Intrinsic Interval Producers & Non-Cascading `guaranteed_nan` Folding
- **Why needed:** Many real-world numeric invariants in JavaScript originate from built-in producers (`arr.length + 1`, `map.size`, `buf.byteLength`, `Math.max(1, n)`, `x >>> 0`, `x & 0xff`, `str.indexOf(k) + 2`) rather than explicit `if (x >= 0)` branch guards. Complementarily, accidental `NaN` generation (`"hello" / 2`, `obj.missing + 1`, `Math.sqrt(-1)`) silently poisons downstream arithmetic at runtime.
- **How it works (`pkg/check/infer_expr.blood`, `pkg/types/guard.blood`, `pkg/check/phase5.blood`):**
  - `Solver.intrinsic_num_bounds` seeds `[lo, hi]` intervals on verified intrinsic producers (cloned across `Solver.instantiate` and grafted across `ModuleSummary`), while `resolve_direct_proven_facts_with_mode` validates all concrete lower-bound leaves against `[lo, hi]` before asserting the interval so mocked or overridden receivers (`{ length: -1 }`, `{ size: "big" }`) never fabricate unsound proofs. Dot-projected `.length` reads (`base <: { length: out }`) verify `base` across `GuardFilter(IsArray | Typeof("string"|"function"))`, JSDoc `@param` hints, and exhaustive concrete leaves.
  - `ctx.nan_checks` records arithmetic and `Math.*` domain expressions and evaluates post-fixpoint: a Tier-2 `warning[guaranteed_nan]` fires only when the output is exhaustively `NaN`, every operand has an exhaustive non-empty concrete leaf set (no open/empty `Var` branches or pre-assignment loop `undefined`), no operand is already exhaustively `NaN` (preventing cascading warnings on `(x / "a") + 1`), and explicit idioms (`0 / 0`, `Infinity - Infinity`, `NaN`) are absent.

### 5.11 5-Layer Differential V8, 4-Valued Guard Truth-Table, Metamorphic & Incremental-LSP Soundness Architecture
- **Why needed:** Zero errors on fixed real-world corpora cannot by itself distinguish sound precision from silent collapse to `Unknown`/`Dynamic` or subtle IEEE-754 / `OrdinaryToPrimitive` / `try-catch` unsoundness on unvisited control-flow combinations.
- **How it works (`pkg/check/verify_invariants.blood`, `pkg/types/guard_v8_table_tests.blood`, `tools/fuzz_v8_soundness.mjs`, `tools/fuzz_metamorphic.mjs`, `tools/fuzz_lsp_incremental.py`, `tools/ablation_report.py`):**
  1. *4-Valued Kleene-plus-Throw Guard Semantics (`GuardOutcome.AlwaysThrows`):* Concrete Node V8 execution across 32 runtime value classes × 140 `GuardNode`s (`5,040` cells) revealed that coercing predicates (`isNaN(1n)`, `Symbol() < 5`) neither enter the `then` branch nor enter the `else` branch—they throw `TypeError` synchronously! Extending `GuardOutcome` to `{ AlwaysTrue, AlwaysFalse, Either, AlwaysThrows }` (with `can_pass() == false`, `can_reject() == false`, `negate(AlwaysThrows) == AlwaysThrows`, and short-circuiting Kleene `and`/`or`) makes both branches provably non-passing without fabricating false negation facts.
  2. *In-Process Wasm ↔ V8 Abstract-Interpretation Oracle:* `tools/fuzz_v8_soundness.mjs` executes generated multi-function JS programs inside `node:vm` while querying `site/wasm/bs.wasm` (cross-checked against native `./bs`) to verify value inhabitation `v ∈ γ(T)` (including comma-joined IEEE-754 `!(x > k)` `NaN`-honest refinement clauses), `unreachable_code` non-execution, `throws` row completeness on `Dynamic`-free runs, and zero Tier-1 FPs on non-throwing runs.
  3. *Metamorphic, Incremental-LSP & Non-Collapse Proofs:* `fuzz_metamorphic.mjs` proves JSDoc annotations never mask V8 crashes (`M1`), 5-way ESM/CommonJS/Diamond/Cyclic/HTML-`<script>` splits preserve contracts (`M2`), and `Dynamic` widening / call-site specialization remain monotone and isolated (`M3`); `fuzz_lsp_incremental.py` proves `bs lsp` early-cutoff state transitions match cold `bs check` bit-for-bit; and `corpora.sh` + `ablation_report.py` enforce `max_unexplained_unknown` / `max_dynamic_pct` ceilings while measuring each architectural pillar's exact precision and recall contribution.

---

## 6. Departures & Living Lab Notes

*(Use this section across future iterations to record whenever an established algorithm or design assumption did not work well in practice and what we replaced it with.)*

- **Departure 001 — Dropping Direct AST Environment Cloning in Favor of Arena CFG + Path Predicates:**
  In `js-analyzer-starter`, AST-level `HashMap<SymbolId, BindingEntry>` cloning got early phases working quickly, but later required complex retrofits for early-return guard clauses, `&&` chains, loop widening, and still left pruned-branch diagnostics (`A02`) and ternary-derived local guards (`WebGLClipping.js`) broken. In `bs`, we build the lightweight arena CFG + SSA + `PathGuardId` layer right after parsing (Phase 3) before layering object mutation and exception analysis on top.
- **Departure 002 — Dropping Eager Transitive Summary Eviction in Favor of Lazy Dirty-Flag Early Cutoff:**
  Whole-file summary eviction in `js-analyzer-starter` caused a `5.49s` re-check stall across 455 transitive dependents when adding an export to Three.js `Vector3.js`. `bs` pairs per-export fingerprints with lazy `Dirty` / `MaybeDirty` verification so intermediate modules whose own exported signatures remain unchanged halt invalidation immediately without needing a heavyweight `salsa` framework.
- **Departure 003 — Non-Extruding Per-`new` Prototype Method Instantiation (`Simple-sub` §3.3):**
  Attaching polymorphic ES6 class methods (quantified at `decl_level + 1`) onto a fresh `new Cls(...)` allocation *before* constraining the constructor's `this` parameter caused Simple-sub level extrusion to mutate the prototype's quantified `this` variable in place, leaking types across `new ValBox("hi")` and `new ValBox(42)`. Separating constructor field allocation/constraint from post-constructor prototype method instantiation preserves full per-`new` call-site isolation.
- **Departure 004 — Bounded DNF Disjunctive Throw Guards & Cross-Solver Deferred Subgraph Compaction:**
  Real-world guard clauses frequently combine distinct parameters with `||` (`if (typeof a !== "number" || typeof b !== "number") throw new TypeError(...)`). Extending throw guards from single conjunctions to bounded (`<= 8`-clause) DNF disjunctions—and grafting `GuardNode`s, `PathGuardId`s, `DnfRange`s, and transitively reachable `DeferredConstraint`s across per-file `PoolTasks` `Solver`s during `ModuleSummary` compaction—preserves call-site exception and `super({})` pruning across module boundaries.
- **Departure 005 — Called-vs-Uncalled JS `[[Get]]` Success Typing & Dynamic `WriteProp` Object Opening:**
  In ECMAScript, reading an unknown property on a non-nullish primitive or object (`if (stackTrace && stackTrace.isStackTrace)`, `if (x.isVector3)`) evaluates to `undefined` without throwing; a `TypeError` occurs only when the receiver itself is `null`/`undefined` or when the missing property is *called* as a method (`(123).toUpperCase()`). Modeling uncalled missing primitive/closed-object reads as `undefined` (and returning `AlwaysFalse` for `GuardNode.Prop` on `null`/`undefined`), dynamically opening closed `{}` allocations when `WriteProp` adds new properties (`const data = {}; data.mat = new Matrix4()`), and retaining `TYPE_DYNAMIC` in `Var.lower_bounds` eliminated >2,600 false positives on `three.js/src`.
- **Departure 006 — Pretty-Printer DAG Node Budget & Recursive Literal Subsumption (Caught by `pkg/verify`):**
  Applying the untyped Y-combinator (`const Y = f => (x => x(x))(x => f(y => x(x)(y))); fac(5);`) created a cyclic `VarId` DAG whose polar coalescing re-expanded shared non-active subtrees exponentially within `MAX_PRETTY_DEPTH = 48`. Adding `MAX_PRETTY_NODES = 2_048`, a `4 KB` `render_dnode` cap, and `TYPE_NUMBER`/`TYPE_STRING` primitive subsumption on recursive literal bounds guarantees sub-millisecond termination on arbitrary higher-order fixpoints.
- **Departure 007 — Separating Unannotated Structural Assignability (`IncompatibleTypes`) from Tier-1 Runtime Crashes & Authoritative JSDoc Contracts:**
  On unannotated real-world JavaScript corpora (`webpack/lib`, `three-full/examples`, `eslint/lib`), ~280+ Tier-1 false positives originated from `ConflictReason.IncompatibleTypes` firing on valid unannotated JS patterns—mutable reassignments (`let x = {}; x = undefined;`), coercing DOM setters (`el.textContent = 1`), and literal-vs-literal reassignments—where JavaScript never throws at runtime. `Solver.constrain_with_origin` continues to record `.IncompatibleTypes` internally (preserving solver-level invariants and tests), while `conflicts_to_diagnostics` in `pkg/check/infer.blood` enforces Erlang Dialyzer's Success Typing law (`AGENTS.md` §1.5) for unannotated JS by emitting Tier-1 Hard Errors exclusively for provable runtime crashes (`.InvalidPropertyAccess`, `.NotCallable`, `.NotConstructible`, `.NotIterable`, `.InvalidInTarget`, and Phase 5 checks/guaranteed throws), and explicit JSDoc annotations are verified separately via post-fixpoint `CrashCheckKind.JsdocContract` obligations (`pkg/types/jsdoc_contract.blood`).
- **Departure 008 — Closure-Captured `AllocId` Escape & Deferred Outer-Object Property Reads:**
  In JavaScript, function bodies do not execute at declaration time; module initialization commonly finishes attaching properties and methods after earlier functions close over an outer singleton object (`const webidl = {}; webidl.converters.u = () => webidl.attributes; webidl.attributes = ...;`, `const SubData = { _mesh: null }; function read() { return SubData._mesh.getFaces(); } function init(m) { SubData._mesh = m; }`). Whenever a nested function (`ctx.level > cell.level`) reads or writes an outer `AllocId`, `pkg/check` transitions that allocation to `AliasedOrEscaped` so readers and writers share its mutable `cell_ty`. Missing property reads on outer `AllocKind.ObjectLit` allocations (excluding `ArrayLit` and `ClassInstance`, whose methods live on prototypes) are deferred in `PendingAllocRead` at `cell.level` and resolved right before `flush_pending_call_flows()`, distinguishing forward-attached properties from genuinely missing ones.
- **Departure 009 — Open Row-Polymorphic `ClassInstance` vs. Exact `#private` Resolution & Typed Exception Sinks (`is_throw_var`):**
  Closing public ES6 `ClassInstance` allocations (`open: false`) breaks two ubiquitous real-world JS patterns: Three.js's 1,751 nominal flag downcasts (`.isMesh`/`.isFoo`) and `@abstract` base-class overrides (`Curve.getPoint()` calling `this.getPoint(0).clone()` where the base method only warns). `bs` therefore keeps public `ClassInstance`s `open: true` with row-polymorphic `m_this`, while giving ECMAScript `#private` fields exact, class-scoped resolution along `field_alloc` → `init_field_alloc` → `proto_alloc`. Complementarily, exception-row variables are distinguished via `VarState.is_throw_var` (`fresh_throw_var`): empty throw sinks collapse to `TYPE_NEVER` (instead of acting as open polymorphic inputs) and remain `TYPE_NEVER` under 2-hop truncation (`in_exception_pos`), eliminating phantom `may_throw` / `unreachable_catch` noise without sacrificing soundness.
- **Departure 010 — Append-Only `TypeArena` Extension Side-Tables, Lazy Method-Bag Instantiation, Bounded Cyclic SCC Fixed-Points, & Guard-Provenance Numeric Entailment:**
  External audit across `047ce35..210cc32` exposed four subtle failure modes when scaling polar Simple-sub to large CommonJS/ESM corpora:
  1. *In-place `TypeArena.types[idx]` mutation corrupted structural hash-consing (`TypeArena.intern_map`):* Dynamically attaching properties via `WriteProp` onto closed `.Object` nodes previously mutated `TypeData.Object` in place, aliasing unrelated `{}` literals. `TypeArena.types` is now compiler-enforced append-only (`priv types: Vec<TypeData>`); dynamic property additions and concrete prototype-method instance overrides record into side-tables (`VarState.ext_props`, `TypeArena.obj_ext_props`, `opened_objects`) paired with shallow return-object cloning in `Solver.instantiate`.
  2. *Eager method-bag `this` extrusion & recursive `.Var` instantiation/grafting caused a 362K-truncation cliff on `axios + undici + eslint`:* Unwrapping `.Object` method bags to `.Mono` while sanitizing unused/non-projected sibling methods in `caller_this`, short-circuiting monomorphic/DAG instantiation and cached `constrain` pairs before budget checks, and replacing recursive `.Var` walks in `Solver.instantiate` and `ModuleSummary` grafting with iterative queues reduced `axios + undici + eslint` truncations by **99.73%** (`362,914 → 991`, `instantiate_depth = 0`) and drove real-repo mutation recall to **`80/80` (`100.0%`)**.
  3. *Cyclic ESM/CJS module SCCs:* Single-pass Tarjan wave scheduling treated mutual intra-SCC imports (`acorn`, `express`, `corpus/32..33`) as `UnresolvedImport` (`TYPE_DYNAMIC`). `Engine` now runs bounded (`MAX_SCC_ITERS = 4`, `<= 32` files, `<= 512 KB`) cyclic SCC fixed-point iteration seeded with `fresh_flow_var` (`Never`) and guard-operator-complete export fingerprints (`dynamic_blind` on `acorn + express` dropped `69.8% → 15.7%`), falling back cleanly to single-pass `TYPE_DYNAMIC` on multi-megabyte monolithic CJS mega-cycles (`webpack/lib`).
  4. *Infinite-domain numeric guard entailment:* Call-site throw pruning (`if (x === 0) throw RangeError` called under `if (x > 0) divide(10, x)`) cannot enumerate infinite `number` leaves; tracing up to 8 `GuardFilter` provenance hops (`eval_guard_via_provenance`) discharges `NumCmp` / `StrictEqNum(0)` / `Truthy` interval entailment directly without a heavy SMT solver.
- **Departure 011 — Cross-Module JSDoc Snowball Stripping, Condensation-DAG Type-Only Cycle Breaking, Coinductive Nominal Grounding, & `level = 0` Body Verification (`AUDIT_FEEDBACK_4.md`):**
  Turning JSDoc from boundary hints into authoritative static contracts across 18 real-world repositories initially triggered `6,292` errors and severe allocation/latency spikes on `three.js/src/nodes` and `webpack/lib`. Five structural mechanisms resolved them cleanly:
  1. *Summary `CrashCheck` stripping:* Grafting non-watched `CrashCheckKind.JsdocContract` obligations into `ModuleSummary` caused a `135x` transitive snowball across hub modules; `ModuleSummary` now strips internal body contracts and retains only direct exported callee parameter/receiver/template contracts, scoping `call_span` stamping strictly to `direct_callee_vars`.
  2. *Condensation-DAG type-only & lazy-`require` cycle breaking (`build_acyclic_dep_edges`):* JSDoc `@import` / `{import("./Peer.js").Peer}` annotations and function-interior CommonJS `require(...)` calls create mutual cycles between class modules (`Node <-> NodeBuilder`, `Compilation <-> NormalModule`). Scheduling value edges first and dropping back-edges that would merge Tarjan SCCs resolves nominal `ClassId`s in topological order instead of collapsing cyclic imports to `Dynamic`.
  3. *Coinductive `TypeId` memoization & depth-1 nominal collapse:* Mutual class hierarchies (`80+` methods referencing sibling classes) expanded exponentially during JSDoc grounding; memoizing `TypeId -> TypeId` and collapsing nested `class_id: .Some(cid)` references at `depth >= 1` to `nominal_class_type(cid)` (plus pruning unused `this` from `instantiate_for_body_verify`) keeps JSDoc contract graphs linear.
  4. *`level = 0` `BodyVerify` isolation & post-remapping deferred execution:* Minting one-shot `instantiate_for_body_verify` variables at `level = 0` prevents enclosing factory functions (`87K`-line `createNodePrinter`) from re-cloning 2,500 inner body-verify subgraphs, while deferring execution of cloned `DeferredConstraint`s in `Solver.instantiate` until after sibling `deferred_refs`, `via_var`, `projected_from`, and `ub_guards` are wired prevents order-dependent false `may_throw` leaks.
  5. *Active `.Prop`-guard symbol tracking & guaranteed-`null` `@returns` preservation:* Tracking active `.Prop`-narrowed bindings in `ctx.prop_guarded_syms` eliminated `490M` global `sym_types` scans across impure calls in `syntax-printer.js` (`26.9s → 4.7s`), while refusing to mask exhaustively-`null` function bodies behind JSDoc-3 nullable nominal `@returns {ClassName}` overrides preserved `100%` `M4_return_null_pollution` recall (`79/80` overall, `0` false negatives).
- **Departure 012 — Non-Masking `@returns` Contracts, Uninterned `!T` Non-Nullability, `NaN`-Aware `NegCmp` Intervals (`Math.max`/`min`/`abs`), & Bounded `@template` Skolem Delegation (`AUDIT_FEEDBACK_5.md`):**
  Adversarial V8 differential checks and exact `/^error(\[|:)/` corpus accounting surfaced four subtle interactions between JSDoc-3 nullability, IEEE-754 `NaN` propagation, and bounded polymorphism:
  1. *Findler–Felleisen non-masking `@returns` contracts & uninterned `!T`:* Treating `return null` as an exempt sentinel (`is_sentinel_null_ret`) or overriding caller return types when a callee violates its own `@returns` annotation masked guaranteed `null` dereferences (`getLabel(true).toUpperCase()`, `findUser(true).name`) and cascaded stale `@returns` annotations into fake caller runtime errors (`eslint` `no-trailing-spaces.js`, `padded-blocks.js` `9 → 0`). `bs` now validates every value `return` against `@returns`, keeps `T | undefined` strictly distinct from `null`, allocates uninterned non-nullable `!T` rows in `TypeArena.non_nullable_jsdoc_types` (avoiding hash-cons aliasing with JSDoc-3 nullable `User`), and preserves path-sensitive `ConditionalFlow` / inferred return types whenever `null` is returned or `@returns` is violated.
  2. *`NaN`-observing `IntrinsicNumBounds { lo, hi, may_be_nan }` & `.NumericOp` `Math.{abs,max,min}`:* Seeding unconditional `not_nan` intervals on `Math.max(0, x)` falsely pruned reachable `if (Number.isNaN(m))` branches when `x` was `undefined` or `"hello"`. Modeling `.MathAbs`/`.MathMax`/`.MathMin` in `DeferredConstraint.NumericOp` and recording `NegCmp` (`!(v < lo)`) instead of `not_nan` unless all operands satisfy `is_proven_non_nan_number` catches `clampNonNeg(undefined)` as a guaranteed `TypeError` (`0` false `unreachable_code` warnings) while still proving `Math.max(1, x) === 0` and `(Math.abs(x) + 1) === 0` impossible (`=== 0` is `false` for both `>= 1` and `NaN` in IEEE-754).
  3. *Bounded `@template {Bound} T` Skolem delegation & value-identifier `@typedef`:* Delegating bounded rigid Skolem callability/iterability/constructibility to `Bound` and resolving lexical/imported value bindings as implicit `typeof` in JSDoc `.TypeRef`/`.TypeQuery` drove `prettier/src` to **`0` non-JSDoc errors** across all 587 files.
  4. *L1i Monolith Outlining (`infer_func.blood`, `infer_call.blood`) & `O(1)` `TypeArena` Indexes:* Indexing `TypeArena` classes/member-metadata/extension-props in `O(1)` and splitting `infer_stmt`/`infer_expr` (`52 KB` + `50 KB`) into L1i-resident dispatchers brought every compiled function in `bs` below `32 KB` and raised real-repo mutation recall to **`80/80` (`100.0%`)**.
- **Departure 013 — `upper_bound_caught` Exception-Contour Subtyping, Polymorphic `in_bounds_str_outs` Proof Propagation, Post-Fixpoint `ToPrimitiveCoercion`, & `via_var`-Preserving Cycle-Cache Joins (`docs/SOUNDNESS_VERIFICATION_PLAN.md`):**
  Running `50,000` differential V8 seeds, `5,000` metamorphic splits, `10` blind holdout repositories, and `54,111` official TC39 `test262` files surfaced four deep solver interactions that no fixed corpus test had previously exercised:
  1. *`try/catch`-scoped upper bounds (`Solver.upper_bound_caught`):* When an uncalled hoisted function or polymorphic parameter `x` is dereferenced inside `try { return x.foo(); } catch (e) {}`, constraining `null <: x` at a later call site outside `try/catch` ran `Solver.constrain` with `in_try_catch_depth == 0`, recording an uncaught Tier-1 `InvalidPropertyAccess` instead of routing `TypeError` into the `try` block's `catch (e)` variable! Recording `try_throws_var` per `(VarId, ub)` upper-bound edge (`has_caught_ub` + `upper_bound_caught`, cloned in `instantiate` and `caught_crash_list`) routes deferred `TypeError`s into `catch (e)` regardless of when or where lower bounds arrive.
  2. *Polymorphic ECMA-262 §10.4.3.5 `in_bounds_str_outs` propagation:* Guarded string indexing (`if (s.length > 0) return s[0]`, `for (let i = 0; i < s.length; i++) s[i]`, `if (i < s.length)` where `i` is a verified `.length`) returns `string` rather than `string | undefined`, but `Solver.in_bounds_str_outs` was previously checked only at declaration time and lost across `Solver.instantiate` and `ModuleSummary` grafting. Remapping `in_bounds_str_outs` across both instantiation and cross-module summary grafting eliminated `acorn-walk` and `minimist` holdout false positives from first principles.
  3. *Post-fixpoint `ToPrimitiveCoercion` obligations:* Objects with throwing `valueOf()` / `toString()` methods (`{ valueOf() { throw new RangeError("vo"); } }`) passed into polymorphic arithmetic/relational operators (`a - b`, `a < b`, `+a`, `` `${a}` ``) previously escaped `throws` rows when typed as `Var` at function definition time. Recording `DeferredConstraint.ToPrimitiveCoercion` as a non-watched post-fixpoint obligation (`is_post_fixpoint`, excluded from `MAX_DEFERRED_CONSTRAINTS` watcher slots while keeping `fn_throws_var` live via `ctx.fn_has_toprimitive_coercion`) catches all custom `OrdinaryToPrimitive` exceptions across polymorphic calls without inflating `deferred_cap` on 766-file Three.js math modules.
  4. *`Solver.cache` `via_var` shadowing on literal-join paths:* When `(Math.sqrt(undefined) || 0)` joined a truthy `GuardFilter` `TYPE_NUMBER` (`via_var: .Some(truthy_v)`, carrying `!== 0, !NaN`) with `LiteralNum(0)` or an unguarded `TYPE_NUMBER` hit in `Solver.cache`, early cycle-cache/primitive-subsumption returns left `via_var` pointing solely at `truthy_v`, causing `format_rich_type` to claim `0` satisfied `!== 0`. Clearing `via_var` in place on independent non-`Var` cycle-cache arrivals (`TypeArena.clear_existing_lower_bound_via_if_needed`) and retaining up to 4 literal bounds alongside a `via_var` primitive preserves exact interval/NaN display soundness without `LiteralNum` fan-out.
