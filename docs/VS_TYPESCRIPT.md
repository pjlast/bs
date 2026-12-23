# `bs` vs. TypeScript: What Each Catches (and What TypeScript Rejects)

`bs` is **not** a TypeScript clone or a `.ts` transpiler. TypeScript is an annotated static type language layered on top of JavaScript; `bs` is a **whole-function polar constraint, control-flow, and exception verifier for plain JavaScript** (`.js`, `.mjs`, `.cjs`, and `.html`).

Because their architectures differ fundamentally, **`bs` catches entire classes of real runtime bugs that TypeScript misses**—even in strict mode—while **accepting idiomatic dynamic JavaScript patterns that TypeScript rejects**.

---

## Part 1: Real Bugs `bs` Catches That TypeScript Misses

### 1. Uncaught Exceptions & Provable Throw Crashes
**TypeScript:** Has no exception tracking at all. `throw` does not appear in function types; `tsc` cannot tell whether a call will never throw, might throw `SyntaxError`, or is *guaranteed* to crash with `RangeError`.

**`bs`:** Infers **guarded `throws` rows** directly from function bodies and standard-library calls, evaluating each guard against the arguments at the call site:

```js
function withdraw(balance, amount) {
  if (amount <= 0) throw new RangeError("amount must be positive");
  if (amount > balance) throw new Error("insufficient funds");
  return balance - amount;
}

// TypeScript: silent on all three calls below.
// `bs`:
const a = withdraw(100, 25);   // OK! Both throw guards are false -> throws: never
const b = withdraw(100, -5);   // ERROR: uncaught `RangeError` guaranteed to be thrown!
const c = withdraw(100, input); // WARNING (at entrypoint): unhandled potential `RangeError | Error`
```

### 2. Typed `catch (e)` & Partial Re-Throw Verification
**TypeScript:** `catch (e)` always types `e` as `unknown` (or `any`), even when the `try` block contains a single well-known throwing call. If you handle one error class and re-throw `e`, TypeScript still has no idea what escapes.

**`bs`:** Types `e` as the union of exceptions reachable in the `try` block, narrows `e` on `instanceof`, **subtracts** handled errors on re-throw, and warns when a `catch` block is completely unreachable:

```js
function parsePort(raw) {
  try {
    const cfg = JSON.parse(raw); // may throw SyntaxError
    if (cfg.port <= 0) throw new RangeError("bad port");
    return cfg.port;
  } catch (e) {
    // In `bs`, `e` is inferred as `SyntaxError | RangeError` (plus Dynamic safety if opaque calls exist)
    if (e instanceof SyntaxError) {
      return 8080; // SyntaxError discharged!
    }
    throw e; // `bs` knows `parsePort` now only throws `RangeError`!
  }
}
```

### 3. Unannotated Plain-JS Functions (`tsc --checkJs` `any` Collapse)
**TypeScript (`--checkJs`):** Without JSDoc `@param` tags, function parameters silently default to `any`. Passing a completely broken object shape compiles with **zero errors** in `checkJs` mode:

```js
// plain-file.js
export function totalCents(order) {
  return order.subtotal.cents + order.tax.cents;
}

// `tsc --checkJs`: ZERO ERRORS (`order` became `any`!)
// `bs`: ERROR — property `cents` cannot be read on `undefined` (at `order.tax` missing / wrong shape)
totalCents({ subtotal: { cents: 500 }, tax: null });
```

### 4. Detached Method `this` Crashes
**TypeScript:** Unless a developer manually writes a fake `this: Counter` first parameter on object methods, TypeScript permits detaching a method and calling it unbound—crashing at runtime in strict mode (`this === undefined`):

```js
const counter = {
  count: 0,
  increment() {
    this.count += 1;
    return this.count;
  },
};

const fn = counter.increment;
fn();
// TypeScript (`strict: true`): ZERO ERRORS!
// `bs`: ERROR — cannot read property `count` of `undefined`
```

### 5. Plain-JS Assertion Functions Without Magic `: asserts x` Annotations
**TypeScript:** Refuses to narrow after an assertion helper unless you add TypeScript-specific `: asserts x is NonNullable<T>` syntax *and* an explicit type annotation on the variable holding the helper. In plain `.js`, assertion helpers don't narrow at all, or worse, force developers to use unsafe `!` casts.

**`bs`:** Infers the implicit `requires` contract directly from the `if (...) throw ...` control flow:

```js
function assertDefined(value) {
  if (value == null) {
    throw new TypeError("expected defined value");
  }
}

function upper(text) {
  assertDefined(text);
  return text.toUpperCase(); // Narrowed in `bs` automatically!
}

upper(null);
// `bs`: ERROR at call site — `assertDefined` guaranteed to throw `TypeError` for `null`!
```

### 6. Inline HTML `<script>` Tags & `<script type="importmap">`
**TypeScript:** `tsc` completely ignores `.html` files. Bugs across sequential classic `<script>` tags, `<script type="importmap">` bare specifiers, or inline `<script type="module">` DOM code go completely unchecked.

**`bs`:** Treats `.html` as a first-class input alongside `.js`, preserving exact `.html` line/column spans in both CI and the LSP.

### 7. Discarded Pure Calls & Floating Rejecting Promises
**TypeScript:** Calling `items.map(x => x * 2);` or `str.trim();` as a standalone statement—or calling an `async` function that can reject without `await` or `.catch()`—passes `tsc` silently without external linter plugins and full TS type-checking rules.

**`bs`:** Tracks function purity (`EffectBits`) and `Promise<T, E>` rejection rows natively in one fast binary, warning on discarded pure calls and unhandled rejecting Promises out of the box.

---

## Part 2: Valid Vanilla JavaScript That TypeScript Rejects (and `bs` Proves Safe)

### 1. Stepwise Imperative Object & Array Builders
```js
function buildHeaders(token) {
  const headers = {};
  headers.accept = "application/json";
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }
  return headers;
}
```
- **TypeScript:** `TS2339: Property 'accept' does not exist on type '{}'.`
- **`bs`:** Tracks `headers` as a uniquely owned local allocation (`AllocId`) and infers `{ accept: string, authorization?: string }` cleanly.

### 2. Polymorphic `+` and Value-Dependent Operators
```js
function add(a, b) {
  return a + b;
}
const n = add(1, 2);     // 3
const s = add("a", "b"); // "ab"
```
- **TypeScript:** Cannot express `<A, B>(a: A, b: B) => A + B` without brittle overload lists (`TS2365: Operator '+' cannot be applied to types 'A' and 'B'`).
- **`bs`:** Solves `DeferredConstraint.Add` per call site automatically.

### 3. Correlated Record & Lookup-Table Dispatch
```js
const handlers = {
  num: (x) => x.toFixed(2),
  str: (x) => x.toUpperCase(),
};

function handle(msg) {
  return handlers[msg.kind](msg.val);
}
```
- **TypeScript:** Collapses `handlers[msg.kind]` to `((x: number) => string) | ((x: string) => string)`, intersects the parameter types to `number & string = never`, and rejects `msg.val` (`TS2345`) unless you rewrite your code with advanced generic indexed-access types.
- **`bs`:** Evaluates correlated dispatch per concrete `{ kind, val }` variant—proving `handle({ kind: "num", val: 3.14 })` safe (`string`) while still catching `handle({ kind: "num", val: "wrong" })`!

### 4. Preserving Narrowings Across Pure Helper Calls
```js
function formatUser(state) {
  if (state.user !== null) {
    const stamp = Math.round(Date.now() / 1000);
    logMetric("render", stamp); // pure / does not mutate `state`
    return state.user.name;
  }
  return "guest";
}
```
- **TypeScript:** Often pessimistically resets or struggles with mutable property narrowings across function/closure boundaries, or conversely assumes arbitrary impure methods *didn't* mutate `state.user`!
- **`bs`:** Uses inferred `EffectBits` to preserve narrowings across non-mutating calls and widen honestly when `state` could be mutated.

---

## Part 3: Honest Trade-Offs (When to Choose TypeScript Instead)

`bs` is opinionated about verifying **plain JavaScript**, which entails deliberate trade-offs:

1. **Up-Front Architectural Contracts & Public SDK Design:** If you want to design rigid interface contracts *before* writing implementations and force compile errors whenever a collaborator adds an undocumented property or passes a wider type that happens not to crash today, TypeScript's explicit nominal-feeling annotations are built for that workflow. Under Success Typing, `bs` only flags code that can actually fail (or violate a downstream usage requirement).
2. **Type-Level Metaprogramming:** Libraries that encode SQL parsers, URL router schemas, or ORM query builders inside TypeScript's conditional/template-literal type system rely on `.ts`-only syntax. (`bs` consumes published `.d.ts` files for npm packages, degrading exotic Turing-complete type-level computations gracefully to `Dynamic`.)
3. **Publishing `.d.ts` Packages:** While `bs` can generate JSDoc annotations from its inferred types via LSP code actions, teams authoring TypeScript-first npm libraries with hand-crafted generic `.d.ts` surfaces will naturally want `tsc`.

**In short:** If you want to write **standard, build-free, idiomatic JavaScript** (or maintain large existing `.js` and `.html` codebases) while getting **polymorphic editor intelligence, guaranteed-crash proofs, and call-site exception verification**, `bs` is built for you.
