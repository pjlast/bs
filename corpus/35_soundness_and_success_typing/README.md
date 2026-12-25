# 35 — Soundness and Success Typing

Demonstrates `bs`'s foundational **Two-Tier Success-Typing & Epistemic Lattice Laws**:

1. **Epistemic states remain distinct:**
   - `unknown` — open polymorphic parameter (not yet constrained)
   - `dynamic` — explicit opaque runtime boundary (`JSON.parse`)
   - `never` — unreachable bottom flow (post-`throw`)
   - concrete types (`number`, `string`, object shapes, etc.)
2. **Dynamic Monotonicity Law:** Adding a `dynamic` or guarded fallback path (`param || {}`, `obj[dynamicKey]`, union with a compatible member) must **never** increase Tier-1 hard errors.
3. **Tier-2 actionable warnings (`@warn`):** Discarded pure calls (`str.trim()`, `arr.map(...)`), mutating an array during `for..of`, potential uncaught exceptions (`may throw`), unreachable `catch` blocks (`unreachable_catch`), and unreachable code / contradictory branch conditions (`unreachable_code`, distinguishing guaranteed dead conditions from untyped relational contradictions that could only be entered via a stateful `valueOf`/`Symbol.toPrimitive`) emit warnings without blocking valid JS.
4. **Guaranteed crash contrast (`errors.js`):** Every safe dynamic pattern has a closed/impossible counterpart that emits a Tier-1 hard error and throws in V8.
