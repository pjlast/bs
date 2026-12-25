# 18 — Arrays and Tuples

This concept builds on `01_primitives_and_let` through `17_object_literals_and_props`. It covers fixed tuple literals with exact indexed reads, out-of-bounds reads yielding `undefined`, `.length`, mutable arrays with `.push()` growth, heterogeneous arrays, array spread, core `Array.prototype` methods (`map`, `filter`, `reduce`, `find`, `some`, `every`, `includes`, `indexOf`, `at`, `slice`, `join`, `flat`), `Array.isArray` narrowing, `for..of`, and `for..in`.

No destructuring, classes, custom `new` constructors, `async`/`await`, generators, or `try`/`catch` are used in `examples.js`.

## Array & Tuple Operations

| Feature | Example | Result |
| --- | --- | --- |
| Tuple read | `pair[0]`, `pair[1]` | Exact element type at known index |
| Out-of-bounds | `pair[5]` | `undefined` (no crash) |
| Growth | `nums.push(1)` | Mutates array and widens element type |
| Spread | `[...a, ...b]` | Concatenates iterable elements |
| `Array.isArray` | `if (Array.isArray(x))` | Narrows to array type |
| `for..of` | `for (const item of nums)` | Iterates element values |
| `for..in` | `for (const idx in pair)` | Iterates enumerable string keys |

## Runtime Edge Cases

1. **Out-of-bounds indexing**: Reading past the end of an array yields `undefined` rather than throwing.
2. **Spreading a non-iterable**: `[...42]` throws `TypeError` because numbers do not implement the iteration protocol.
3. **Indexing `undefined`**: Reading `a[0]` when `a` is `undefined` throws `TypeError`.
4. **`for..in` yields string keys**: Array indices produced by `for..in` are strings (`"0"`, `"1"`), not numbers.

## What `bs` Infers

- Fixed tuple element singletons (`10`, `string`) for constant-index reads and `undefined` for out-of-bounds reads.
- Element-preserving combinator types for `map`, `filter`, `flat`, `slice`, `find`, `at`, `toSorted`, `toReversed`, `toSpliced`, `with`, `findLast`, and `concat` (no `dynamic` collapse).
- Mutating `pop()` / `shift()` returning `T | undefined`, `unshift()` returning `number`, and `splice()` returning `T[]`.
- Preserved element types through `.GetProp` parameter array calls (`bag.items.map(...).pop()`) and closure-captured `unshift`/`shift` stacks.
- `number` for `.length`, `indexOf`, and numeric reductions; `boolean` for `includes`, `some`, and `every`.
- Narrowed array access inside `Array.isArray` branches.
- `errors.js` verifies `TypeError` for spreading a non-iterable number, indexing `undefined`, calling `.push()` on `null`, and calling `.pop()` on `undefined`.
