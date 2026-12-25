# 19 — Destructuring

This concept builds on `01_primitives_and_let` through `18_arrays_and_tuples`. It covers object destructuring with renaming, default value semantics (`undefined` triggers default, `null` does not), nested object/array destructuring, array destructuring with elisions and rest elements, variable swapping, and parameter destructuring with defaults.

No classes, custom `new` constructors, `async`/`await`, generators, or `try`/`catch` are used in `examples.js`.

## Destructuring Rules

| Pattern | Example | Behavior |
| --- | --- | --- |
| Rename | `const { y: renamed } = obj` | Binds `renamed` to `obj.y` |
| Default | `const { a = 10, b = 20 } = src` | Uses default **only** when value is `undefined`, not `null` |
| Nested | `const { user: { id }, tags: [primary] } = data` | Recursively unpacks objects and arrays |
| Elision | `const [, second] = arr` | Skips index `0` |
| Rest | `const [head, ...tail] = arr` | Collects remaining elements into a new array |
| Swap | `[p, q] = [q, p]` | Evaluates RHS array first, then assigns |
| Parameter default | `function area({ w = 1, h = 1 } = {})` | Allows omitting argument and/or properties |

## Runtime Edge Cases

1. **`undefined` vs. `null` for defaults**: Destructuring `{ a: undefined, b: null }` with `{ a = 10, b = 20 }` binds `a` to `10` and keeps `b` as `null`.
2. **Destructuring `null` or `undefined`**: Even an empty pattern `const {} = undefined` throws `TypeError` because the RHS cannot be coerced to an object.
3. **Array destructuring a non-iterable**: `const [a] = 123` throws `TypeError` because numbers are not iterable.

## What `bs` Infers

- Exact bound types through renaming, defaults (`10` for `undefined`, `null` preserved for `null`), nesting, elisions, rest slices, and swaps.
- `number` for `area()` with parameter destructuring defaults.
- `errors.js` verifies `TypeError` for destructuring `null`, empty destructuring `undefined`, and array-destructuring a number.
