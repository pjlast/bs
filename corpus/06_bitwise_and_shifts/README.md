# 06 — Bitwise and Shifts

This concept builds on `01_primitives_and_let` through `05_booleans_and_equality`. It covers **32-bit signed/unsigned bitwise operations on `number`**, **arbitrary-precision bitwise operations on `BigInt`**, **compound bitwise assignment operators**, and the **`TypeError`s** thrown when applying `>>>` to `BigInt` or mixing `BigInt` with `number` in bitwise/shift operators.

In `examples.js`, no `if` statements, loops, functions, objects, or classes are used—only primitives, `let` bindings, bitwise/shift operators, and `console.log`. (`errors.js` wraps each isolated crash case in a function per the `corpus/` harness contract.)

## 32-bit `number` Bitwise Operators

JavaScript converts `number` operands to 32-bit integers via `ToInt32` (or `ToUint32` for `>>>`), and shift counts are masked modulo 32 (`shift & 0x1f`):

| Expression | Result | Note |
| --- | --- | --- |
| `0b1100 & 0b1010` | `8` | Bitwise AND |
| `0b1100 \| 0b1010` | `14` | Bitwise OR |
| `0b1100 ^ 0b1010` | `6` | Bitwise XOR |
| `~0` | `-1` | Bitwise NOT (two's complement) |
| `1 << 10` | `1024` | Left shift |
| `-8 >> 1` | `-4` | Arithmetic (sign-propagating) right shift |
| `-1 >>> 0` | `4294967295` | Logical (zero-fill) right shift (`ToUint32`) |
| `3.9 \| 0` | `3` | Classic truncation-toward-zero idiom (`ToInt32`) |

## Arbitrary-Precision `BigInt` Bitwise Operators

`BigInt` supports `&`, `|`, `^`, `~`, `<<`, and `>>` with arbitrary precision (two's complement semantics for negative values), but does **not** support unsigned right shift `>>>`:

| Expression | Result | Type in `bs` |
| --- | --- | --- |
| `0xffn & 0x0fn` | `15n` | `bigint` |
| `1n << 100n` | `1267650600228229401496703205376n` | `bigint` |
| `~0n` | `-1n` | `bigint` |
| `5n ^ 3n` | `6n` | `bigint` |
| `4n \| 1n` | `5n` | `bigint` |
| `-8n >> 1n` | `-4n` | `bigint` |

## Compound Bitwise Assignments

- `number`: `&=`, `|=`, `^=`, `<<=`, `>>=`, `>>>=`
- `bigint`: `&=`, `|=`, `^=`, `<<=`, `>>=` (`>>>=` is not valid for `bigint`)

## Runtime `TypeError` Cases (`errors.js`)

1. `1n >>> 1n` — `BigInt` has no fixed bit width, so unsigned right shift throws `TypeError: BigInts have no unsigned right shift, use >> instead`.
2. `1n & 1` — Mixing `BigInt` and `number` in `&` throws `TypeError`.
3. `1 | 1n` — Mixing `number` and `BigInt` in `|` throws `TypeError`.
4. `1n << 2` — Mixing `BigInt` and `number` in `<<` throws `TypeError`.

## What `bs` Infers

- Constant 32-bit `number` bitwise and shift expressions fold to their exact singleton integer literals (`8`, `14`, `6`, `-1`, `1024`, `-4`, `4294967295`, `3`).
- `BigInt` bitwise and shift expressions infer `bigint`.
- All four invalid `BigInt` bitwise/shift operations emit guaranteed Tier-1 `TypeError` diagnostics mentioning `bigint`.
