# 04 — Strings and Template Literals

This concept builds on `01_primitives_and_let` through `03_arithmetic_and_bigint`. It covers single- and double-quoted string literals, escape sequences (`\n`, `\t`, `\u0041`, `\x42`), Unicode emoji, `.length`, character indexing, `+` string concatenation and primitive-to-string coercions, compound `+=`, and template literals (including multi-line and nested templates).

No functions, control flow, objects, or classes are used in `examples.js`.

## String Operations & Coercions

| Expression | Runtime value | `bs` type |
| --- | --- | --- |
| `"hello".length` | `5` | `number` |
| `"abc"[0]` | `"a"` | `string` |
| `"hello " + "world"` | `"hello world"` | `string` |
| `"count: " + 5` | `"count: 5"` | `string` |
| `1 + "2"` | `"12"` | `string` |
| `"flag: " + true` | `"flag: true"` | `string` |
| `"empty: " + null` | `"empty: null"` | `string` |
| `"undef: " + undefined` | `"undef: undefined"` | `string` |
| `"big: " + 99n` | `"big: 99"` | `string` |
| `` `sum=${1 + 2}` `` | `"sum=3"` | `string` |

## Runtime Edge Cases

1. **`"big: " + 99n` succeeds**: Unlike numeric arithmetic, string concatenation converts `BigInt` to its decimal string (`"big: 99"`) without throwing.
2. **UTF-16 `.length` for emoji**: `"🚀".length` is `2` because JavaScript strings are sequences of UTF-16 code units.
3. **`Symbol` cannot implicitly coerce to string**: Both `Symbol("s") + "!"` and `` `${Symbol("s")}` `` throw `TypeError: Cannot convert a Symbol value to a string` in V8.

## What `bs` Infers

- All string literals, concatenations, compound `+=`, and template literals infer `string`.
- `.length` on a string infers `number`.
- `errors.js` verifies `TypeError` for `Symbol("s") + "!"` and `` `${Symbol("s")}` ``.
