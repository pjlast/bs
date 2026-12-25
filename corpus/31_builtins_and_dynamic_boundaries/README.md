# 31 — Built-ins and Dynamic Boundaries

`bs` ships a unified ES2024 built-in standard library covering `Math`, `Number`, `String`, `RegExp`, `Date`, `URL`, `URLSearchParams`, `TextEncoder`, `TextDecoder`, typed arrays (`Uint8Array`, `Float32Array`, `DataView`), `structuredClone`, and `JSON`. Functions whose output cannot be known statically—such as `JSON.parse`—return the explicit `dynamic` boundary type (rather than silently collapsing to an untyped `any`) and declare their potential exceptions (`SyntaxError`).

Only constructs from `01..31` are used in `examples.js`.

## Key Semantics

| Built-in | Example | Return / Exception |
| --- | --- | --- |
| `Math.*` | `Math.max(3, 9)`, `Math.floor(4.7)` | `number` |
| `Number.*` | `Number.isFinite(42)`, `Number.parseInt("42", 10)` | `boolean` / `number` |
| `String.prototype.*` | `trim`, `split`, `replaceAll`, `padStart`, `toWellFormed` | `string` / `string[]` |
| `RegExp` | `/^[a-z]+$/.test("abc")`, `exec(...)` | `boolean` / match result or `null` |
| `Date` | `new Date("2024-01-01T00:00:00Z").getUTCFullYear()` | `number` |
| `URL` & `URLSearchParams` | `new URL(...)`, `url.searchParams.get("k")` | `URL` / `string \| null` |
| `TextEncoder` / `TextDecoder` | `new TextEncoder().encode("hi")` | `Uint8Array` / `string` |
| Typed arrays & `DataView` | `Uint8Array`, `Float32Array`, `.subarray`, `DataView` | Typed views over `ArrayBuffer` |
| `structuredClone<T>(T): T` | `structuredClone({ a: 1 })` | Polymorphic — preserves exact type `T`! |
| `JSON.stringify` / `JSON.parse` | `JSON.parse('{"x":1}')` | `string` / `dynamic`, may throw `SyntaxError` |

## Runtime Edge Cases

1. **`dynamic` containment**: `JSON.parse` returns `dynamic` and is wrapped in `try / catch` to handle `SyntaxError`.
2. **Polymorphic `structuredClone`** (`errors.js`): `structuredClone(null)` preserves `null` rather than widening to `dynamic`, so `structuredClone(null).foo` is still caught as a guaranteed null-dereference `TypeError`.

## What `bs` Infers

- Core ES2024 built-ins preserve precise primitive, string, boolean, and object types.
- `structuredClone` is polymorphic (`structuredClone<T>(T): T`).
- `JSON.parse` explicitly produces `dynamic` and tracks a `SyntaxError` exception row.
