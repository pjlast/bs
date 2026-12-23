# Golden Test Corpus

Canonical JavaScript and HTML test cases defining `bs`'s required behavior across Phases 1–8. Every case uses our inline Twoslash expectation syntax:
- `// ^? <type>` — Asserts simplified user-facing hover type at the caret.
- `// @throws: <type>` — Asserts the inferred exception row of a function or call.
- `// @error: <substring>` — Asserts a guaranteed Success-Typing Hard Error (`Severity.Error`).
- `// @warn: <substring>` — Asserts a Tier-2 Warning (`Severity.Warning`).
- `// @no-error` — Asserts zero hard errors (guards against false positives on valid dynamic JS).

---

## 1. Annotation-Free Polymorphism & Higher-Order Forwarding (Phase 3)

```js
function wrap(x) {
  return [x];
}

const a = wrap("hello");
//    ^? string[]

const b = wrap(42);
//    ^? 42[]

// Higher-order generic forwarding (no pollution across call sites!)
const trace = (fn) => (...args) => fn(...args);
const tracedWrap = trace(wrap);
const c = tracedWrap(true);
//    ^? true[]
```

---

## 2. Backward Shape Inference on Uncalled Functions (Phase 3)

```js
export function greet(user) {
  //                  ^? { name: { toUpperCase: () => string } }
  return user.name.toUpperCase();
}

greet({ name: 123 });
//            ^^^ @error: property `toUpperCase` does not exist on `123`
```

---

## 3. Dynamic Operator Polymorphism & Literal Folding (Phase 3)

```js
function add(a, b) {
  return a + b;
}

const sum = add(1, 2);
//    ^? 3

const str = add("count: ", 5);
//    ^? string

const coerced = 1 + true;
//    ^? 2
coerced();
// ^ @error: cannot call value of type `2`
```

---

## 4. Unified 3-Valued Narrowing, Derived Locals & Correlated Dispatch (Phases 3–4)

```js
// Exact JS truthiness (including NaN and -0) & loose vs. strict equality
function pickTruthy(n) {
  if (n) return null;
  return { ok: 1 };
}
const nanVal = 1e999 + -1e999;
const rNan = pickTruthy(nanVal);
//    ^? { ok: 1 }
rNan.ok; // @no-error

// Loose `==` coerces (`1 == "1"` is true!), so it MUST NOT unsoundly prune `1`
function looseCheck(x, flag) {
  if (x == "1" && flag) return { ok: true };
  return null;
}
looseCheck(1, true).ok; // @no-error
```

```js
// Derived local count/boolean correlation & dead-branch diagnostic suppression
function readWithDerivedGuard(planes, camera) {
  const nPlanes = planes !== null ? planes.length : 0;
  if (nPlanes !== 0) {
    return camera.matrixWorldInverse;
  }
  return null;
}

// `planes` is `null` => `nPlanes` is `0` => `if` branch is unreachable => NO error on `camera = undefined`!
const safeClip = readWithDerivedGuard(null, undefined);
//    ^? null
//    @no-error
```

```js
// Correlated lookup-table dispatch (rejected by strict TypeScript, proved safe by `bs`)
const handlers = {
  num: (x) => x.toFixed(2),
  str: (x) => x.toUpperCase(),
};

function dispatch(msg) {
  return handlers[msg.kind](msg.val); // @no-error
}

const d1 = dispatch({ kind: "num", val: 3.14 });
//    ^? string
const d2 = dispatch({ kind: "str", val: "ok" });
//    ^? string
```

---

## 5. Recursion, Truncation Completeness & Termination Safety (Phases 2–3)

```js
// Structurally growing recursion — terminates via μT widening
function nest(n) {
  return n <= 0 ? 0 : [nest(n - 1)];
}
const nested = nest(10); // @no-error

// Untyped Y-combinator — terminates cleanly without stack overflow
const Y = (f) => ((x) => f((y) => x(x)(y)))((x) => f((y) => x(x)(y))); // @no-error

// >64 distinct leaves truncation MUST preserve uncertainty (never invent a false crash!)
const many = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
  17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32,
  33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48,
  49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64,
  0,
];
const maybeOk = pickTruthy(many[64]);
maybeOk.ok; // @no-error
```

---

## 6. `AllocId` Local Strong Updates vs. Container-Aliased Weak Updates (Phase 4)

```js
// Unescaped local object & array builders => crisp strong updates
function buildPacket(id) {
  const pkt = {};
  pkt.id = id;
  const items = [];
  items.push(10);
  pkt.items = items;
  return pkt;
}
const p = buildPacket("abc");
//    ^? { id: string, items: 10[] }

// Container-aliased mutation => MUST transition `last` to weak update!
const last = { f: 1 };
const targets = [last];
const dest = targets[0];
dest.f = () => "ok";
last.f(); // @no-error

// Update expressions (`i++`) MUST invalidate stale literal `0`
let idx = 0;
idx++;
const afterInc = idx === 0 ? null : { ready: true };
afterInc.ready; // @no-error
```

---

## 7. `this` Sensitivity, `scope = this` & Prototype/Class Guards (Phase 4)

```js
const counter = {
  value: 0,
  inc() {
    this.value += 1;
    return this.value;
  },
};

const n = counter.inc();
//    ^? number

const detached = counter.inc;
detached();
// @error: cannot read property `value` of `undefined`

// Constructor `in` guard via `super({})`
class BasePlayer {
  constructor(source) {
    if ("onFrame" in source) {
      source.onFrame();
    }
  }
}
class DummyPlayer extends BasePlayer {
  constructor() {
    super({}); // @no-error (`"onFrame" in {}` is provably false!)
  }
}
```

---

## 8. Call-Site-Pruned Exceptions, Typed `catch` & Async Rejections (Phase 5)

```js
function divide(a, b) {
  //     ^ @throws: TypeError | RangeError
  if (typeof a !== "number" || typeof b !== "number") {
    throw new TypeError("expected numbers");
  }
  if (b === 0) {
    throw new RangeError("division by zero");
  }
  return a / b;
}

// 1. Both guards provably false -> throws: never!
const safe = divide(10, 2);
//    ^? 5
//    @throws: never
//    @no-error

// 2. Guard provably true -> guaranteed uncaught exception crash!
const crash = divide(10, 0);
//            ^^^^^^^^^^^^^ @error: uncaught `RangeError` guaranteed to be thrown

// 3. Caller guard discharges potential exception at call site!
export function computeRatio(x) {
  if (typeof x === "number" && x !== 0 && !Number.isNaN(x)) {
    return divide(100, x); // @throws: never
  }
  return 0;
}
```

```js
// Typed `catch (e)` + `instanceof` exception subtraction + dead `catch` warning
export function loadPort(raw) {
  //            ^ @throws: RangeError
  try {
    const parsed = JSON.parse(raw); // may throw SyntaxError
    if (parsed.port <= 0) throw new RangeError("invalid port");
    return parsed.port;
  } catch (e) {
    if (e instanceof SyntaxError) {
      return 3000; // SyntaxError handled!
    }
    throw e; // Only RangeError escapes!
  }
}

function deadCatchExample(x) {
  try {
    return 1 + 2;
  } catch (e) {
    // @warn: unreachable `catch` block
    return 0;
  }
}
```

```js
// Async exception = Promise rejection (`Promise<T, E>`) & floating rejection detection
async function fetchNumber(raw) {
  return JSON.parse(raw); // returns Promise<Dynamic, SyntaxError>
}

export function fireAndForget(raw) {
  fetchNumber(raw);
  // ^^^^^^^^^^^^^ @warn: unhandled floating Promise that may reject with `SyntaxError`
}
```

---

## 9. Implicit `requires` Contracts & Pure-Call Narrowing Preservation (Phase 5)

```js
function assertNonNull(x) {
  if (x == null) throw new TypeError("nullish value");
}

function shout(name) {
  assertNonNull(name);
  return name.toUpperCase(); // `name` narrowed to non-nullish without TS `: asserts`!
}

shout("ada"); // @no-error
shout(null);
// ^^^^^^^^ @error: `TypeError` guaranteed to be thrown

// Pure helper call preserves property narrowing on `state.user`
function pureTag(id) {
  return id + 1;
}

export function userBanner(state) {
  if (state.user !== null) {
    const tag = pureTag(1);
    return state.user.name + tag; // @no-error (`pureTag` cannot mutate `state.user`)
  }
  return "anon";
}
```

---

## 10. Guaranteed Vanilla-JS Runtime Crashes (Phase 5)

```js
// 1. Temporal Dead Zone (TDZ) read -> guaranteed ReferenceError
function tdzCrash() {
  const early = laterValue + 1;
  //            ^^^^^^^^^^ @error: cannot access `laterValue` before initialization (`ReferenceError`)
  let laterValue = 10;
  return early;
}

// 2. `const` reassignment -> guaranteed TypeError
const fixed = 1;
fixed = 2;
// ^^^^^^ @error: cannot assign to constant `fixed` (`TypeError`)

// 3. `new` on arrow function -> guaranteed TypeError
const Arrow = () => ({});
new Arrow();
// ^^^^^^^^ @error: `Arrow` is not a constructor (`TypeError`)

// 4. `in` on primitive -> guaranteed TypeError
const hasLen = "length" in "hello";
//             ^^^^^^^^^^^^^^^^^^^ @error: cannot use `in` operator on `string` (`TypeError`)

// 5. Array spread on `null` crashes, whereas object spread on `null` succeeds in JS!
const okObjSpread = { ...null }; // @no-error
const badArrSpread = [...null];
//                    ^^^^^^^ @error: `null` is not iterable (`TypeError`)
```

---

## 11. HTML `<script>` Scope Sharing & `<script type="importmap">` (Phases 1, 3, 6)

```html
<!doctype html>
<html>
  <body>
    <script type="application/json">
      { "ignored": true }
    </script>

    <script>
      function wrap(x) {
        return [x];
      }
    </script>

    <script>
      const items = wrap("hello");
      //    ^? string[]
    </script>

    <script type="module">
      const isolated = 42;
      //    ^? 42
    </script>
  </body>
</html>
```
