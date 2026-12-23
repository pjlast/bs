# `bs` User Guide: How `bs` Works & What It Can Do

`bs` is a static analyzer, type and exception inferencer, CI checker, and Language Server (LSP) built specifically for **plain, unannotated JavaScript** (`.js`, `.mjs`, `.cjs`) and **inline `<script>` tags in `.html` files**.

You do not need a `tsconfig.json`, a build step, or JSDoc comments to get deep static verification and rich IDE intelligence.

---

## 1. The Core Philosophy: Success Typing, Never `any`

Most static checkers are built for annotated languages. When handed plain JavaScript, they either:
- **Give up (`any`):** Unannotated parameters become `any`, disabling error checking and autocomplete right where bugs hide.
- **Nag with false positives:** Valid dynamic JavaScript patterns (building an object property-by-property, polymorphic `+`, lookup-table dispatch) get flagged as "type errors" even though they run cleanly in every JS engine.

`bs` follows two foundational rules:

1. **Everything is inferred relationally (`Simple-sub`):** An unannotated parameter is not `any`; it is a polymorphic variable tracking **what flows into it** (producers) and **what the function body demands from it** (consumers).
2. **Success Typing (Dialyzer Rule):** `bs` emits a **Hard Error** *only* when it can prove a statement or call is **guaranteed to fail at runtime** along a reachable path. If dynamic code *can* succeed at runtime, `bs` never invents a bogus compiler error.

To keep dynamic boundaries honest, `bs` distinguishes four states that other tools lump into `any`:
- **`unknown`**: An unconstrained polymorphic input—no assumptions yet, ready to specialize at each call site.
- **`Dynamic`**: An explicit opaque runtime boundary (`JSON.parse`, `eval`, `Proxy`). Operations on `Dynamic` are allowed under Success Typing, and optional JSDoc hints can refine them when you want stricter checking.
- **`never`**: Unreachable code (after an unconditional `throw`, or an impossible branch).
- **`error`**: A syntax error recovered mid-keystroke in your editor so one incomplete line doesn't flood the rest of your file with cascading errors.

---

## 2. Polymorphic Type Inference Without Annotations

### Generic Functions & Call-Site Isolation
Write normal JavaScript functions. `bs` automatically generalizes them and instantiates a fresh copy at every call site—calling a helper with a `string` never pollutes a later call with a `number`:

```js
function pair(a, b) {
  return [a, b];
}

const p1 = pair("id", 42);    // [string, 42]
const p2 = pair(true, null);  // [boolean, null]
```

Higher-order wrappers preserve polymorphism automatically—even patterns like rest-argument forwarding that often lose generic correlations in TypeScript:

```js
const withLogging = (fn) => (...args) => {
  console.log("calling", fn.name);
  return fn(...args);
};

const loggedPair = withLogging(pair);
const p3 = loggedPair("ok", 1); // [string, 1]
```

### Backward (Usage-Driven) Inference on Uncalled Functions
Even before a function has a single caller in your codebase, `bs` reads how its parameters are used to infer their required structural shape—powering hover docs, dot-completions inside the function, and blame diagnostics the moment someone passes an incompatible value:

```js
export function renderBadge(account) {
  return account.profile.handle.toLowerCase();
}
// Hovering `account` shows:
//   { profile: { handle: { toLowerCase: () => string } } }

renderBadge({ profile: { handle: 404 } });
//                               ^^^
// error: property `toLowerCase` does not exist on `404`
```

### Value-Dependent Operators (`+`, Indexing, Comparisons)
In JavaScript, `a + b` adds numbers *or* concatenates strings depending on the operands. Instead of prematurely guessing `number` or rejecting `a + b`, `bs` attaches a deferred operator constraint that resolves accurately at each call site:

```js
function combine(a, b) {
  return a + b;
}

const total = combine(10, 20);     // 30 (number)
const title = combine(" item ", 1); // " item 1" (string)
```

### Literal Refinements & Conditional Return Types
`bs` tracks primitive literal values (`4`, `"json"`, `true`, `NaN`, `Infinity`) through variables, object properties, arithmetic, and branch guards—giving you automatic conditional return types without writing TypeScript conditional types or function overloads:

```js
function parseMode(mode) {
  if (mode === "compact") return 0;
  if (mode === "pretty") return { indent: 2 };
  return null;
}

const a = parseMode("pretty");  // { indent: 2 }
const b = parseMode("compact"); // 0
const c = parseMode("unknown"); // null
```

---

## 3. Control-Flow Narrowing & Correlated Logic

`bs` lowers each function into a Control Flow Graph (CFG) and tracks a unified 3-valued (`AlwaysTrue | AlwaysFalse | Either`) guard algebra across branches, early returns, ternaries, `switch` statements, `&&` / `||` / `??`, and optional chaining (`?.`):

- **Runtime type checks:** `typeof x === "string"`, `Array.isArray(x)`, `x instanceof CustomError`
- **Nullish & truthiness checks:** `x !== null`, `x != null` (narrows out both `null` and `undefined`), `if (x)` (accurately treating `0`, `-0`, `NaN`, `""`, `false`, `null`, `undefined` as falsy)
- **Property & discriminant guards:** `"token" in req`, `event.kind === "resize"`, `result.ok === true`
- **Numeric comparisons:** `if (items.length >= 4)`
- **Derived local booleans & counts:**
  ```js
  function firstItem(list) {
    const hasItems = list !== null && list.length > 0;
    if (hasItems) {
      return list[0]; // `list` is known non-null here!
    }
    return undefined;
  }
  ```
- **Plain-JS Predicate Functions:** Any function like `const isString = (v) => typeof v === "string"` is automatically recognized as a type guard across modules—no `v is string` annotation needed.
- **Correlated Union Dispatch:** Lookup-table dispatch checks each variant paired with its own payload rather than collapsing keys and values into independent unions:
  ```js
  const formatters = {
    price: (n) => n.toFixed(2),
    label: (s) => s.trim().toUpperCase(),
  };

  function format(entry) {
    return formatters[entry.kind](entry.value); // Verified safe per variant!
  }

  const out = format({ kind: "price", value: 19.9 }); // string
  ```
- **Honest JavaScript Coercion:** `bs` never makes unsound assumptions on coercing loose equality (`==`). Because `"1" == 1` and `true == 1` are true in JS, `if (x == "1")` will not falsely prune `x = 1`, whereas `if (x === "1")` and `if (x != null)` narrow with exact JS semantics.

---

## 4. Objects, Arrays, Aliasing & `this`

### Stepwise Local Builders (Strong Updates) vs. Shared Aliases (Weak Updates)
Idiomatic JavaScript often constructs objects and arrays imperatively. `bs` tracks allocation sites (`AllocId`):
- While a fresh `{}` or `[]` is **uniquely owned locally**, assignments perform **strong updates**—evolving its exact shape step by step:
  ```js
  function createRequest(url) {
    const req = {};
    req.url = url;
    req.retries = 3;

    const tags = [];
    tags.push("api");
    req.tags = tags;
    return req; // { url: string, retries: 3, tags: string[] }
  }
  ```
- As soon as an object or array **escapes** (stored inside another array/object, captured by an escaping closure, or passed to a mutating helper), `bs` automatically switches it to **weak updates** (widening mutated properties via union) so aliased mutations never lie:
  ```js
  const item = { handler: null };
  const queue = [item];
  queue[0].handler = () => "ready";
  // `bs` knows `queue[0]` aliases `item`, so `item.handler` widens to `null | (() => string)`.
  ```

### `this` Sensitivity & Detached Method Bugs
`bs` models `this` as a hidden parameter on non-arrow functions (while arrow functions capture `this` lexically, and `const self = this` aliases are tracked across nested callbacks):

```js
const timer = {
  elapsed: 0,
  tick() {
    this.elapsed += 1;
    return this.elapsed;
  },
};

timer.tick(); // 1 (number) — `this` is bound to `timer`

const badTick = timer.tick;
badTick();
// ^^^^^^^ error: cannot read property `elapsed` of `undefined`
```

ES6 `class` hierarchies (`extends`, `super()`, getters/setters, `instanceof`, `new this.constructor()`) and ES5 `Constructor.prototype.method = ...` patterns are both supported out of the box.

---

## 5. Exception & Promise Rejection Analysis

In JavaScript, any function can `throw`, and uncaught exceptions crash servers, CLI tools, and UI event handlers. Unlike TypeScript—which ignores exceptions completely—`bs` infers **polymorphic, guard-aware exception rows** for every function.

### Proving Whether an Exception Can Actually Happen at a Call Site
Suppose a library helper validates its inputs:

```js
export function sliceWindow(items, start, size) {
  if (!Array.isArray(items)) {
    throw new TypeError("items must be an array");
  }
  if (size <= 0) {
    throw new RangeError("size must be positive");
  }
  return items.slice(start, start + size);
}
```

`bs` pairs each `throw` with the condition required to reach it, then checks every call site:

1. **Provably Infallible Call (`throws: never`):**
   ```js
   const page = sliceWindow(["a", "b", "c"], 0, 2);
   // `Array.isArray(["a", "b", "c"])` is AlwaysTrue -> TypeError impossible!
   // `2 <= 0` is AlwaysFalse                        -> RangeError impossible!
   // Result: string[], zero errors, zero warnings.
   ```
2. **Guaranteed Crash (`Severity.Error`, CI fails):**
   ```js
   const broken = sliceWindow(["a", "b"], 0, 0);
   //                                        ^
   // error: uncaught `RangeError` is guaranteed to be thrown by `sliceWindow`
   //   note: thrown here at `throw new RangeError("size must be positive")`
   ```
3. **Data-Dependent Potential Throw (`Severity.Warning` if uncaught at entrypoint):**
   ```js
   export function main(rawSize) {
     const n = Number(rawSize);
     return sliceWindow(["a", "b"], 0, n);
     //     ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
     // warning: unhandled potential `RangeError` from `sliceWindow`
   }
   ```
   How do you fix the warning? Either **guard `n` before calling** (`if (n > 0 && !Number.isNaN(n))`) so `bs` proves `RangeError` can no longer occur, **or catch it** in `try / catch`!

### Built-In Throwers, Typed `catch (e)`, & Exception Subtraction
- **Built-in JS throwers are modeled automatically:** `JSON.parse(str)` (`may throw SyntaxError`), `decodeURIComponent(str)` (`may throw URIError`), `new URL(str)` (`may throw TypeError` on arbitrary strings; infallible on valid literal `"https://example.com"`!).
- **`catch (e)` gets a real inferred type:** Inside `try { JSON.parse(s); sliceWindow(arr, 0, n); } catch (e)`, `e` is inferred as `SyntaxError | RangeError` (giving autocomplete for `e.message`, `e.name`, `e.stack`) rather than `unknown`!
- **Partial catch & re-throw subtraction:**
  ```js
  try {
    return JSON.parse(loadPayload(n)); // may throw SyntaxError | RangeError
  } catch (e) {
    if (e instanceof SyntaxError) {
      return null; // SyntaxError is handled!
    }
    throw e; // Only `RangeError` propagates out of this function!
  }
  ```
- **Dead `catch` warnings:** If nothing inside a `try { ... }` block can throw (and no opaque `Dynamic` functions are called), `bs` lets you know the `catch` block is unreachable.

### Async Functions & Unhandled Promise Rejections (`Promise<T, E>`)
`bs` unifies synchronous exceptions and Promise rejections across `async` and `await`:
- Throwing `E` inside an `async function` produces `Promise<T, E>`.
- `await p` unwraps `T` and raises `E` into the awaiting `try` block or enclosing `async` function.
- `p.catch(err => fallback)` types `err` as `E` and clears the rejection row.
- **Floating rejecting Promises:** Calling an `async` function that can reject without `await`, `return`, or `.catch(...)` emits an actionable unhandled-rejection warning.

---

## 6. Implicit Contracts, Purity & Environment Capabilities

### Plain-JS Assertion Helpers (`requires` & `ensures`)
You don't need TypeScript's `: asserts val is T` syntax. Whenever a helper throws if a condition fails:

```js
function assertNonEmptyString(x) {
  if (typeof x !== "string" || x.length === 0) {
    throw new TypeError("expected non-empty string");
  }
}

function welcome(input) {
  assertNonEmptyString(input);
  return input.toUpperCase(); // `input` is narrowed to `string` automatically!
}
```

### Purity-Aware Narrowing & Environment Checks
`bs` infers each function's side-effect and host-capability footprint (`Pure`, `MutatesArgs`, `DOM`, `Net`, `NodeHost`):
- **Narrowings survive pure calls:** If `this.connection` is checked non-null, calling `formatTimestamp(Date.now())` will *not* invalidate `this.connection`, because `bs` knows `formatTimestamp` does not mutate `this`!
- **Pure return-value discard warnings:** Calling `items.map(fn);` or `name.trim();` as a standalone statement (forgetting that `.map` and `.trim` return a new value rather than mutating in place) is flagged immediately.
- **Cross-environment crash prevention:** Calling a helper that transitively accesses `document.createElement` from a Node CLI script (or Node's `fs.readFileSync` from an HTML `<script>`) is flagged with the full call chain.

---

## 7. First-Class HTML `<script>` & Multi-File Workspaces

Point `bs` directly at `.html` files or whole directories mixing `.js`, `.mjs`, `.cjs`, and `.html`:

```html
<!doctype html>
<html>
  <head>
    <script type="importmap">
      { "imports": { "utils": "./js/utils.mjs" } }
    </script>
  </head>
  <body>
    <!-- Non-JS blocks are ignored cleanly -->
    <script type="application/json">{ "env": "prod" }</script>

    <!-- Classic scripts share document scope in order -->
    <script>
      function formatCount(n) {
        return `${n} items`;
      }
    </script>
    <script>
      const banner = formatCount(3); // string
    </script>

    <!-- Module scripts are isolated and resolve importmaps + DOM globals -->
    <script type="module">
      import { clamp } from "utils";
      const el = document.getElementById("count");
      if (el) {
        el.textContent = String(clamp(10, 0, 5));
      }
    </script>
  </body>
</html>
```

Every diagnostic, hover tooltip, go-to-definition jump, and rename edit maps to the **exact line and column inside the `.html` file**.

---

## 8. Optional `.d.ts` & Non-Punitive JSDoc Support

While `bs` is built vanilla-JS-first, real projects use npm packages, browser APIs, and `JSON.parse`:
- **Automatic `.d.ts` consumption:** Built-in browser DOM declarations and `node_modules` `.d.ts` packages (`package.json` `"types"` / `@types/*`) are ingested automatically so third-party libraries have rich types and completions.
- **Boundary-only JSDoc hints:** If you *choose* to write `/** @type {User} */ const u = JSON.parse(raw);`, `bs` refines the opaque `Dynamic` result of `JSON.parse` without disabling polymorphic inference elsewhere and without nagging you over vague comments like `@param {Object}`.

---

## 9. CLI & Editor (LSP) Reference

### CLI Commands

```sh
# Check files or directories in CI (exits 1 on guaranteed crashes / guaranteed uncaught throws)
bs check src/ public/index.html

# Check with timing and truncation telemetry stats (non-zero TruncationStats counters)
bs check --stats src/

# Promote potential uncaught entrypoint throws (`may throw`) to hard CI errors
bs check --strict-throws src/

# Emit machine-readable JSON diagnostics
bs check --format json src/

# Inspect inferred types, exception rows, and effect/capability summaries for a file
bs inspect --throws --effects src/payments.js

# Dump a deterministic CFG view (basic blocks, SSA values, guard edges, fallthrough)
bs inspect --cfg src/payments.js

# Explain the inferred type, OriginTag, bound provenance, deferred constraints, and diagnostics at a location
bs explain src/payments.js:42:12
bs explain src/payments.js 42 12

# Start the stdio Language Server
bs lsp
```

### Editor / LSP Capabilities (`bs lsp`)
Configure your editor (Neovim `vim.lsp.start`, Helix `languages.toml`, Zed, or VS Code) to launch `bs lsp` for `javascript` and `html` filetypes:
- **Live Diagnostics** with clickable provenance origins ("value originated here", "exception thrown here").
- **Hover** displaying simplified polymorphic signatures and non-empty `throws` rows.
- **Smart Dot-Completion**—including properties inferred from usage on uncalled function parameters and workspace auto-imports.
- **Cross-File Go-to-Definition, Find References, & Safe Rename** across ESM, CommonJS, and HTML `<script>` tags.
- **Inlay Hints & Signature Help** for non-obvious inferred return types and uncaught throws.
- **Code Actions:** Wrap throwing calls in `try / catch`, guard nullable reads with `?.`, remove unused imports, organize imports, or generate JSDoc from `bs`'s inferred types.
