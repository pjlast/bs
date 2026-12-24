# 15 — Recursion and Mutual Calls

This concept covers direct self-recursion, mutual recursion between functions, and the untyped higher-order **Y-combinator** to verify cycle termination and fixed-point convergence in `bs`.

## Key Rules

| Pattern | Example | Result | What `bs` infers |
| --- | --- | --- | --- |
| Direct recursion | `factorial(5)` | `120` | `number` |
| Branching recursion | `fib(6)` | `8` | `number` |
| Mutual recursion | `isEven(4)` / `isOdd(4)` / `isEven(3)` | `true` / `false` / `false` | `boolean` |
| Y-combinator | `const Y = (f) => ((x) => x(x))((x) => f((y) => x(x)(y)));` | `yFact(5) === 120` | Terminates cleanly with 0 errors |

## Runtime Edge Cases

1. **Self-application cycles**: The untyped Y-combinator (`x => x(x)`) creates a cyclic type constraint graph with no syntactic base annotation. `bs` must terminate with bounded stack and work via coinductive cycle caches rather than overflowing or looping indefinitely.
2. **Mutual recursion**: `isEven` and `isOdd` reference each other before both bodies have finished lowering; hoisting ensures both bindings exist throughout the SCC.
