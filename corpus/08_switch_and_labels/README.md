# 08 — `switch` and Labels

`switch` dispatches execution by comparing the discriminant against each `case` expression using **strict equality (`===`)**. Labeled blocks allow `break label` to exit an enclosing block early.

Only constructs from `01..08` are used in `examples.js`.

## Key Semantics

| Feature | Behavior |
| --- | --- |
| Strict `===` matching | `switch ("1") { case 1: ... }` does **not** match (`"1" === 1` is `false`) |
| Fallthrough | Omitting `break` continues execution into the next `case` body |
| `default` | Runs when no `case` clause matches (can appear anywhere) |
| Labeled block | `outer: { ... break outer; ... }` jumps to the end of `outer` |

## Runtime Edge Cases

1. **Strict equality**: Unlike `==`, `switch` never coerces types between the discriminant and `case` expressions.
2. **Fallthrough grouping**: Stacking `case 1: case 2:` lets multiple values share a single handler.
3. **Flow-sensitive assignment & early `break`**: Assigning a binding or object field across `switch` cases and `default`—including guarded early `if (x === 1) break;` inside a `case`—preserves per-path guards so concrete call sites prune unreachable exits and catch guaranteed uninitialized reads (`errors.js`).
4. **Labeled `break`**: Breaking out of a labeled block (even from inside a nested `switch` or loop) skips the remaining statements in that block cleanly.
