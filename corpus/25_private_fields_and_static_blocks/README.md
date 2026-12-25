# 25 — Private Fields and Static Blocks

This concept covers ECMAScript hard-private class elements (`#field`, `#method`, private getters/setters, `static #field`), `static { ... }` initialization blocks, and ergonomic private brand checks (`#secret in other`).

## Key Rules

| Feature | Example |
| --- | --- |
| Initialized private field | `#count = 0;` |
| Constructor-assigned private field | `#secret; constructor(s) { this.#secret = s; }` |
| Method-initialized nullable cache | `#cache = null; init() { this.#cache = { ok: 1 }; }` |
| Private method & accessor | `#format(x) { ... }`, `get #tag() { ... }`, `set #tag(v) { ... }` |
| Static private field & block | `static #instances = 0; static { this.#instances = 10; }` |
| Private brand check | `#secret in other` narrows `other` to an instance carrying `#secret` |
| Dynamic prop write on `#private` object | `#info = { state: 0 }; this.#info.closeInfo = { code };` |

## Runtime Edge Cases

1. **Dereferencing an uninitialized `null` private field**: `class Vault { #data = null; read() { return this.#data.value; } } new Vault().read();` throws `TypeError: Cannot read properties of null (reading 'value')`.
2. **Private `in` check on a primitive**: `class Box { #v = 1; static has(x) { return #v in x; } } Box.has(42);` throws `TypeError: Cannot use 'in' operator to search for '#v' in 42`.
3. **Static block TDZ**: A `static { ... }` block executes immediately during class definition, so referencing a later lexical `const` throws `ReferenceError`.
