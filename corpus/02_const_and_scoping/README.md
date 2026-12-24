# 02 — `const`, `let`, `var`, and Scoping

This concept builds on `01_primitives_and_let`. It covers immutable `const` bindings, flow-sensitive `let` reassignment across primitive types, uninitialized `let` declarations, `var` hoisting and re-declaration, nested lexical `{ ... }` block scoping and shadowing, and the Temporal Dead Zone (TDZ).

No operators, functions, control flow, objects, or classes are used in `examples.js`—only declarations, reassignments, block scopes, `typeof`, and `console.log`.

## Binding Forms & Scoping Rules

| Binding | Scope | Hoisting | Re-assignment | Re-declaration in same scope |
| --- | --- | --- | --- | --- |
| `const` | Block | Hoisted into TDZ | Disallowed (`TypeError`) | Syntax error |
| `let` | Block | Hoisted into TDZ | Allowed (flow-sensitive) | Syntax error |
| `var` | Function / Global | Hoisted and initialized to `undefined` | Allowed | Allowed |

## Runtime Edge Cases

1. **Flow-sensitive `let` reassignment**: A single `let` binding can hold values of completely different primitive types over time (`number` → `string` → `boolean` → `null` → `bigint`).
2. **Uninitialized `let`**: Reading a `let uninit;` after its declaration yields `undefined` until it is assigned.
3. **`var` hoisting**: Reading a `var` binding before its initializer executes does **not** throw—it evaluates to `undefined`. Re-declaring `var` in the same scope overwrites the binding.
4. **Block scoping and shadowing**: A `let` inside `{ ... }` shadows an outer binding of the same name without modifying it.
5. **Temporal Dead Zone (TDZ)**: Reading a `let` or `const` inside its block before its declaration executes throws `ReferenceError`.
6. **`const` reassignment**: Assigning to a `const` binding throws `TypeError`.

## What `bs` Infers

- `const` primitive bindings preserve exact numeric literal singletons (`3.14159`), `string`, `boolean`, `bigint`, and `null`.
- Point-in-time reads of a reassigned `let` binding reflect the **exact type assigned most recently** (`1` → `string` → `boolean` → `null` → `bigint`).
- Uninitialized `let` is `undefined` until assigned (`7`).
- Nested block shadowing keeps the inner and outer binding types strictly separated (`string` inside, `100` outside).
- `errors.js` verifies `TypeError` for `const` reassignment and `ReferenceError` for TDZ reads of `let` and `const`.
