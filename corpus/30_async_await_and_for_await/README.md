# 30 — `async` / `await`, Async Generators, and `for await`

`async` functions wrap return values in `Promise<T, E>` (automatically unwrapping nested Promises), and `await` suspends until a Promise settles while routing rejections into the enclosing `try` / `catch` or the `async` function's own rejection row. `async function*` produces async iterators consumed with `for await ... of`.

Only constructs from `01..30` are used in `examples.js`.

## Key Semantics

| Construct | Example | Runtime Behavior |
| --- | --- | --- |
| `async function` | `async function f() { return 42; }` | Wraps return value in `Promise<42>` |
| Nested Promise unwrapping | `async function f() { return Promise.resolve(7); }` | Unwraps to `Promise<7>`, not `Promise<Promise<7>>` |
| `await` in `async` | `const v = await f();` | Unwraps fulfillment value; routes rejection to enclosing handler |
| `try` / `catch` over `await` | `try { await fail(); } catch (e) { ... }` | Catches the awaited Promise's rejection |
| `async function*` | `async function* count() { yield 1; yield 2; }` | Returns an `AsyncGenerator` |
| `for await (const x of g)` | `for await (const x of count()) { sum += x; }` | Awaits each yielded element in sequence |

## Runtime Edge Cases

1. **Deterministic stdout in CommonJS scripts**: Because `corpus/30_async_await_and_for_await/examples.js` runs as a classic script in Node, async steps execute inside `(async () => { ... })()`, and Node drains the microtask queue before exiting `0`.
2. **Rejection propagation**: Throwing inside an `async` function rejects the returned `Promise` rather than throwing synchronously.

## What `bs` Infers

- `async function` wraps values in `Promise<T>` and unwraps nested `Promise<Promise<number>>`.
- `await` unwraps the resolved value and propagates rejections into enclosing `try / catch` or rejection rows.
- `async function*` and `for await (const item of asyncGen())` infer yielded element types.
