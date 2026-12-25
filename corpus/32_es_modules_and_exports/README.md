# 32 — ES Modules and Exports

Covers ECMAScript Modules (ESM): named exports, default exports, barrel re-exports (`export *` and `export { ... as ... }`), cross-module polymorphism, cross-module class inheritance (`extends` / `super`), cross-module guarded `throws` pruning, and cross-module implicit assertion narrowing.

## What `bs` Infers Across Module Boundaries

- **Tarjan SCC waves:** `bs` orders modules by dependency strongly connected components and compacts each module's exported types, throws rows, and deferred crash obligations into a `ModuleSummary`. Cyclic ESM pairs (`cycle_even.js` ↔ `cycle_odd.js`) converge without collapsing to `dynamic`.
- **Cross-module polymorphism:** Generic helpers (`identity(x)`, `wrap(value)`) keep call-site isolation across imports so `identity(42)` never pollutes `identity("hi")`.
- **Cross-module inheritance:** `class Sub extends ImportedBase` preserves base constructor initialization and prototype methods across modules.
- **Guarded `throws` pruning:** `divide(10, 2)` prunes the `RangeError` row across module boundaries, while `divide(10, 0)` emits a guaranteed Tier-1 `RangeError`.
- **Implicit assertion contracts:** Calling `assertDefined(x)` narrows `x` in the importing module.

## Runtime & Static Error Cases

See [`errors.js`](./errors.js):
- `divide(10, 0)` → uncaught `RangeError` across modules
- `new StrictBox(null)` → uncaught `TypeError` reading property of `null` in imported class constructor
- `new makeFactory(null)` → uncaught `TypeError` when calling method on `null` inside imported factory
