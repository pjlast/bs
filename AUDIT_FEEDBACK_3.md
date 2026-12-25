# External Audit Feedback — Round 3 (`a7b2270..b891293`)

**Audited Commit Range:** `a7b2270..b891293` (6 commits, 41 files changed, `+3,401 / -724` lines)
**Verification Method:** Verified `blood check`, `blood lint` (`0` findings), `blood test` (`436/436` passing), built a `--release` `bs` binary at `b891293`, re-ran corpus `--stats`, and executed all Round 2 checklist items plus third-order adversarial V8 (`node`) and JSON-RPC `bs lsp` probes.

---

## Executive Summary

Round 3 (`94a4a70..b891293`) closed **3 of the 4 remaining Round 2 findings completely** (plus the `.flatMap` / `.reduce` / `.reduceRight` array combinator tail and single-file CLI transitive import resolution), passing not just the literal checklist items, but third-order adversarial edge cases as well:

1. **Infinite-Domain Numeric Guards (`94a4a70`) — 100% Solved:**
   `BoundEdge.via_var: Option<VarId>` (`pkg/types/arena.blood:333`, cleared to `.None` whenever an unguarded duplicate bound arrives at `arena.blood:919-923`), universal distributive lower-bound joins (`pkg/types/guard.blood:735-783`), and IEEE-754 rounding-safe affine `x + k` / `x - k` interval shifts (`pkg/types/guard.blood:448-473`) passed every probe: direct `Math.random()` / `Number("5")` calls, ternary & `let` joins (`x > 0 ? x : 1`), object property refinements (`cfg.divisor > 0`), monotone offsets (`if (x >= 0) divide(10, x + 1)`), cross-module `ModuleSummary` grafting, unguarded union negative controls, and IEEE-754 `Number.MIN_VALUE + 1 === 1` rounding soundness (`if (x > 0) mustBeGt1(x + 1)` soundly warns `may_throw RangeError`).
2. **Multi-Parameter Summary Fingerprinting (`ebe002d`) — 100% Solved:**
   Canonical pre-order `#v0`, `#v1`, ... variable indexing in `pkg/workspace/summary.blood:1031-1247` across all 12 `DeferredConstraint` variants—combined with `pkg/types/pretty.blood`'s `A, B => A` vs. `A, B => B` formatting for pure return projections (`export function pick(a, b) { return a; }` $\to$ `return b;`)—eliminates multi-parameter summary hash collisions.
3. **Array Combinators `.flatMap`, 1-arg/2-arg `.reduce`, and `.reduceRight` (`46a54c4`) — 100% Solved:**
   `DeferredConstraint.FlatUnwrap` (`pkg/types/deferred.blood:87-91`) + `synthesize_array_method_sig_inner` (`pkg/types/solver.blood:1784-1799`) preserve exact element/accumulator types across both direct calls and `.GetProp` dispatch while keeping `axios + undici + eslint` at `1,024` truncations (`9.4% dynamic_blind`) and `acorn + express` at `27` truncations (`15.7% dynamic_blind`).
4. **Acyclic `bs lsp` `Engine` Backing & Single-File CLI Transitive Imports (`1c934c4`) — Solved for Acyclic Graphs:**
   `pkg/lsp/server.blood` removed the 256-file `workspace_docs` cap and embeds `workspace.Engine` directly; both `A -> B [unopened] -> C [open]` `didChange` and single-file `bs check path/to/c.js` now catch `error: cannot call value of type 42`.

What remains open at `b891293` has narrowed to **two concrete soundness gaps** and **one LSP latency bottleneck**:
- **Gap 1 (CRITICAL — Control-Flow Soundness):** Layering `+598` lines of `JumpTarget` snapshots onto the AST walker (`pkg/check/infer_stmt.blood`, now 3,330 lines, while 2,629-line `pkg/check/cfg.blood` remains unwired) fixed the 4 literal Round 2 snippets, **but 6 general control-flow patterns right next to them still pass 100%-guaranteed V8 `TypeError` crashes with `0` errors** (`try..finally` mutating lexical/heap state during `break`, non-literal `do..while (once)`, parameter-guarded `continue` in `for`/`while`, `switch` with `default` + early `if (...) break`, and `break outer` from inside an inner loop).
- **Gap 2 (HIGH — Incremental Cyclic-SCC Staleness):** In a cyclic SCC (`a.js <-> b.js`) with a downstream open importer (`c.js`), editing `a.js` via `bs lsp` `didChange` (or `Engine.apply_edit_and_recheck_paths`) **leaves `c.js` permanently stale at `0` errors** because `run_dirty_recheck_worklist` caps every file at a single visit (`let visited = Set.new<str>()` at `pkg/workspace/engine.blood:1641`).
- **Gap 3 (MEDIUM — LSP `initialize` Stall & Double Per-Edit Analysis):** `initialize` runs single-threaded `srv.eng.check_cold_sequential` synchronously before replying (**`4.54 s`** on `axios/lib`, **`12.82 s`** on `eslint/lib`, **`> 90 s`** on `three.js` / `webpack`), and `didOpen`/`didChange` analyze every open dirty file twice.

---

## 1. Round 3 Scorecard

| Round 2 Issue | Status at `b891293` | Verified Live Result |
| :--- | :--- | :--- |
| **1. Infinite-domain `x > 0` on `TYPE_NUMBER`** | **Solved** | Passed direct, helper, ternary/`let` join, property, `x + 1` affine, cross-module, and IEEE-754 `MIN_VALUE + 1` probes. |
| **2. Abrupt control flow (`break`/`continue` vs. CFG)** | **Partial — 6 General Cases Still Unsound** | The 4 literal Round 2 snippets pass, **but** `try..finally` on `break`, non-literal `do..while (once)`, guarded `for` `continue`, `switch` early `break`, and outer labeled `break` still exit `0` on guaranteed V8 crashes. |
| **3. `bs lsp` `Engine` integration & single-file CLI** | **Mostly Solved — Cyclic Incremental & Init Latency Remain** | Acyclic `A -> B [unopened] -> C [open]` and single-file `bs check c.js` work; cyclic `A <-> B -> C` stays stale on `didChange`, and `initialize` blocks synchronously. |
| **4. Multi-parameter summary fingerprints** | **Solved** | Canonical `#v0`, `#v1` indexing across all 12 `DeferredConstraint` kinds + `pick(a, b)` return projection verified live. |
| **5. `.flatMap`, 1-arg `.reduce`, `.reduceRight`** | **Solved** | All three catch downstream missing-method crashes with `0` `dynamic` collapse. |

---

## 2. Detailed Root Causes, Live Reproducers & Concrete Fixes

### Gap 1 (CRITICAL) — AST `JumpTarget` Snapshots Still Miss 6 General Control-Flow Patterns (`cfg.blood` Still Unwired)

`pkg/check/cfg.blood` (2,629 lines) is still unused by inference, while `pkg/check/infer_expr.blood` (3,863 lines) + `pkg/check/infer_stmt.blood` (3,330 lines) have grown to **7,193 lines** (`9,822` lines combined).

#### Live Reproducers (All 6 Crash 100% of the Time in V8, Yet Exit `0` With `0` Errors in `bs` at `b891293`)

```js
// repro_cfg_round3.js

// 1. `finally` clobbering a lexical `let` binding during `break`
function finallyClobbersLet() {
  let fn = () => 1;
  block: {
    try {
      break block;
    } finally {
      fn = null;
    }
  }
  return fn(); // V8: TypeError: fn is not a function | bs: 0 errors!
}
finallyClobbersLet();

// 2. `finally` clobbering an `AllocTable` heap property during `break`
function finallyClobbersHeap() {
  const o = { fn: () => 1 };
  block: {
    try {
      break block;
    } finally {
      o.fn = null;
    }
  }
  return o.fn(); // V8: TypeError: o.fn is not a function | bs: 0 errors!
}
finallyClobbersHeap();

// 3. Non-literal `do ... while (once)` (`const once = false` defeats `.DoWhileSinglePass`)
function checkDoWhileVarFalse(x) {
  const once = false;
  let fn = null;
  do {
    if (x === 1) break;
    fn = () => 42;
  } while (once);
  return fn(); // V8: TypeError: fn is not a function | bs: 0 errors!
}
checkDoWhileVarFalse(1);

// 4. Parameter-guarded `continue` in `for` loop
function checkForContinueParam(x) {
  const o = {};
  for (let i = 0; i < 1; i++) {
    if (x === 1) continue;
    o.fn = () => 1;
  }
  return o.fn(); // V8: TypeError: o.fn is not a function | bs: 0 errors!
}
checkForContinueParam(1);

// 5. `switch` with `default` + early `if (x === 1) break;`
function checkSwitchEarlyBreak(tag, x) {
  const o = {};
  switch (tag) {
    case "a":
      if (x === 1) break;
      o.fn = () => 1;
      break;
    default:
      o.fn = () => 2;
      break;
  }
  return o.fn(); // V8: TypeError: o.fn is not a function | bs: 0 errors!
}
checkSwitchEarlyBreak("a", 1);

// 6. Labeled `break outer;` out of an inner `for` loop
function checkOuterLabelBreak(x) {
  const o = {};
  outer: {
    for (let i = 0; i < 1; i++) {
      if (x === 1) break outer;
    }
    o.fn = () => 1;
  }
  return o.fn(); // V8: TypeError: o.fn is not a function | bs: 0 errors!
}
checkOuterLabelBreak(1);
```

#### Exact Root Causes in `pkg/check/infer_stmt.blood`
1. **`try ... finally` intercepting `break` / `continue` (Cases 1 & 2, `infer_stmt.blood:1410-1495, 2478`):**
   In JavaScript, `break block;` inside a `try` body transfers control *through* every enclosing `finally` block before reaching `block:`'s exit. `record_jump_snapshot` (`line 2478`) snapshots `sym_writes` and `alloc_writes` **at the `break` statement before `finally` is inferred**, capturing `fn = () => 1` / `o.fn = () => 1`. When `reconcile_breakable_contour_exit` joins that pre-`finally` snapshot with `finally`'s `null` write, it produces `(() => 1) | null`, causing Success Typing to suppress the guaranteed crash.
2. **Literal-only `.DoWhileSinglePass` vs. general `.DoWhile` (Case 3, `infer_stmt.blood:1092-1126`):**
   `if is_literal_bool_expr(arena, cond, false)` pushes `.DoWhileSinglePass`, whereas any non-literal condition (`while (once)`) enters the `else` branch: `widen_syms_to_slots` merges `fn` into an unguarded `null | (() => 42)` slot (dropping the `x === 1` path guard), and `reconcile_do_while_loop_alloc_jumps` (`line 2722`) only reconciles `alloc_writes`, ignoring `sym_writes`.
3. **Discarded `JumpTarget` on `.While` / `.For` / `.ForIn` / `.ForOf` / `.Switch` (Cases 4, 5, & 6, `infer_stmt.blood:1083, 1196, 1519-1565`):**
   - `.For` (`line 1196`) and `.Switch` (`line 1563`, entered whenever `switch_cases_have_early_break` is `true` at `line 1519`) execute `let _ = pop_jump_target(mut ctx)` (discarding `jt`!) and fall back to `widen_loop_field_writes`, which unions `[() => 1, undefined]` **without** a `ConditionalFlow` guard on `x === 1` (or `tag === "a" && x === 1`).
   - In Case 6 (`break outer;` inside `for`), `delta_guard_range` (`line 2440`) captures the inner `for` loop's `i < 1` `body_pg` guard (whose loop counter `i` is widened to `number`, making `i < 1` evaluate `.Either` rather than `.AlwaysTrue` at `checkOuterLabelBreak(1)`!), so `ConditionalFlow` cannot discharge `x === 1` to prove `o.fn` is `undefined`.

#### Concrete Fix
- **Recommended long-term fix (eliminates the entire bug class & deletes thousands of lines):** Wire `pkg/check/cfg.blood` (extending its CFG builder so `try ... finally` routes normal, `break`, `continue`, and `return` edges through the `finally` block) and run flow-sensitive lexical + `AllocId` typing over basic blocks rather than growing syntax-directed AST rollback special cases.
- **If patching the AST walker:**
  1. Track active enclosing `finally` `StmtId`s on `InferCtx` (or replay/apply enclosing `finally` writes onto every `JumpSnapshot` recorded inside `try`/`catch` whose target contour lies outside the `try` statement; if `finally` itself abruptly exits, discard pending inner `JumpSnapshot`s).
  2. Reconcile `jt.break_snaps` and `jt.continue_snaps` via `ConditionalFlow` (preserving parameter `GuardPairRange`s, filtering out loop-variant `SymbolId` scrutinees in `loop_writes`) on general `.DoWhile`, `.For`/`.While`, and `.Switch` rather than discarding `pop_jump_target(mut ctx)` into unguarded `widen_loop_field_writes` / `widen_syms_to_slots`.

---

### Gap 2 (HIGH) — Incremental Cyclic-SCC Edit Leaves Downstream Open Importers Permanently Stale

#### Live JSON-RPC Reproducer (`b891293`)
Create a 2-file cycle `a.js <-> b.js` plus a downstream open importer `c.js`:
- `a.js` (opened via `didOpen`):
  ```js
  import { wrapB } from "./b.js";
  export function getHandler() { return () => 42; }
  export function fromA() { return wrapB(); }
  ```
- `b.js` (unopened on disk, or open):
  ```js
  import { getHandler } from "./a.js";
  export function wrapB() { return getHandler(); }
  ```
- `c.js` (opened via `didOpen`):
  ```js
  import { fromA } from "./a.js";
  const fn = fromA();
  fn();
  ```

Now send `textDocument/didChange` on `a.js` changing `getHandler()` from `return () => 42;` to `return 42;`:
- Cold `bs check <dir>` reports **`error: cannot call value of type 42`** on `c.js`.
- **`bs lsp` emits zero updated `publishDiagnostics` for `c.js` (`c.js` stays permanently at `0` errors)**!

#### Exact Root Cause (`pkg/workspace/engine.blood:1636-1695`)
In `Engine.run_dirty_recheck_worklist`:
```blood
let visited = Set.new<str>()
while !worklist.is_empty() {
    let cur = try { worklist.pop()? } catch { NotFound { .. } => break }
    if !visited.insert(cur.clone()) {
        continue
    }
    ...
    let newly_dirty = eng.dep_graph.record_reanalyzed_fingerprints(cur, fps)
    for dep_path in newly_dirty {
        if !visited.contains(dep_path) {
            worklist.push(dep_path)
        }
    }
}
```
1. `worklist` starts with `["a.js"]` (`visited = {"a.js"}`).
2. `a.js` is re-analyzed **against `b.js`'s old stale summary** (`wrapB: () => () => 42`), so `a.js`'s summary in `eng.summaries` records `fromA: () => () => 42` (unchanged from v1!) and `getHandler: () => 42` (changed!). Because `fromA`'s fingerprint did not change yet, `c.js` (which only imports `fromA`) is **not** marked dirty; only `b.js` (which imports `getHandler`) is pushed to `worklist`.
3. `b.js` runs next (`visited = {"a.js", "b.js"}`), updates `wrapB` to `() => 42`, and `record_reanalyzed_fingerprints("b.js")` returns `newly_dirty = ["a.js"]`.
4. **`if !visited.contains("a.js")` rejects `"a.js"`!** `a.js` never runs Pass 2, `fromA` stays frozen at `() => () => 42` in `eng.summaries`, and `c.js` is never re-analyzed!

#### Concrete Fix
Replace `visited: Set<str>` in `run_dirty_recheck_worklist` with `visit_counts: Map<str, u32>` capped at `MAX_SCC_ITERS` (`4`), and use a FIFO queue (or reverse-postorder pop) with an `in_queue: Set<str>` membership guard so cyclic SCCs iterate until `record_reanalyzed_fingerprints` produces no `newly_dirty` edges (`stabilized`), matching `run_cyclic_scc_fixed_point`!

---

### Gap 3 (MEDIUM) — `bs lsp` Synchronous `initialize` Stall & Double Per-Edit Analysis

1. **Single-Threaded Blocking `initialize` (`pkg/lsp/server.blood:1024-1026`):**
   ```blood
   if !srv.root_path.is_empty() && srv.eng.vfs.is_dir(srv.root_path) {
       let _ = srv.eng.check_cold_sequential([srv.root_path.clone()])
   }
   ```
   Measured live against `--release` `bs lsp` at `b891293`:
   - `axios/lib` (74 files): **`4.54 s`** before `initialize` responds.
   - `eslint/lib` (390 files): **`12.82 s`** before `initialize` responds.
   - `three.js` / `webpack` (766–986 files): **`~90–120 s`** frozen editor handshake.
   - **Fix:** Either index only the lightweight import graph (`extract_file_dep_specs`) during `initialize` and summarize dependencies lazily on `didOpen` via `ensure_transitive_deps_summarized` (keeping `initialize` `< 100 ms` even on 1,000-file repos!), or run parallel `eng.check_cold` instead of single-threaded `check_cold_sequential`.
2. **Duplicate Analysis of Open Files on `didOpen` / `didChange` (`pkg/lsp/server.blood:906-930, 949-987`):**
   Every `didOpen` and `didChange` first runs `srv.eng.apply_edit_and_recheck_paths` (analyzing the edited file and all dirty open tabs with `include_ide_info: false`), and then immediately calls `analyze_document_to_cache` to re-lex, re-parse, and re-solve every open affected file a second time. Caching or optionally emitting IDE artifacts from `Engine` for open overlay paths cuts per-keystroke LSP latency in half.

---

## 3. Round 3 Verification Checklist

- [x] `try { break block; } finally { fn = null; } fn();` and `try { break block; } finally { o.fn = null; } o.fn();` both emit Tier-1 `cannot call value of type null` errors, while `const o = {}; block: { try { break block; } finally { o.fn = () => 1; } } o.fn();` emits `0` errors.
- [x] `const once = false; let fn = null; do { if (x === 1) break; fn = () => 42; } while (once); return fn();` called with `1` emits Tier-1 `cannot call value of type null`.
- [x] `checkForContinueParam(1)`, `checkSwitchEarlyBreak("a", 1)`, and `checkOuterLabelBreak(1)` all emit Tier-1 `cannot call value of type undefined`, while `checkForContinueParam(2)`, `checkSwitchEarlyBreak("a", 2)`, and `checkOuterLabelBreak(2)` emit `0` errors.
- [x] `bs lsp` JSON-RPC cyclic test: `a.js <-> b.js` cycle where `c.js` (open) imports `fromA` from `a.js`; `didChange` on `a.js` breaking `getHandler()` updates `b.js`, re-stabilizes `a.js` (`fromA`), and publishes `cannot call value of type 42` on `c.js`.
- [x] `bs lsp` `initialize` on a 400+ file workspace (`eslint/lib`) responds in `< 1 s` (via lazy import-graph indexing + on-demand `ensure_transitive_deps_summarized`, or parallel `check_cold`).
