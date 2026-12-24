# 16 — Polymorphism and Callbacks

This concept covers **let-polymorphism** with strict call-site isolation, polymorphic operator functions, higher-order generic combinators (`applyTo`, `twice`, `compose`, `pipe`), `Function.prototype.call` / `.apply` / `.bind` partial application, and polymorphic crash isolation in `errors.js`.

## Key Rules

| Pattern | Example | What `bs` infers |
| --- | --- | --- |
| Call-site isolation | `id(42)`, `id("hi")`, `id(null)` | `42`, `string`, `null` (no cross-call pollution) |
| Polymorphic operator | `add(2, 3)`, `add("a", "b")` | `5`, `string` |
| Callback passing | `applyTo(5, (n) => n * 2)` | `10` |
| Repeated callback | `twice((n) => n + 1, 10)` | `12` (Rank-2 per-call callback instantiation) |
| Composition | `compose((n) => n + 1, (n) => n * 2)(4)` | `9` |
| Pipeline | `pipe(3, (n) => n * 2, (n) => n + 10)` | `16` |
| `.call` / `.apply` / `.bind` | `add3.call(null, 1, 2, 3)`, `add3.apply(null, [4, 5, 6])`, `add3.bind(null, 10)(20, 5)` | `6`, `number`, `35` |

## Runtime Edge Cases

1. **Strict call-site isolation**: Instantiating `id` at `id(42)` must never widen `id("hi")` or `id(null)` to a union.
2. **Polymorphic crash isolation (`errors.js`)**:
   - `invoke((n) => n + 1, 5)` succeeds, while `invoke(42, 5)` throws `TypeError` (`cannot call`).
   - `add(1n, 2)` throws `TypeError` because JavaScript forbids mixing `bigint` and `number` with `+`.
