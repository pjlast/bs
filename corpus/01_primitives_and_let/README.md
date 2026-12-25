# 01 — Primitives and `let`

This concept sits at the very bottom of the `corpus/` curriculum. It covers JavaScript's **seven primitive value types**, `let` variable declarations, literal singleton inference in `bs`, and the IEEE-754 special numeric values (`NaN`, `Infinity`, `-0`).

No arithmetic operators, functions, control flow, objects, or classes are used here—only primitive literals, `let` bindings, `typeof` logging, and `console.log`.

## The 7 ECMAScript Primitive Types

| Primitive | Example | `typeof x` in JS | What `bs` displays |
| --- | --- | --- | --- |
| `number` | `1`, `3.14`, `-0`, `Infinity`, `NaN` | `"number"` | `number: 1`, `number: 3.14`, `number: Infinity`, `number: NaN` |
| `bigint` | `1n` | `"bigint"` | `bigint` |
| `string` | `""`, `"hello"` | `"string"` | `string: ""`, `string: "hello"` |
| `boolean` | `true`, `false` | `"boolean"` | `boolean: true`, `boolean: false` |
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

- Primitive singletons pair their **base primitive sort** with their **known runtime value** (`number: 1`, `number: 3.14`, `number: Infinity`, `number: NaN`, `string: "hello"`, `boolean: true`).
- `undefined` and `null` remain distinct unit types (`undefined`, `null`).
- `bigint` and `symbol` infer their primitive types (`bigint`, `symbol`).
- Zero hard errors and zero `unknown`/`dynamic` collapses.
