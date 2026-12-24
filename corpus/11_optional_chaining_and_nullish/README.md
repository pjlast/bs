# 11 — Optional Chaining (`?.`) and Nullish Coalescing (`??`)

Optional chaining short-circuits property reads when the base is `null` or `undefined`, returning `undefined` instead of throwing a `TypeError`. Nullish coalescing (`??`) falls back only on `null` or `undefined` (preserving `0`, `""`, and `false`). Logical assignment operators (`??=`, `||=`, `&&=`) combine conditional checks with reassignment.

Only constructs from `01..11` are used in `examples.js`.

## Key Semantics

| Operator | Example | Result |
| --- | --- | --- |
| `?.` | `s?.length` on `string \| null` | `number \| undefined` |
| `?.` on `null`/`undefined` | `(null)?.anything` | `undefined` (no throw) |
| `?.[]` short-circuit | `n?.[side = 1]` when `n === null` | `side` stays `0` (index expression skipped) |
| `??` | `0 ?? 42` | `0` (only `null`/`undefined` trigger fallback) |
| `\|\|` | `0 \|\| 42` | `42` (all falsy values trigger fallback) |
| `??=` | `x ??= "fallback"` | Assigns only if `x` is `null` or `undefined` |
| `\|\|=` | `y \|\|= 99` | Assigns if `y` is falsy |
| `&&=` | `z &&= 1` | Assigns if `z` is truthy |

## Runtime Edge Cases

1. **Short-circuiting**: When the base of `?.` or `?.[]` is `null` or `undefined`, the rest of the chain is never evaluated, so side effects inside `[side = 1]` do not occur.
2. **Non-optional null/undefined reads (`errors.js`)**: Accessing `.length` on guaranteed `null` or `undefined` without `?.` throws a `TypeError` at runtime and is reported as a hard error by `bs`.
3. **`??` vs `||`**: Use `??` when `0` or `""` are valid values that should not be replaced by a default.
