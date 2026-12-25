# 27 — `throw`, `try` / `catch` / `finally`, and `Error` Subclasses

JavaScript signals recoverable and fatal failures with `throw` and intercepts them with `try` / `catch` / `finally`. `bs` tracks thrown error types through exception rows, narrows caught bindings via `instanceof`, subtracts handled variants on re-throw, and warns when a `catch` block is provably unreachable.

Only constructs from `01..27` are used in `examples.js`.

## Key Semantics

| Construct | Example | Runtime Behavior |
| --- | --- | --- |
| `throw` | `throw new RangeError("bad")` | Abruptly unwinds to the nearest enclosing `catch` (or terminates uncaught) |
| Built-in `Error` subclasses | `Error`, `TypeError`, `RangeError`, `SyntaxError`, `ReferenceError`, `URIError` | Standard hierarchy rooted at `Error` |
| Custom `Error` subclass | `class AppError extends Error {}` | Preserves prototype chain for `instanceof AppError` and `instanceof Error` |
| `try` / `catch (e)` | `try { ... } catch (e) { ... }` | `e` receives the union of types thrown by the `try` body |
| `instanceof` catch narrowing | `if (e instanceof RangeError) { ... } else { throw e; }` | Handled variant is subtracted; remaining variants propagate |
| Optional catch binding | `try { ... } catch { return fallback; }` | Omits the caught binding when the error object is unused |
| `try` / `finally` | `try { ... } finally { closed = true; }` | `finally` always runs on normal return, `break`, or `throw` |
| Unreachable `catch` | `try { const x = 1 + 2; } catch (e) {}` | Provably infallible `try` body emits `@warn: unreachable` |

## Runtime Edge Cases

1. **Catch narrowing and re-throw subtraction**: When a `try` body can throw `RangeError | TypeError` and `catch (e)` handles `e instanceof RangeError`, the `else { throw e; }` branch only propagates `TypeError`.
2. **Optional catch binding**: ES2019 allows `catch { ... }` without `(e)`.
3. **`finally` cleanup**: `finally` executes even when `try` or `catch` executes `return`, and mutations inside `finally` are visible afterward.
4. **Custom error subclasses** (`errors.js`): Uncaught `throw new AppError("boom")` is reported by `bs` as `AppError` and exits non-zero in Node with `Error` in the stack trace.
5. **Abrupt `return` in `finally`**: Returning inside `finally` overrides and rescues any pending throw from `try` (`rescuedByFinally()` returns `42` with zero errors).
6. **`try ... finally` without `catch`** (`errors.js`): A normal-completing `finally` block lets the pending `try` exception propagate uncaught as a Tier-1 `Error`.
7. **`finally` intercepting `break` / `continue`**: When `break` or `continue` jumps out of `try` through `finally`, `finally`'s lexical and heap writes execute *before* reaching the target contour (`finallyInitsOnBreak()` succeeds, while clobbering `fn = null` or `o.fn = null` inside `finally` is caught in `errors.js`).

## What `bs` Infers

- `try / catch (e)` types `e` from the `try` block's thrown exception row.
- `if (e instanceof RangeError)` narrows `e` and subtracts `RangeError` from the re-thrown remainder.
- Provably infallible `try { ... } catch (e) {}` emits an `unreachable_catch` warning.
- Uncaught custom errors and unhandled re-thrown variants emit Tier-1 hard errors.
