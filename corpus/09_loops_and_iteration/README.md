# 09 — Loops and Iteration

JavaScript provides `while`, `do...while`, `for`, and `for...of` loops, along with `break`, `continue`, and labeled loop exits. Because `09` comes before objects (`17`) and arrays (`18`), `for...of` is demonstrated using the `string` primitive introduced in `04`.

Only constructs from `01..09` are used in `examples.js`.

## Key Semantics

| Loop | Example | Behavior |
| --- | --- | --- |
| `while` | `while (i < 3) { i = i + 1; }` | Checks condition before each iteration |
| `do...while` | `do { ran = 1; } while (false);` | Always executes the body at least once |
| `for` | `for (let k = 0; k < 5; k++) { ... }` | Init, condition, update, and body |
| `break` / `continue` | `if (k === 2) continue; if (k === 4) break;` | Skips current iteration or exits loop |
| Labeled loop | `outerLoop: for (...) { for (...) { break outerLoop; } }` | Exits the named enclosing loop |
| `for...of` on `string` | `for (const ch of "hi") { ... }` | Iterates Unicode code points as `string` |

## Runtime Edge Cases

1. **`do...while (false / once)`**: Even when the loop condition is a provably falsy constant (`const once = false`), the body runs once before the condition is tested, and loop-invariant `break`/`continue` guards reconcile exact post-loop state.
2. **Non-iterable `for...of` (`errors.js`)**: Attempting `for (const x of 42)` or `for (const x of null)` throws a `TypeError` at runtime (`is not iterable`). `bs` reports both as hard errors.
3. **Parameter-guarded `continue` & outer labeled `break` (`errors.js`)**: A loop-invariant `if (x === 1) continue;` or `break outer;` inside an entered `for` loop skips trailing initialization when called with `1`, while succeeding cleanly when called with `2`.
4. **String iteration**: `string` implements `Symbol.iterator`, yielding single-code-point strings (`ch: string`).
