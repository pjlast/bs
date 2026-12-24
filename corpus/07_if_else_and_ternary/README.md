# 07 — `if` / `else` and Ternary (`?:`)

Control flow branches allow a program to choose between paths based on a condition. `bs` models branch reachability, flow-sensitive variable updates, split initialization, and dead-branch pruning using a 3-valued guard algebra.

Only constructs from `01..07` are used in `examples.js`.

## Key Semantics

| Construct | Example | Runtime Behavior |
| --- | --- | --- |
| `if` / `else` | `if (cond) { a = 1; } else { a = 2; }` | Executes exactly one arm based on `ToBoolean(cond)` |
| `else if` | `if (c1) { ... } else if (c2) { ... } else { ... }` | Sequential chain; first truthy condition wins |
| Conditional `?:` | `cond ? exprA : exprB` | Evaluates `exprA` if truthy, else `exprB` |
| Split initialization | `let split; if (cond) { split = 10; } else { split = 20; }` | Exhaustive initialization removes initial `undefined` |
| Single-arm update | `let single = 1; if (cond) { single = 99; }` | Joins prior binding (`1`) with arm update (`99`) -> `1 \| 99` |
| Dead branch | `let y = 10; if (y < 10) { y = 5; }` | Condition is `AlwaysFalse`; body writes and crashes are pruned |

## Runtime Edge Cases

1. **Exhaustive split initialization**: When a `let` binding starts uninitialized (`undefined`) and every reachable branch assigns a value before merge, the post-branch type contains **only** the assigned union (`10 | 20`), with `undefined` excluded.
2. **Dead-branch pruning**: When `bs` proves a branch predicate is `AlwaysFalse`, neither mutations inside the dead branch (`y = 5`) nor potential runtime crashes (`(123)()`) may leak into the surrounding scope or trigger Tier-1 hard errors.
3. **Ternary with known condition**: `(10 > 3) ? 100 : "unreachable"` evaluates only the true arm and prunes the unreachable `"unreachable"` branch.
4. **Guaranteed branch throw** (`errors.js`): When a branch guard is `AlwaysTrue` and throws unconditionally (`if (x === 1) { throw new RangeError(...); }`), `bs` reports an uncaught `RangeError`.

## What `bs` Infers

- Dead-branch arithmetic preserves exact literal types (`y` stays `10` after `if (y < 10) { y = 5; }`).
- Dead-branch crashes emit zero hard errors (`@no-error`).
- Split initialization joins to `10 | 20` without `undefined`.
- Single-arm conditional reassignment joins to `1 | 99`.
- Constant-condition ternary prunes the dead branch to `100`.
