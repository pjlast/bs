# 33 — Dynamic `import()` and CommonJS

Covers CommonJS module interoperability (`module.exports`, `exports.fn`, `require("./helper.cjs")`) preserving polymorphism, classes, and throws across `.cjs` boundaries, alongside async ES module dynamic `await import("./esm_target.mjs")`.

## Files

- `cjs_helper.cjs` — CommonJS module exporting a polymorphic `make(x)` helper, `Counter` class, and `needObj(x)` function.
- `cycle_a.cjs` / `cycle_b.cjs` — Cyclic CommonJS module pair using `exports.fn = ...` before `require(...)`, verified cleanly in both `bs` and Node.
- `examples.cjs` — Consumes `cjs_helper.cjs` and the cyclic pair via `require(...)` with exact inference.
- `esm_target.mjs` — ES module loaded asynchronously via `import("./esm_target.mjs")`.
- `dyn_examples.mjs` — Demonstrates `await import("./esm_target.mjs")`.
- `errors.cjs` — Demonstrates cross-module CommonJS `require("./cjs_helper.cjs").needObj(null)` raising `TypeError`.
