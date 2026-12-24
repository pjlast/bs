# 12 — Functions and Returns

This concept introduces JavaScript's core callable forms—**hoisted `function` declarations**, **function expressions**, and **arrow functions** (expression-body and block-body)—along with implicit `undefined` returns, early-return narrowing, dead code after unconditional `return`, and guaranteed non-callable `TypeError`s.

## Key Rules

| Form | Hoisted? | Example | What `bs` infers |
| --- | --- | --- | --- |
| Declaration | Yes | `double(5); function double(n) { return n * 2; }` | `10` |
| Function expression | No (TDZ for `const`/`let`) | `const square = function (n) { return n * n; };` | `16` |
| Expression-body arrow | No | `const addOne = (n) => n + 1;` | `10` |
| Block-body arrow | No | `const greet = (name) => { return "hello " + name; };` | `string` |
| Implicit return | — | `function noop() {}` | `undefined` |
| Early return | — | `if (n === 0) return "zero"; return 1;` | `"zero"` on `0`, `1` on `7` |
| Dead code after `return` | — | `return 42; return "dead";` | `42` |

## Runtime Edge Cases

1. **Function declaration hoisting**: Unlike `const`/`let` function expressions and arrows, `function double(n) { ... }` is initialized before top-level execution begins, so calling `double(5)` above its declaration works at runtime.
2. **Implicit `undefined`**: Falling off the end of a function body returns `undefined`.
3. **Unreachable statements after `return`**: Any statement following an unconditional `return` is dead code and never contributes to the return type.
4. **Calling non-callables (`errors.js`)**: Calling `42()`, `null()`, or `noop()()` (which calls `undefined`) throws `TypeError` in V8 and is flagged by `bs` as a Tier-1 hard error.
