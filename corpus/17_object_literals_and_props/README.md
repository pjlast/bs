# 17 — Object Literals and Properties

This concept builds on `01_primitives_and_let` through `16_polymorphism_and_callbacks`. It covers object literals, property shorthand, string and numeric keys, computed property keys, object spread, stepwise local builder strong updates, reading missing properties on closed objects, the `in` operator for property-existence narrowing, optional chaining on nested objects, and correlated lookup-table dispatch.

No arrays (outside `console.log` args), destructuring, classes, custom `new` constructors, `async`/`await`, generators, or `try`/`catch` are used in `examples.js`.

## Object Forms & Property Semantics

| Form | Example | Runtime Behavior |
| --- | --- | --- |
| Property literal | `{ x: 1, y: "hi" }` | Closed object with known own properties |
| Shorthand | `{ a, b }` | Copies lexical bindings as same-named keys |
| String / numeric keys | `{ "k-1": 10, 0: "zero" }` | Keys are coerced to strings (`"0"`) |
| Computed key | `{ ["k" + 1]: 10 }` | Evaluates key at runtime; opens object shape |
| Spread | `{ ...base, z: true }` | Shallow-copies enumerable own properties; later keys win |
| Missing read | `empty.missing` | Evaluates to `undefined` without throwing |
| `in` check | `"tag" in obj` | True if property exists on object or prototype chain |
| Optional chaining | `user?.profile?.age` | Short-circuits to `undefined` on `null` or `undefined` |

## Runtime Edge Cases

1. **Missing property on a closed object**: Reading a non-existent key yields `undefined` instead of throwing. Calling it (`o.missing()`) throws `TypeError`.
2. **Reading or writing on `null`/`undefined`**: Accessing `o.x` or assigning `o.x = 1` when `o` is `null` throws `TypeError`.
3. **Computed property keys**: Dynamic keys prevent knowing the full closed key set statically, so the object opens rather than claiming missing keys are strictly `undefined`.
4. **`in` on a primitive**: `"a" in 42` throws `TypeError` because the right-hand side must be an object.
5. **Correlated lookup-table dispatch**: Indexing a handler table by a discriminant property (`handlers[msg.kind](msg.val)`) preserves soundness across variants.

## What `bs` Infers

- Exact object shapes and singleton number fields (`{ height: 20, width: 10 }`) for literals, shorthand, spread, and stepwise local builder strong updates.
- `undefined` for missing property reads on closed objects.
- Narrowed object types inside `"tag" in unknownObj` branches.
- Nullable / `undefined`-unioned results for optional chaining (`user?.profile?.age`).
- `errors.js` verifies `TypeError` for property reads/writes on `null`, calling a missing property on a closed object, and using `in` on a primitive.
