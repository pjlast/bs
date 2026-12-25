# 22 — `this` and Methods

This concept covers JavaScript's dynamic receiver binding (`this`) on object methods, the classic `const self = this` capture idiom, lexical `this` inheritance inside arrow functions, and explicit receiver binding via `Function.prototype.call`, `.apply`, and `.bind`.

## Key Rules

| Form | Receiver (`this`) | Example |
| --- | --- | --- |
| Method call | Object before `.` | `counter.inc()` → `this` is `counter` |
| Detached method (strict mode) | `undefined` | `const f = user.getName; f()` → `TypeError` |
| `const self = this` | Captured lexically in outer method | Nested `function () { return self.label; }` |
| Arrow inside method | Inherited lexically from enclosing method | `items.map((x) => this.factor * x)` |
| `fn.call(recv, a, b)` | Explicit `recv` | `greet.call({ name: "Grace" }, "hi")` |
| `fn.apply(recv, [a, b])` | Explicit `recv` | `sum.apply({ base: 10 }, [1, 2])` |
| `fn.bind(recv, a)` | Permanently bound `recv` | `const add5 = add.bind({ base: 5 })` |

## Runtime Edge Cases

1. **Detached method loses `this`**: Reading `const detached = user.getName` does not bind `this` to `user`. Calling `detached()` in strict mode (and ES modules) sets `this` to `undefined`, so `this.name` throws `TypeError`.
2. **Explicit `null` receiver via `.call(null)`**: In strict mode, `readX.call(null)` passes `null` verbatim as `this` (no global coercion), so `this.x` throws `TypeError`.
3. **Arrow functions ignore call-site `this`**: Arrow functions created inside a method lexically capture the method's `this` and are unaffected by how the arrow is subsequently invoked.
