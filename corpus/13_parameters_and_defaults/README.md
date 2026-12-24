# 13 — Parameters and Defaults

This concept covers ECMAScript parameter binding semantics: missing arguments, extra arguments, default parameter initializers, dependent defaults, and rest parameters (`...rest`).

## Key Rules

| Case | Call | Result | What `bs` infers |
| --- | --- | --- | --- |
| Missing argument | `takeTwo(1)` | `undefined` | `undefined` |
| Extra arguments | `firstOnly(7, "ignored", true)` | `7` | `7` |
| Default on omitted | `withDef()` (`v = 10`) | `10` | `10` |
| Default on `undefined` | `withDef(undefined)` | `10` | `10` |
| **`null` does NOT trigger default** | `withDef(null)` | `null` | `null` |
| Default overridden | `withDef(5)` | `5` | `5` |
| Dependent default | `pairSum(3)` (`b = a * 2`) | `9` | `9` |
| Rest parameter | `countArgs("a", "b", "c")` | `2` | `number` |

## Runtime Edge Cases

1. **Omitted vs `undefined` vs `null`**: In ECMAScript, a default initializer `param = expr` runs **only** when the argument is omitted or strictly equal to `undefined`. Passing `null` suppresses the default and binds `param` to `null`.
2. **Dependent defaults**: Default expressions are evaluated left-to-right and can reference earlier parameters (`function pairSum(a, b = a * 2)`).
3. **Arity leniency**: JavaScript does not throw on missing or extra arguments. Missing parameters receive `undefined`; extra arguments are ignored unless captured by a rest parameter (`...rest`).
