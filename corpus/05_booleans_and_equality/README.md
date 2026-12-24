# 05 — Booleans and Equality

This concept builds on `01_primitives_and_let` through `04_strings_and_templates`. It covers JavaScript's **truthiness/falsiness rules**, **strict (`===`/`!==`) and loose (`==`/`!=`) equality**, **relational comparisons (`<`, `<=`, `>`, `>=`)**, **value-preserving short-circuit logical operators (`&&`, `||`, `??`)**, and **logical assignment operators (`&&=`, `||=`, `??=`)**.

No `if` statements, loops, functions, objects, or classes are used here—only primitive expressions, `let`/`const` bindings, logical/comparison operators, and `console.log`.

## Truthiness & Falsiness

ECMAScript defines exactly **7 falsy primitive values** (8 if counting `-0` separately from `0`; plus `document.all` in browsers):
`false`, `0`, `-0`, `0n`, `""`, `null`, `undefined`, and `NaN`.

Every other primitive value—including `"0"`, `"false"`, `1`, `Infinity`, `-1n`, and `Symbol("x")`—is **truthy**.

| Operator | Meaning | Result type in `bs` |
| --- | --- | --- |
| `!x` | Logical NOT (coerces to boolean and negates) | `boolean` |
| `!!x` | Double negation (idiomatic `ToBoolean`) | `boolean` |

## Equality & Relational Operators

| Operator | Semantics | Subtle Edge Cases |
| --- | --- | --- |
| `===` / `!==` | Strict equality (no coercion) | `1 === "1"` is `false`; `-0 === 0` is `true`; `NaN === NaN` is `false`; `NaN !== NaN` is `true`; `null === undefined` is `false`; `1n === 1` is `false` |
| `==` / `!=` | Abstract (loose) equality (coerces) | `null == undefined` is `true`; `null == 0` is `false`; `undefined == 0` is `false`; `"1" == 1` is `true`; `0 == false` is `true`; `"" == 0` is `true`; `1n == 1` is `true`; `NaN == NaN` is `false` |
| `<`, `<=`, `>`, `>=` | Relational comparison | Strings compare by UTF-16 code units (`"abc" < "abd"` is `true`); any comparison with `NaN` is `false`; cross-type `1n < 2` is `true` |

All equality and relational comparisons produce `boolean`.

## Value-Preserving Short-Circuit Logical Operators

Unlike C or Java, JavaScript's `&&`, `||`, and `??` return **one of their operand values**, not a coerced boolean:

- `a || b`: returns `a` if `a` is truthy, otherwise `b` (`0 || 42` evaluates to `42`).
- `a && b`: returns `a` if `a` is falsy, otherwise `b` (`1 && 7` evaluates to `7`, `0 && 7` evaluates to `0`).
- `a ?? b`: returns `a` if `a` is neither `null` nor `undefined`, otherwise `b` (`0 ?? 42` evaluates to `0`, `null ?? 99` evaluates to `99`).

Chaining follows left-to-right short-circuit evaluation:
- `null ?? undefined ?? 123` evaluates to `123`.
- `1 && 2 && 3` evaluates to `3`.

## Logical Assignment Operators

| Operator | Equivalent short-circuit form | Example |
| --- | --- | --- |
| `x ??= v` | `x ?? (x = v)` | `let x = null; x ??= 10;` → `10` |
| `y ||= v` | `y \|\| (y = v)` | `let y = 0; y ||= 5;` → `5` |
| `z &&= v` | `z && (z = v)` | `let z = 1; z &&= 2;` → `2` |

## What `bs` Infers

- `!x` and `!!x` infer `boolean`.
- All `===`, `!==`, `==`, `!=`, `<`, `<=`, `>`, `>=` comparisons infer `boolean`.
- Value-preserving `||`, `&&`, and `??` narrow away falsy/truthy/nullish operands and preserve exact literal singletons (`42`, `0`, `99`, `7`, `123`, `3`).
- Logical assignments `??=`, `||=`, `&&=` update the binding with the assigned operand type when the trigger condition holds.
- Zero hard errors and zero `unknown`/`dynamic` collapses.
