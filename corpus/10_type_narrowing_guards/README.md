# 10 — Type Narrowing Guards

`bs` uses a unified 3-valued Kleene guard algebra (`AlwaysTrue | AlwaysFalse | Either`) to refine union types inside conditional branches. Because `10` precedes functions (`12`), objects (`17`), and classes (`24`), every union here is constructed with `if / else` or `?:` over primitive values.

Only constructs from `01..10` are used in `examples.js`.

## Supported Guards

| Guard Form | Example | Effect |
| --- | --- | --- |
| `typeof` | `typeof v === "number"` | Refines primitive members; `typeof null === "object"` does **not** exclude `null` |
| Strict `null` check | `v === null` / `v !== null` | Adds/removes only `null` |
| Loose nullish check | `v == null` / `v != null` | Adds/removes **both** `null` and `undefined` |
| Strict literal check | `code === 200` / `code !== 200` | Isolates/excludes exact literal singleton |
| Truthiness | `if (n)` | Excludes `0`, `NaN`, `""`, `false`, `null`, `undefined` in true arm; keeps `0`/`NaN` in false arm |
| Loose `==` | `v == 1` | Does **not** unsoundly rule out `"1"` |
| De Morgan / `&&` | `!(x === null \|\| x === undefined)` | Distributes negation across boolean connectives |
| Derived local boolean | `const ok = x !== null; if (ok) { ... }` | Propagates guard facts stored in immutable boolean locals |
| Numeric intervals & exclusions | `x >= 0 && x < 10 && x !== 4` | Displays proven bounds & exclusions (`number (x >= 0, x < 10, x !== 4)`) and propagates `+`, `-`, `*`, `/`, and unary `-` (`x * 2 -> number (scaled > 10)`, `-x -> number (flipped < -5)`) |
| `Number.isNaN` / `Number.isFinite` | `!Number.isNaN(x)` | Tracks non-`NaN` provenance (`number (!Number.isNaN(x))`) and upgrades `!(x > 5)` to `number (x <= 5)` |

## Subtle Edge Cases

1. **`typeof null === "object"`**: Because `null` reports `"object"` at runtime, `typeof v === "object"` keeps `null` in the narrowed type rather than falsely claiming `v` is non-null.
2. **Falsy numbers & strings**: `0`, `NaN`, and `""` are falsy, so `if (n)` refines `number(0) | number(5)` to `number: 5` in the true arm and `number: 0` in the false arm, and `if (s)` on wide `string` proves `string (s !== "")`.
3. **IEEE-754 `NaN` comparisons**: In JavaScript `!(x > 5)` is `true` when `x` is `NaN`, so `bs` displays `number (!(x > 5))` unless `!Number.isNaN(x)` (or a positive ordering bound) is also proven, in which case it simplifies to `number (x <= 5)`.
4. **Loose equality (`==`)**: `"1" == 1` evaluates to `true` in JavaScript, so `bs` must not discard `"string"` on `v == 1`.
