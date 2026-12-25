# 26 — Iterators and Generators

This concept covers ECMAScript's iteration protocol (`[Symbol.iterator]`), generator functions (`function*`), `yield` and early `return`, `yield*` delegation to arrays and other generators, `.next()` returning `{ value, done }`, and consuming generators via `for..of` and array spread (`[...gen()]`).

## Key Rules

| Form | Behavior |
| --- | --- |
| `{ [Symbol.iterator]() { return { next() { ... } }; } }` | Custom iterable compatible with `for..of` and `[...x]` |
| `function* gen() { yield 1; yield 2; }` | Returns a generator object implementing both iterator & iterable protocols |
| `yield* other` | Delegates iteration to an array or nested generator |
| `return v` inside generator | Terminates iteration with `{ value: v, done: true }` |
| `const step = it.next()` | Returns `{ value, done }` |
| `for (const v of gen())` / `[...gen()]` | Consumes yielded values until `done: true` |

## Runtime Edge Cases

1. **Generator functions are not constructors**: `function* gen() { yield 1; } new gen();` throws `TypeError: gen is not a constructor`.
