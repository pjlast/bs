# 34 — JSDoc and `.d.ts` Interop

Covers JSDoc annotations (`@typedef`, `@property`, `@param`, `@returns`, `@type`, `@template`, and parenthesized type casts `/** @type {number} */ (raw)`), resistance to stale `@returns` comments when the implementation clearly returns a different shape, and `.d.ts` ambient/companion declaration lowering (`types.d.ts`).

## Key Principles in `bs`

- **JSDoc guides open boundaries without suppressing real JS runtime behavior:** `bs` extracts `@param`/`@typedef`/`@type` annotations and lowers them via `pkg/workspace/dts_lower.blood`.
- **Stale JSDoc resistance:** When a function's `@returns` comment claims `{ a: number }` but the body returns `{ b: 1 }`, `bs` does **not** emit false Tier-1 errors when callers read `.b`.
- **Companion `.d.ts` lowering:** Importing from a module paired with `types.d.ts` grafts the lowered declaration types directly into the consumer.
