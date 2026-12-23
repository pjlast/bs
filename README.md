# `bs`

A fast, dynamic-first static analyzer, polymorphic type and exception inferencer, CI verifier, and Language Server (LSP) for **plain JavaScript**—including `.js`/`.mjs`/`.cjs` modules and **inline `<script>` tags inside `.html` files**—written in [Blood](https://github.com/anomalyco/blood).

---

## Why `bs` Exists

JavaScript developers today are pushed into an all-or-nothing trade-off:

1. **Adopt TypeScript (or heavy JSDoc ceremony)** and fight a static type system that rejects valid dynamic idioms (stepwise object builders, polymorphic `+`, correlated lookup tables), requires manual annotations everywhere, and still **completely ignores uncaught exceptions**.
2. **Write vanilla JavaScript** and get an editor/checker experience (`tsc --checkJs`) that surrenders to `any` the moment an unannotated parameter, empty array, detached method, or runtime assertion helper appears.

`bs` takes a third path: **lean into JavaScript's dynamic semantics and prove real vanilla JavaScript right—or prove where it will crash.**

### 1. Polymorphic Inference Without a Single Annotation

```js
function wrap(x) {
  return [x];
}

const words = wrap("hello"); // string[]
const counts = wrap(42);     // 42[] (or number[] when widened)

function add(a, b) {
  return a + b;
}

const sum = add(1, 2);       // 3 (number)
const label = add("v", 1);   // "v1" (string)
```

### 2. Backward Shape Inference on Uncalled Functions

```js
export function greet(user) {
  return user.name.toUpperCase();
}
// Even with zero callers yet, `bs` infers:
//   user: { name: { toUpperCase: () => string } }

greet({ name: 123 });
//            ^^^ error: property `toUpperCase` does not exist on `123`
```

### 3. Call-Site-Aware Exception & Rejection Proving

TypeScript does not track what a function can throw. `bs` infers **guarded exception rows** directly from function bodies and evaluates those guards at each call site:

```js
function divide(a, b) {
  if (typeof a !== "number" || typeof b !== "number") {
    throw new TypeError("expected numbers");
  }
  if (b === 0) {
    throw new RangeError("division by zero");
  }
  return a / b;
}

// 1. Provably safe call site — both throw guards are provably false!
const ok = divide(10, 2);        // number (throws: never)

// 2. Provably crashing call site — `b === 0` is guaranteed true!
const boom = divide(10, 0);      // error: uncaught `RangeError` guaranteed to be thrown

// 3. Data-dependent call site — `TypeError` pruned, `RangeError` still possible:
const ratio = divide(10, input); // number (warning at entrypoint: may throw `RangeError`)

// Guarding or catching discharges the warning automatically:
if (input !== 0) {
  const safe = divide(10, input); // number (throws: never!)
}
```

### 4. Plain-JS Assertions & Stepwise Builders Work Naturally

```js
function assertNonNull(val, msg) {
  if (val == null) throw new Error(msg);
}

function buildConfig(rawHost) {
  assertNonNull(rawHost, "missing host");
  // `rawHost` is automatically narrowed to non-nullish here — no TS `asserts` syntax!

  const cfg = {};
  cfg.host = rawHost.trim();
  cfg.port = 8080;
  return cfg; // { host: string, port: 8080 }
}
```

---

## Core Design Principles

1. **No `any` Surrender:** Unannotated parameters get polar polymorphic type variables (`Simple-sub`), not `any`. Unknown runtime inputs (`Unknown`), opaque dynamic boundaries (`Dynamic` from `eval`/`Proxy`/`JSON.parse`), unreachable flow (`Never`), and recovered syntax errors (`Error`) are kept strictly distinct.
2. **Success Typing (Zero False-Positive Hard Errors):** Inspired by Erlang's Dialyzer, `bs` emits a **hard error** *only* when a runtime failure or uncaught throw is provably guaranteed along a reachable execution path. Potential uncaught exceptions and suspicious pure-result discards live in a clean, configurable warning tier.
3. **Guarded Exceptions, Rejections, Contracts & Capabilities:** Borrows lessons directly from the Blood language (`fails`, `needs`, `requires`/`ensures`, ownership/aliasing) and applies them to **unannotated vanilla JS**: call-site-pruned `throws` rows, typed `catch (e)` parameters, `Promise<T, E>` rejection tracking, implicit precondition narrowing, and inferred function purity/capabilities.
4. **First-Class HTML `<script>` Support:** Analyzes inline `<script>` tags in `.html`/`.htm` files directly—sharing document scope across classic `<script>` blocks, isolating `<script type="module">`, honoring `<script type="importmap">`, and mapping every hover and diagnostic span to exact `.html` line and column coordinates.
5. **Pure-Blood Single Binary for CI and Editors:** Built in Blood with zero C FFI dependencies, compiler-enforced I/O isolation (`caps: []` on the parser and inference core), global `AtomId(u32)` interning, flat arena tables, and parallel multi-file checking:
   - `bs check [--strict-throws] [--format pretty|json] <paths...>` — CI & CLI verifier.
   - `bs inspect [--throws] [--effects] <file>` — Explore inferred types, exception rows, and effects.
   - `bs lsp` — Full stdio Language Server for VS Code, Neovim, Helix, Zed, and Emacs.

---

## Quick Comparison: `bs` vs. TypeScript (`checkJs`) vs. ESLint

| Capability on Plain Unannotated `.js` / `.html` | `bs` | `tsc --checkJs` | ESLint |
| :--- | :---: | :---: | :---: |
| Polymorphic inference without JSDoc (`wrap(x) => [x]`) | **Yes** | Collapses to `any[]` | No |
| Shape inference & checking on uncalled function parameters | **Yes** | Collapses to `any` | No |
| Call-site-pruned exception inference (`throws` / dead `catch`) | **Yes** | No | No |
| Typed `catch (e)` inferred from `try` block throws | **Yes** | Always `unknown`/`any` | No |
| Stepwise local object builders (`const o = {}; o.x = 1;`) | **Yes** | Error or `any` | N/A |
| Correlated union dispatch (`handlers[msg.kind](msg.val)`) | **Yes** | Rejected (`never`) | No |
| Plain-JS assertion narrowing (`assert(x)` without `: asserts x`) | **Yes** | Rejected without TS syntax | No |
| Detached method `this` crash detection (`const f = obj.m; f()`) | **Yes** | Missed by default | Partial (needs TS types) |
| Inline `.html` `<script>` & `<script type="importmap">` analysis | **Yes** | Ignored | Needs plugin (no types) |
| Consumes `.d.ts` & JSDoc hints without punishing stale docs | **Yes** | Rigid | No |

For concrete side-by-side code examples (and an honest look at where TypeScript is still the better tool), read **[`docs/VS_TYPESCRIPT.md`](./docs/VS_TYPESCRIPT.md)**.

---

## Documentation Map

### For Users
| Document | What You'll Learn |
| :--- | :--- |
| **[`docs/USER_GUIDE.md`](./docs/USER_GUIDE.md)** | Complete guide to how `bs` analyzes JavaScript: polymorphism, narrowing, objects, `this`, exceptions, `async` rejections, HTML `<script>`s, `.d.ts`/JSDoc hints, CLI flags, and LSP setup. |
| **[`docs/VS_TYPESCRIPT.md`](./docs/VS_TYPESCRIPT.md)** | Concrete side-by-side examples of real bugs `bs` catches that TypeScript misses, valid JS idioms TypeScript rejects that `bs` proves safe, and honest trade-offs. |

### For Contributors & AI Agents
| Document | Purpose |
| :--- | :--- |
| **[`AGENTS.md`](./AGENTS.md)** | Non-negotiable architectural invariants, idiomatic Blood rules, attribution & invention policy, testing discipline, and multi-session workflow. |
| **[`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md)** | Technical blueprint: `caps: []` package layout, pure-Blood JS/HTML parser, CFG+SSA+Path-Predicate lowering, `AllocId` aliasing, `Simple-sub` + `ConditionalThrow` solver, parallel SCC workspace, and LSP. |
| **[`docs/ROADMAP.md`](./docs/ROADMAP.md)** | Phased vertical-slice implementation roadmap (Phases 0–8) with exit gates and lessons incorporated from the Rust prototype (`js-analyzer-starter`). |
| **[`docs/TEST_CORPUS.md`](./docs/TEST_CORPUS.md)** | Canonical Twoslash (`// ^?`, `// @throws`, `// @error`, `// @no-error`) test suite defining expected inference, exception pruning, and diagnostic behavior. |
| **[`docs/BENCHMARKS.md`](./docs/BENCHMARKS.md)** | Reproducible performance & accuracy benchmarks (offline synthetic 500-file workspace + pinned Three.js/Acorn/Express corpora via `tools/corpora.sh`) compared against the Rust baseline. |
| **[`docs/REFERENCES.md`](./docs/REFERENCES.md)** | Research bibliography with DOIs/links, how each paper is applied, novel extensions invented in `bs`, and a living departures log. |
