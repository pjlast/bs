# 14 — Closures and Capture

This concept covers lexical scoping, closures capturing outer bindings, deferred mutation of captured variables, factory/stateful closures, dead code after `return`, and block-scoped `let` per-iteration capture vs function-scoped `var`.

## Key Rules

| Scenario | Behavior | What `bs` infers |
| --- | --- | --- |
| Declaring a mutating closure | Does **not** execute its body yet | `x` remains `1` before `mutate()` |
| Calling a mutating closure | Applies the mutation to the captured binding | `x` becomes `string` after `mutate()` |
| Arrow outer mutation | `reset = () => { x = 99; }; reset();` | `x` becomes `99` |
| Conditional outer mutation | `if (flag) { x = true; }` | Preserves soundness without false errors |
| Factory closure | `makeAdder(10)(5)` | `15` |
| Stateful counter | `let n = start; return () => { n = n + 1; return n; };` | Widens unbounded cyclic recurrence to `number` (`() => number`) |
| Dead code after `return` | `return 7; return "unreachable";` | `7` |
| `for (let i = ...)` capture | Fresh binding per iteration | Prints `0 1 2` |
| `for (var j = ...)` capture | One shared binding across iterations | Prints `3 3 3` |

## Runtime Edge Cases

1. **Declaration vs invocation**: Defining `function mutate() { x = "hello"; }` creates a closure that *may* mutate `x` when called, but until `mutate()` is actually invoked, `x` still holds `1`.
2. **Loop variable capture**: `for (let i = 0; i < 3; i++)` creates a distinct lexical binding per iteration so captured closures observe `0`, `1`, and `2`. By contrast, `var j` is function-scoped and shared, so all closures observe `3` after the loop ends.
