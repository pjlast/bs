# 03 — Arithmetic and `BigInt`

This concept builds on `01_primitives_and_let` and `02_const_and_scoping`. It covers ECMAScript numeric operators (`+`, `-`, `*`, `/`, `%`, `**`), unary `+`/`-`, IEEE-754 special arithmetic (`Infinity`, `-Infinity`, `NaN`), implicit numeric coercions, compound assignments (`+=`, `-=`, `*=`), prefix/postfix `++`/`--`, and `BigInt` arithmetic including mixing errors.

No functions, control flow, objects, or classes are used in `examples.js`.

## Operators & Literal Folding

| Expression | Runtime value | `bs` type |
| --- | --- | --- |
| `1 + 2` | `3` | `3` |
| `10 - 3` | `7` | `7` |
| `6 * 7` | `42` | `42` |
| `15 / 2` | `7.5` | `7.5` |
| `17 % 5` | `2` | `2` |
| `2 ** 10` | `1024` | `1024` |
| `1 / 0` | `Infinity` | `Infinity` |
| `-1 / 0` | `-Infinity` | `-Infinity` |
| `0 / 0` | `NaN` | `NaN` |
| `10 % 0` | `NaN` | `NaN` |
| `"10" / 2` | `5` | `5` |
| `"hello" / 2` | `NaN` | `NaN` |
| `NaN ** 0` | `1` | `1` |
| `1 ** Infinity` | `NaN` | `NaN` |
| `10n / 3n` | `3n` *(truncated toward zero)* | `bigint` |

## Runtime Edge Cases

1. **Unary `+` and `-`**: `+true === 1`, `+false === 0`, `+null === 0`, `-true === -1`, `+"123" === 123`, `+"hello" === NaN`.
2. **Numeric coercions (`StringToNumber` / `ToNumber`)**: `-`, `*`, `/`, `%`, and `**` coerce operands via `ToNumber` (`10 - true === 9`, `10 - null === 10`, `10 - undefined === NaN`, `"6" * "7" === 42`, `"10" / 2 === 5`, `"hello" / 2 === NaN`, `"" - 1 === -1`).
3. **`BigInt` division truncates**: `10n / 3n === 3n` (no floating-point result).
4. **No implicit `BigInt` ↔ `number` mixing**: `1n + 1`, `10 - 1n`, `2n * 3`, and unary `+1n` all throw `TypeError` in V8.

## What `bs` Infers

- Literal arithmetic folds to exact numeric singletons (`3`, `7`, `42`, `7.5`, `2`, `1024`, `Infinity`, `-Infinity`, `NaN`).
- `BigInt` arithmetic stays `bigint`.
- `errors.js` verifies `TypeError` for `1n + 1`, `10 - 1n`, `2n * 3`, and `+1n`.
