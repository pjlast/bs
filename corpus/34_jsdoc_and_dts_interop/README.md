# 34 — JSDoc Contracts and `.d.ts` Interop

Covers authoritative JSDoc type contracts (`@typedef`, `@property`, `@param`, `@returns`, `@type`, `@template` with bounds, `@callback`, `@enum`, `@readonly`, `@implements`, `@abstract`, `@private`/`@protected`, and parenthesized type casts `/** @type {number} */ (raw)`) alongside `.d.ts` ambient/companion declaration lowering (`types.d.ts`).

## Key Principles in `bs`

- **JSDoc annotations are authoritative static contracts:** While unannotated JavaScript follows Success Typing, explicit JSDoc tags declare developer intent. `bs` verifies function bodies (even when uncalled) and call sites (including across modules) against declared `@param`, `@returns`, `@type`, `@template`, `@throws`, `@implements`, `@readonly`, and visibility contracts, emitting Tier-1 Hard Errors on violations.
- **Caller isolation & polymorphic specialization:** Functions annotated with `@returns {T}` report implementation or missing-`return` bugs inside the function while exposing `T` cleanly to callers; `@param`-annotated functions retain literal specialization (`double(6) -> number: 12`) when arguments satisfy the contract and tolerate defensive runtime `typeof` guards without false `unreachable_code` warnings.
- **Companion `.d.ts` lowering:** Importing from a module paired with `types.d.ts` grafts the lowered declaration types directly into the consumer.
