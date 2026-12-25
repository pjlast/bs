# 23 — Prototypes and `new`

This concept covers ECMAScript's prototype-based object construction: ES5 constructor functions with `prototype` methods, `Object.create(proto)` delegation, constructor return-value override rules, `instanceof`, `new.target`, and non-constructor `TypeError`s.

## Key Rules

| Pattern | Runtime behavior |
| --- | --- |
| `new Point(3, 4)` | Allocates object linked to `Point.prototype`, runs `Point` with `this` bound to it |
| `Object.create(proto)` | Allocates empty object whose `[[Prototype]]` is `proto` |
| Explicit object return | `function Factory(v) { return { wrapped: v }; }` overrides the newly constructed `this` |
| Explicit primitive return | `function Prim(v) { this.v = v; return 42; }` ignores `42` and returns `this` |
| `x instanceof Point` | Walks `x`'s prototype chain checking for `Point.prototype` |
| `new.target` | Equals the constructor when invoked with `new`, or `undefined` on plain calls |

## Runtime Edge Cases

1. **Arrow functions are not constructors**: `new (() => ({}))()` throws `TypeError: ... is not a constructor`.
2. **`BigInt` cannot be called with `new`**: `new BigInt(10)` throws `TypeError: BigInt is not a constructor`.
3. **Non-callable values with `new`**: `const n = 42; new n()` throws `TypeError: n is not a constructor`.
