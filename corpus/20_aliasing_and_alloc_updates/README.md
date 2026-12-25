# 20 — Aliasing, Ownership, and Allocation Updates

This concept builds on `01_primitives_and_let` through `19_destructuring`. It showcases how `bs` tracks heap allocations (`AllocId`), performs strong vs. weak updates, handles container and closure escapes, defers reads of forward-attached properties, and narrows property places through its Place-Refinement Overlay.

No classes, custom `new` constructors, `async`/`await`, generators, or `try`/`catch` are used in `examples.js`.

## Ownership & Refinement Rules

| Scenario | Ownership State | Effect on Property Type |
| --- | --- | --- |
| Local unaliased write | Unique (`AllocId`) | **Strong update**: old type is replaced (`1` → `string`) |
| Stored into container | `AliasedOrEscaped` | **Weak update**: new type unions with old (`1 \| string`) |
| Captured by closure | `AliasedOrEscaped` | Weak update + deferred forward-attached property reads |
| Property guard (`o.cb !== null`) | Place refinement | Narrows `o.cb` until invalidated by a write or impure call |

## Runtime Edge Cases

1. **Aliasing via array**: Assigning `list[0].v = "aliased"` mutates the same heap object referenced by `item`, so `item.v` becomes `"aliased"` (and statically must widen to `1 | string`).
2. **Forward-attached namespace properties**: A closure defined before `ns.config = { port: 8080 }` still reads `8080` when invoked later.
3. **Refinement invalidation on write**: Checking `if (obj.x !== null)` and then assigning `obj.x = null` invalidates the refinement; reading `obj.x.foo` afterwards throws `TypeError`.
4. **Calling `null` or dereferencing missing nested property**: Calling `box.fn()` when `fn` is `null` or reading `o.missing.deep` inside a closure throws `TypeError`.

## What `bs` Infers

- Strong update replaces `1` with `string` on uniquely owned `o.v`.
- Weak update widens `item.v` to `1 | string` after container escape into `list`.
- Deferred allocation read resolves `ns.run()` to `8080` after `ns.config` is attached.
- Place refinement narrows `holder.cb` to callable inside `if (holder.cb !== null)`, returning `42`.
- Conditional heap property writes across `if` / `if-else` preserve `undefined | (() => 99)` on `condObj.fn` and isolate polymorphic `maybeAttach(true)` / `maybeAttach(false)` calls.
- Factory return object dynamic-property isolation ensures `itemA.extra = "only-a"` does not pollute sibling call `itemB.extra` (`undefined`).
- `errors.js` verifies `TypeError` for refinement invalidation via `obj.x = null`, calling a `null` property, reading a nested property off a missing outer property inside a closure, calling a conditionally uninitialized method (`if (false) o.fn = ...`), and calling a missing method in the `else` branch.
