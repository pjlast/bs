# 01 — Primitives and `let`

This concept sits at the very bottom of the `corpus/` curriculum. It covers JavaScript's **seven primitive value types**, `let` variable declarations, literal singleton inference in `bs`, and the IEEE-754 special numeric values (`NaN`, `Infinity`, `-0`).

No arithmetic operators, functions, control flow, objects, or classes are used here—only primitive literals, `let` bindings, `typeof` logging, and `console.log`.

## The 7 ECMAScript Primitive Types

| Primitive | Example | `typeof x` in JS | What `bs` infers |
| --- | --- | --- | --- |
| `number` | `1`, `3.14`, `-0`, `Infinity`, `NaN` | `"number"` | Literal singleton (`1`, `3.14`, `Infinity`, `NaN`) |
| `bigint` | `1n` | `"bigint"` | `bigint` |
| `string` | `""`, `"hello"` | `"string"` | `string` (widened on `let` binding) |
| `boolean` | `true`, `false` | `"boolean"` | `boolean` (widened on `let` binding) |
| `undefined` | `undefined` | `"undefined"` | `undefined` |
| `null` | `null` | `"object"` *(historical quirk)* | `null` |
| `symbol` | `Symbol("tag")` | `"symbol"` | `symbol` |

## Runtime Edge Cases

1. **`typeof null === "object"`**: A famous ECMAScript bug retained forever for backwards compatibility. `null` is still a primitive type, and `bs` tracks it strictly as `null` (never conflating it with object types).
2. **Signed zero (`-0`)**: IEEE-754 distinguishes `-0` from `+0`. At runtime `console.log(-0)` prints `-0`, while `typeof -0` is `"number"`.
3. **`NaN` and `Infinity`**: Both are global bindings representing IEEE-754 floating-point values, so `typeof NaN === "number"` and `typeof Infinity === "number"`.
4. **`BigInt` (`1n`)**: Arbitrary-precision integers are distinct from `number` (`typeof 1n === "bigint"`).
5. **`Symbol("tag")`**: Always produces a fresh unique primitive identity with `typeof sym === "symbol"`.

## What `bs` Infers

- Numeric literals and IEEE-754 special globals retain **exact singleton literal types** (`1`, `3.14`, `Infinity`, `NaN`).
- `string` and `boolean` literals widen to `string` and `boolean` when bound with `let` (mutable bindings).
- `undefined` and `null` remain distinct unit types (`undefined`, `null`).
- `bigint` and `symbol` infer their primitive types (`bigint`, `symbol`).
- Zero hard errors and zero `unknown`/`dynamic` collapses.
