# 29 — `Promise` and Rejection Rows

Promises model asynchronous computations with two channels: a **fulfillment value** `T` and a **rejection row** `E` (`Promise<T, E>`). `bs` tracks both channels through `.then`, `.catch`, `.finally`, and `Promise.all`, and warns on unhandled floating Promises that may reject.

Only constructs from `01..29` are used in `examples.js`.

## Key Semantics

| Construct | Example | Rejection Row Behavior |
| --- | --- | --- |
| `Promise.resolve(v)` | `Promise.resolve(42)` | `Promise<42>` (rejection row `never`) |
| `new Promise((resolve, reject) => ...)` | `new Promise((res, rej) => res(1))` | Infers fulfillment from `resolve` and rejection from `reject` |
| `.then(fn)` | `p.then(v => v + 1)` | Transforms fulfillment value; forwards rejection row |
| `.catch(fn)` | `p.catch(err => -1)` | Joins fallback value; clears rejection row to `never` |
| `.finally(fn)` | `p.finally(() => {})` | Preserves fulfillment value and rejection row |
| `Promise.all([p1, p2])` | `Promise.all([Promise.resolve(1), Promise.resolve("a")])` | Combines fulfillment values and unions rejection rows |
| Floating rejecting Promise | `Promise.reject(new RangeError("boom"));` | Emits `@warn: floating_promise` |

## Runtime Edge Cases

1. **Microtask ordering**: Promise callbacks execute asynchronously in the microtask queue; Node drains the microtask queue before exiting `0`.
2. **Floating Promise containment**: To keep `node corpus/29_promises_and_rejections/examples.js` exiting cleanly with code `0`, the floating Promise demonstration lives inside a helper function that is never invoked at runtime.
3. **`.finally()` pass-through**: Returning a value from `.finally` does not replace the resolved value of the chain.

## What `bs` Infers

- `Promise.resolve(42)` -> `Promise<42>`.
- `.then(v => v + 1)` transforms the fulfillment type and forwards rejections.
- `.catch(err => 0)` clears the rejection row to `never`.
- `.finally(() => {})` preserves both value and rejection row.
- Assigned rejecting Promises (`let p; p = Promise.reject(...); return p.catch(...)`) emit zero false `floating_promise` warnings.
- Unhandled rejecting Promise statement triggers a `floating_promise` warning.
