# 28 — Exception Rows & Call-Site Guard Pruning

One of `bs`'s flagship features is **guarded exception rows**: every `throw` inside a function records its enclosing path predicate. At a call site, concrete arguments are substituted into those predicates; any `throw` whose guard evaluates to `AlwaysFalse` is pruned from the caller's exception row.

Only constructs from `01..28` are used in `examples.js`.

## Key Semantics

| Pattern | Example | What `bs` Proves |
| --- | --- | --- |
| Guarded throw row | `function divide(a, b) { if (b === 0) throw new RangeError("div by zero"); return a / b; }` | `divide` carries `@throws: RangeError` |
| Safe concrete call | `divide(10, 2)` | Guard `b === 0` is `AlwaysFalse` -> exception row pruned to `never` (`@no-error`) |
| Disjunctive DNF guard | `if (typeof s !== "string" \|\| idx < 0) throw new TypeError("bad")` | Guard pruned when called with `("abc", 1)` |
| Implicit assertion contract | `function assertNonNull(x) { if (x == null) throw new TypeError("missing"); }` | Calling `assertNonNull(maybeStr)` narrows `maybeStr` to `string` in the continuation |
| Transitive throw | `function compute(x) { return divide(100, x); } compute(0)` | Propagates `RangeError` with multi-span blame |

## Runtime Edge Cases

1. **Polymorphic call-site isolation**: Calling `divide(10, 0)` (throws `RangeError`) must never pollute `divide(10, 2)` (safe, returns `5`).
2. **DNF multi-parameter guards**: Both sides of `||` must be provably `AlwaysFalse` for the throw to be pruned.
3. **Assertion continuation narrowing**: Plain JavaScript functions that throw when `x == null` act as assertion guards without requiring TypeScript `asserts x` annotations.

## What `bs` Infers

- `divide` has exception row `RangeError`.
- `divide(10, 2)` evaluates to `5` with no error.
- Infinite-domain numeric guards (`typeof x === "number" && x > 0` and `typeof x === "number" && x !== 0`) prune `b === 0` throws with zero diagnostics under `strict_throws: true`, while `x >= 0` and `!(x > 0)` remain sound and still report `RangeError` when `0` is passed.
- `sliceAt("abc", 1)` prunes the `TypeError` row.
- `assertNonNull(maybeStr)` narrows `maybeStr` to `string`.
- `divide(10, 0)`, `assertNonNull(null)`, and `compute(0)` in `errors.js` emit Tier-1 hard errors.
