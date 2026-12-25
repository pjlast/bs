# 21 — Symbols, Maps, Sets, and `Object` Utilities

This concept builds on `01_primitives_and_let` through `20_aliasing_and_alloc_updates`. It covers `Symbol`, global symbol registry (`Symbol.for` / `Symbol.keyFor`), well-known symbols (`Symbol.iterator`), symbol-keyed properties, `Map`, `Set`, `WeakMap`, `WeakSet`, and `Object` static helpers (`keys`, `values`, `entries`, `fromEntries`, `assign`, `freeze`, `groupBy`), plus `Map.groupBy`.

No user-defined `class`, custom `new` constructors, `async`/`await`, generators, or `try`/`catch` are used in `examples.js` (only built-in `Map`, `Set`, `WeakMap`, `WeakSet`).

## Built-in Collection & Utility Surface

| API | Purpose | Key Detail |
| --- | --- | --- |
| `Symbol("desc")` | Unique property key | Not a constructor (`new Symbol()` throws) |
| `Symbol.for` / `Symbol.keyFor` | Global symbol registry | Shared across realms by string key |
| `Map` | Ordered key-value store | Any key type; iterable as `[k, v]` pairs |
| `Set` | Ordered unique value store | Deduplicates by SameValueZero; spreadable |
| `WeakMap` / `WeakSet` | Weakly held object-keyed collections | Keys must be objects (or non-registered symbols) |
| `Object.freeze` | Shallow immutability | Preserves exact object shape |
| `Object.groupBy` / `Map.groupBy` | Grouping by key selector | ES2024 grouping utilities |

## Runtime Edge Cases

1. **`new Symbol("bad")`**: `Symbol` is a factory function, not a constructor; invoking it with `new` throws `TypeError`.
2. **`Object.freeze(null)`**: In ES2015+, `Object.freeze` returns primitive inputs (including `null`) unchanged, so dereferencing `.foo` on the result throws `TypeError`.
3. **Symbol keys are skipped by `Object.keys`**: Only enumerable string keys appear in `Object.keys` / `Object.entries`.

## What `bs` Infers

- `symbol` for `Symbol("desc")` and `Symbol.for(...)`.
- `boolean` for `.has`, `.delete`, and `number` for `.size`.
- Preserved exact object shape through `Object.freeze`.
- `errors.js` verifies `TypeError` for `new Symbol("bad")` and dereferencing `Object.freeze(null).foo`.
