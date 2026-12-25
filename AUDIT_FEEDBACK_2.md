# External Audit Feedback — Round 2 (`210cc32..a7b2270`)

**Audited Commit Range:** `210cc32..a7b2270` (14 commits: 11 audit-remediation commits `8a60ce8..6dc267e` + 3 Wasm/site workbench commits `88c2382..a7b2270`)
**Verification Method:** Verified `blood check`, `blood lint` (`0` findings), `blood test` (`425/425` passing), built a `--release` `bs` binary, re-ran corpus `--stats` across real-world JS repositories, and executed both the Round 1 reproducers and second-order adversarial probes against `bs` (`check`, `explain`, `lsp`) and V8 (`node`).

---

## Executive Summary

The `8a60ce8..6dc267e` remediation campaign delivered **major, genuine engineering wins** on several of the hardest problems from Round 1:
- **Finding 1 (Instantiation Truncations):** Solved — `axios/lib + undici/lib + eslint/lib` (579 files) dropped from **`362,914` $\to$ `1,024` truncations (`-99.72%`, `instantiate_depth = 0`, `graft_nodes = 1`, `dynamic_blind = 9.4%`)** in `3.66 s`.
- **Finding 2 (`dynamic_blind` on `acorn + express`):** Dropped from **`69.8%` $\to$ `15.7%`** (`26` truncations, `0.54 s`) via bounded cyclic SCC fixed-point iteration (`MAX_SCC_ITERS = 4`) and shared `.GetProp` array combinator synthesis (only `.flatMap`, 1-arg `.reduce`, and `.reduceRight` remain on `dynamic` fallbacks).
- **Finding 3 (`try ... finally` without `catch`), Finding 4 (`null.push(1)` / `undefined.pop()`), Finding 7 (ES2022 non-`static` class field TDZ), Finding 8 (`Axios.js` floating promises: `6 -> 0` warnings), and Finding 9.1 (`priv` append-only `TypeArena.types` + side-tables):** All verified fixed against both original and nested/adversarial probes.
- **Bonus (`88c2382..a7b2270`):** Clean `wasm32` bridge (`pkg/wasm/bridge.blood`) + single-threaded `pkg/workspace/engine_seq.blood`.

However, **four core items still fail live against `HEAD` (`a7b2270`) when tested beyond literal or 1-hop synthetic inputs**, plus two smaller completeness/CLI gaps:

1. **CRITICAL — Finding 6 ("Infinite-domain numeric `x > 0`") still fails 100% of the time whenever an actual `number` (`TYPE_NUMBER`) flows in:**
   Both `const x = Math.random(); if (x > 0) divide(10, x);` and `safeRatio(Number("5"))` **still fail `--strict-throws` with `error[may_throw]: may throw RangeError`**. The new test in `corpus/28_exception_rows_and_pruning/examples_test.blood:46-47` passed finite literals `4` and `-2` (`LiteralNum`), masking a 2-bound bug in `collect_proven_guards_for_var` (`pkg/types/guard.blood:637`).
2. **CRITICAL — Finding 5 (AST rollback logs vs. unwired `cfg.blood`) still fails on abrupt control flow (`break` / `continue` / labeled blocks):**
   `pkg/check/cfg.blood` (2,629 lines) remains unwired from inference while `infer_expr.blood` (3,817 lines) and `infer_stmt.blood` (2,788 lines) use structured AST rollback logs. Any `break` out of a `do ... while` or labeled block (`block: { if (c) break block; o.fn = () => 1; } o.fn();`) bypasses rollback for **both** `AllocTable` heap fields and lexical `let` bindings, silently passing guaranteed V8 `TypeError` crashes with `0` errors.
3. **HIGH — Finding 9.4 (`bs lsp` workspace integration) leaves open editor tabs permanently stale across unopened intermediate modules (`A -> B [unopened] -> C [open]`):**
   `pkg/lsp/server.blood` still does not use `workspace.Engine` (or the new `engine_seq.blood`), hard-caps indexing at `MAX_AUTO_WORKSPACE_FILES = 256` (`pkg/lsp/server.blood:27`), and on `textDocument/didChange` only re-analyzes direct open importers (`pkg/lsp/server.blood:1138`), leaving transitive open tabs permanently at `0` errors after breaking edits.
4. **MEDIUM-HIGH — Finding 9.2 (Incremental summary fingerprints) collides on multi-parameter guard/crash swaps:**
   `pkg/workspace/summary.blood:1012-1068` formats guarded scrutinees via `types.format_type(...)`, which prints every unconstrained parameter `.Var` as `"unknown"`. Editing `export function checkPair(a, b) { if (a === 0) throw new RangeError(); return 1; }` to `if (b === 0)` produces the **exact same FNV-1a summary hash**, causing `Engine.apply_edit_and_recheck` to skip re-checking importers that just flipped from safe to guaranteed crash.

---

## 1. Round 2 Scorecard

| Round 1 Finding | Status at `a7b2270` | Verified Live Result |
| :--- | :--- | :--- |
| **1. Instantiation truncations (`362,914`)** | **Solved** | `1,024` truncations (`-99.72%`, `instantiate_depth = 0`, `graft_nodes = 1`, `3.66 s`) on `axios + undici + eslint` (579 files). |
| **2. `69.8% dynamic_blind` (`acorn + express`)** | **Mostly Solved** *(minor tail)* | `15.7% dynamic_blind` (`26` truncations, `0.54 s`) on `acorn + express`. *Minor tail:* `.flatMap`, 1-arg `.reduce`, and `.reduceRight` still return `dynamic[]` / `dynamic`. |
| **3. `try ... finally` without `catch`** | **Solved** | Propagates `try_throws_var` when `catch_body is .None && !finally_abrupt`, suppresses throws on abrupt `finally`. |
| **4. `null.push(1)` / `undefined.pop()`** | **Solved** | Validates receiver & callability, allows `a?.push(1)`, escapes closure-mutated arrays, infers `pop`/`shift` as `T \| undefined`. |
| **5. Conditional heap writes (`cfg.blood`)** | **Partial — Still Unsound on `break`/`continue`** | Structured `if`/`else`/`switch`/loops roll back `AllocTable`, **but** `break`/`continue` in `do..while`, labeled blocks, and loops still bypass rollback (`0` errors on guaranteed V8 crashes). |
| **6. Infinite-domain `x > 0` guard** | **Still Broken on `TYPE_NUMBER`** | Fails `--strict-throws` with false `may throw RangeError` whenever caller passes an actual `number` (`Math.random()`, `Number(s)`). |
| **7. ES2022 class instance field TDZ** | **Solved** | Defers non-`static` field initializers via `cur_tdz_scope` while still catching `static` fields, `static {}`, `extends`, and `[KEY] = 1`. |
| **8. `Axios.js` false `floating_promise`** | **Solved** | `axios/lib` (74 files) checks with `0` errors and `0` warnings. |
| **9.1 Append-only `TypeArena`** | **Solved** | `priv types: Vec<TypeData>` + `obj_ext_props` / `opened_objects` side-tables; passed nested, two-branch, and `async` factory isolation probes. |
| **9.2 Summary early-cutoff fingerprint** | **Partial — Multi-Param Collision** | `.NumCmp` operator fixed, **but** unconstrained parameter scrutinees (`a` vs `b`) both format as `"unknown"` and hash identically. |
| **9.3 Mid-solve `solver.conflicts`** | **Improved** | String-key dedup replaced by `CrashDedupKey` (`pkg/check/diag_render.blood:51-67`); `solver.conflicts` still coexists with `CrashCheck`. |
| **9.4 `bs lsp` workspace integration** | **Partial — Transitive Edits Broken** | `workspace_docs` capped at 256 files; `didChange` fails to invalidate unopened intermediate modules (`A -> B [unopened] -> C [open]`). |

---

## 2. Detailed Root Causes, Live Reproducers & Concrete Fixes

### Issue 1 (CRITICAL) — Infinite-Domain Numeric Guard (`x > 0`) Still Fails on Every Non-Literal `TYPE_NUMBER`

#### Why Existing Tests Missed It
1. In `corpus/28_exception_rows_and_pruning/examples_test.blood:46-47`, the test `"infinite-domain numeric guard pruning under strict_throws"` called:
   ```js
   safePositiveRatio(4);
   safeNonZeroRatio(-2);
   ```
   Both call sites pass **finite literal numbers (`LiteralNum(4)`, `LiteralNum(-2)`)**, which already prune `b === 0` via concrete literal leaf enumeration without exercising infinite-domain `TYPE_NUMBER` at all.
2. In `pkg/types/guard_tests.blood:610-615`, the synthetic unit test constructed `x_ty` as an **unbound `Var` with `0` lower bounds**.

#### Minimal Live Reproducers (Both Fail at `a7b2270` Under `bs check --strict-throws`)
```js
// repro_num_guard.js
function divide(a, b) {
  if (b === 0) throw new RangeError("div by zero");
  return a / b;
}

// Case A: Direct top-level guard on `number` -> FALSE POSITIVE `error[may_throw]: may throw RangeError`
const x = Math.random();
if (x > 0) {
  divide(10, x);
}

// Case B: Calling guarded helper with `number` -> FALSE POSITIVE `error[may_throw]: may throw RangeError`
function safeRatio(n) {
  if (typeof n === "number" && n > 0) {
    return divide(10, n);
  }
  return 0;
}
safeRatio(Number("5"));
```

#### Exact Root Cause (`pkg/types/solver.blood:1030-1037` vs. `pkg/types/guard.blood:637`)
1. When `x` has type `TYPE_NUMBER`, the `GuardFilter` output variable `xf` (`x > 0`) receives `TYPE_NUMBER` as its concrete lower bound (`xf.lower_bounds = [TYPE_NUMBER]`).
2. When `xf` flows into `divide`'s instantiated parameter `b` (`constrain(.Var(v_l), .Var(v_r))` in `pkg/types/solver.blood:1030-1037`), polar Simple-sub adds `.Var(xf)` to `b.lower_bounds` **and immediately propagates `xf`'s concrete lower bound `TYPE_NUMBER` into `b.lower_bounds`**:
   ```blood
   let added_lo = s.arena.add_lower_bound_tagged(v_r, lhs, eff_origin, tag)
   if added_lo {
       s.fire_watchers_for(v_r)
       let l_lo_len = s.arena.vars[v_l.index()].lower_bounds.len()
       for i in 0..l_lo_len {
           let edge = s.arena.vars[v_l.index()].lower_bounds[i]
           s.constrain_with_tag(edge.ty, rhs, span, edge.origin, .Some(v_l), edge.tag)
       }
   }
   ```
   Consequently, `b.lower_bounds` has **`len == 2`**: `[.Var(xf), TYPE_NUMBER]`!
3. When `ConditionalThrow` evaluates `b === 0`, `collect_proven_guards_for_var` (`pkg/types/guard.blood:637`) checks:
   ```blood
   if vs.lower_bounds.len() == 1 {
       if s.arena.get_type(vs.lower_bounds[0].ty) is .Var(next_v) && next_v != cur_v {
           continue(next_v, hops + 1)
       }
   }
   ```
   Because `vs.lower_bounds.len()` is **`2` (not `1`)** whenever any concrete `TYPE_NUMBER` lower bound has arrived, `collect_proven_guards_for_var` immediately `break`s with **zero proven guards**!

#### Second-Order Cases Also Broken Under `bs check --strict-throws`
Even after fixing the `len == 1` check above, test and support these three common JS patterns:
1. **Branch joins of positive values:**
   `const x = Math.random(); const d = x > 0 ? x : 1; divide(10, d);` (or `let d = 1; if (x > 0) d = x; divide(10, d);`) — `d` has two lower bounds (`LiteralNum(1)` and `.Var(xf)`), **both** provably `!== 0`. Every lower bound edge of `v` must be evaluated individually (conjunction over all lower bounds: if every `.Var` lower bound proves `target_guard == AlwaysFalse` and every non-`.Var` leaf evaluates `target_guard == AlwaysFalse`—ignoring redundant forwarded `TYPE_NUMBER` edges that originated from an already-present `.Var` lower bound in the same `lower_bounds` list—then `v` satisfies `AlwaysFalse`!).
2. **Property place refinements:**
   `const cfg = { divisor: Math.random() }; if (cfg.divisor > 0) divide(10, cfg.divisor);` — verify `ctx.place_refinements` attaches a `GuardFilter` with unwrapped inner `.NumCmp` (not `.Prop`-wrapped on the field type itself!) to the narrowed property `TypeId`.
3. **Monotone positive offset (`x >= 0` $\implies$ `x + 1 > 0`):**
   `const x = Math.random(); if (x >= 0) divide(10, x + 1);` (optional bonus if `DeferredConstraint.Add` attaches a synthesized `.NumCmp` / `RefinedNum` fact when adding a positive literal to a bounded numeric `Var`).

---

### Issue 2 (CRITICAL) — AST Rollback Logs Still Miss `break` / `continue` Across `do..while`, Labeled Blocks, and Loops

#### Minimal Live Reproducers (All 4 Crash 100% of the Time in V8, Yet Exit `0` With `0` Errors in `bs` at `a7b2270`)
```js
// repro_abrupt_cf.js

// 1. Heap property write skipped by `break` inside `do..while`
function checkDoHeap(x) {
  const o = {};
  do {
    if (x === 1) break;
    o.fn = () => 1;
  } while (false);
  return o.fn(); // V8: TypeError: o.fn is not a function | bs: 0 errors!
}
checkDoHeap(1);

// 2. Lexical `let` write skipped by `break` inside `do..while`
function checkDoLet(x) {
  let fn = null;
  do {
    if (x === 1) break;
    fn = () => 42;
  } while (false);
  return fn(); // V8: TypeError: fn is not a function | bs: 0 errors!
}
checkDoLet(1);

// 3. Labeled block `break` skipping heap/lexical initialization
function checkLabeled(x) {
  const o = {};
  block: {
    if (x === 1) break block;
    o.fn = () => 1;
  }
  return o.fn(); // V8: TypeError: o.fn is not a function | bs: 0 errors!
}
checkLabeled(1);

// 4. Unconditional `continue` before loop-tail write
function checkContinue() {
  const o = {};
  for (let i = 0; i < 1; i++) {
    if (true) continue;
    o.fn = () => 1;
  }
  return o.fn(); // V8: TypeError: o.fn is not a function | bs: 0 errors!
}
checkContinue();
```

#### Root Cause (`pkg/check/infer_stmt.blood:1085-1280`, `pkg/check/cfg.blood`)
- `pkg/check/cfg.blood` (2,629 lines) is still unwired from `pkg/check` inference (only called by `bs inspect --cfg`).
- In the direct AST walker (`infer_stmt.blood`), when `if (x === 1) break;` executes inside `.DoWhile` or `.Labeled`:
  1. `stmt_always_exits_block` marks the `then` branch (`break`) as exiting, so the walker assumes control after the `if` statement only reflects the non-`break` fallthrough and strongly assigns `o.fn = () => 1` / `fn = () => 42`.
  2. Neither `.DoWhile` (`infer_stmt.blood:1085-1102`) nor `.Labeled` captures exit snapshots at `break` jump sites to join with the normal completion state at the target label/loop exit!
  3. And in `checkContinue()`, `if (true) continue;` makes `o.fn = () => 1;` dead code in `infer_stmt_slice_with_guards`—unless dead statements after an unconditional exit are skipped before executing `o.fn = () => 1` (joining an unreachable `() => 1` into `(() => 1) | undefined` causes Success Typing to suppress the guaranteed `undefined` call error!).

#### Concrete Fix
1. **Best architectural fix:** Wire `pkg/check/cfg.blood`'s basic-block + SSA phi graph to drive intra-procedural statement/place state so `break`, `continue`, labeled blocks, `switch` fallthrough, and dead post-jump statements are handled uniformly by predecessor block joins—and shrink the 6,600 lines of `infer_expr.blood` + `infer_stmt.blood`.
2. **Minimum sound fix if staying on the AST walker:**
   - Stop inferring dead trailing statements in a block slice once a statement unconditionally exits (`return`, `throw`, `break`, `continue`, or `if (true)` exiting), so dead `o.fn = () => 1` after `if (true) continue;` never pollutes `AllocTable` or `write_log`.
   - Maintain a stack of active `BreakTarget`s (for loops, `switch`, and `.Labeled` statements) recording snapshots of `(sym_types, place_refinements, alloc_field_state)` at every reachable `break` (and `continue` for `.DoWhile`!) targeting that contour, and join all recorded `break` snapshots with the contour's normal exit state.

---

### Issue 3 (HIGH) — `bs lsp` Fails to Re-Check Open Tabs Across Unopened Intermediate Modules & Hard-Caps at 256 Files

#### Live JSON-RPC Reproducer (`a7b2270`)
Create three files in a directory:
- `a.js` (opened via `didOpen`): `export function getHandler() { return () => 42; }`
- `b.js` (**unopened on disk**): `import { getHandler } from "./a.js"; export function runB() { return getHandler(); }`
- `c.js` (opened via `didOpen`): `import { runB } from "./b.js"; const fn = runB(); fn();`

Now send `textDocument/didChange` on `a.js` changing `() => 42` to `42`:
- Running `bs check <dir>` reports **`error: cannot call value of type 42`** in `c.js`.
- Running `bs lsp` emits **zero updated `publishDiagnostics` notifications for `c.js`**, leaving `c.js` permanently at `0` errors in the editor.

#### Root Cause (`pkg/lsp/server.blood:27, 643, 694, 1134-1160`)
1. `pkg/lsp/server.blood` maintains its own `workspace_docs: Vec<CachedDoc>` capped at `MAX_AUTO_WORKSPACE_FILES = 256` (silently dropping cross-file imports on workspaces > 256 files like `three.js`, `eslint`, `prettier`, and `webpack`, and lacking `Engine`'s cyclic SCC fixed-point iteration).
2. In `textDocument/didChange` (`pkg/lsp/server.blood:1134-1160`), `Server` only scans `srv.docs` (currently open tabs) for **direct** dependencies (`if doc_depends_on_path(srv.docs[j], path)`). Unopened `b.js` in `srv.workspace_docs` keeps its stale `ModuleSummary` (`runB: () => () => 42`), and open `c.js` is never re-analyzed.

#### Concrete Fix
Now that `pkg/workspace/engine_seq.blood` and `Engine.apply_edit_and_recheck` exist (`88c2382`), **embed `workspace.Engine` directly inside `lsp.Server`** as the single source of truth for VFS overlays, `DepGraph` dirty propagation, cyclic SCC summaries, and transitive incremental early-cutoff re-checking—publishing updated diagnostics for every open `uri` whose report changed during `apply_edit_and_recheck`.

*(Related CLI usability fix: running `bs check path/to/c.js` on a single file currently treats relative `./b.js` as `UnresolvedImport` (`Dynamic`) and exits `0` with `0` errors, whereas `bs check path/to/` catches the `42()` crash. Single-file `bs check <file.js>` should transitively load reachable local relative imports for summary resolution while filtering diagnostic output to `<file.js>`.)*

---

### Issue 4 (MEDIUM-HIGH) — Incremental Summary Fingerprints Collide When Multi-Parameter Guards or CrashChecks Swap Parameters

#### Reproducer
```js
// a.js (Version 1)
export function checkPair(a, b) {
  if (a === 0) throw new RangeError("bad");
  return 1;
}

// b.js (Importer)
import { checkPair } from "./a.js";
checkPair(5, 0); // Safe in v1 (a = 5 !== 0)
```
Edit `a.js` via `Engine.apply_edit_and_recheck` to Version 2:
```js
// a.js (Version 2)
export function checkPair(a, b) {
  if (b === 0) throw new RangeError("bad");
  return 1;
}
```
In Version 2, `checkPair(5, 0)` in `b.js` is **guaranteed to throw uncaught `RangeError`** (`b = 0 === 0`). The same collision occurs when editing `export function iterOne(a, b) { for (const _ of a) {} }` to `for (const _ of b) {}`.

#### Root Cause (`pkg/workspace/summary.blood:1004-1068`)
`push_guard_pair_range_fingerprint` (`line 1015`) and `push_deferred_obligations_fingerprint` (`line 1064`) serialize `pair.scrutinee` and `CrashCheck.target` using `types.format_type(solver.arena, atoms, ...)`.
Because unconstrained polymorphic parameters `a` and `b` are distinct `VarId`s that **both** format via `format_type` as `"unknown"`:
- Version 1 hashes `(this: unknown, unknown, unknown) => 1 throws RangeError` + `|ct:RangeError;cl:,unknown=n+0`.
- Version 2 hashes `(this: unknown, unknown, unknown) => 1 throws RangeError` + `|ct:RangeError;cl:,unknown=n+0`.
Both versions produce the **exact same 64-bit FNV-1a fingerprint**, falsely triggering early-cutoff and skipping `b.js`.

#### Concrete Fix
Before hashing `compute_export_fingerprint(solver, atoms, scheme)`, collect a canonical `VarId -> u32` de Bruijn index table during a deterministic pre-order walk of `scheme.body` (e.g., `#this`, `#v0`, `#v1`, ...). In `push_guard_pair_range_fingerprint` and `push_deferred_obligations_fingerprint`, emit `#v<idx>` whenever `scrutinee` / `target` is a `.Var(vid)` (plus its formatted bounds if any), so parameter `a` (`#v0`) and parameter `b` (`#v1`) never collide.

---

### Issue 5 (LOW) — Remaining Array Combinators & Corpus Wall-Time Watchlist

1. **Missing `synthesize_array_method_sig_inner` entries (`pkg/types/solver.blood:1770-1837`, `pkg/check/builtins.blood:150,171`):**
   - `[1, 2, 3].flatMap(x => [x + 1])[0].notAMethod()` currently exits `0` (`0` errors) because `flatMap` falls back to `any_dyn_arr_fn` (`dynamic[]`).
   - `[1, 2, 3].reduce((a, b) => a + b).notAMethod()` (1-arg `reduce` without `initialValue`, as well as `reduceRight`) currently exits `0` (`0` errors) because `infer_expr.blood:861` only intercepts `args.len() >= 2` on direct member syntax and `synthesize_array_method_sig_inner` omits `reduce` / `reduceRight` (1-arg `reduce` on `T[]` has signature `((acc: T, cur: T, idx: number, arr: T[]) => T) => T`).
2. **Corpus Wall-Time & `deferred_fires` Watchlist:**
   - `three-full/src` (766 files): `0` errors, `3,906` truncations (`instantiate_depth = 0`), **`18.99 s` wall (`94.2 s` CPU)**.
   - `webpack/lib` (986 files): `0` errors, **`112,084` truncations (`108,221` `deferred_fires`)**, **`47.32 s` wall (`120.9 s` CPU)**. Profiling why `deferred_fires` saturates `108K` times on `webpack/lib` and why `three-full/src` burns `94 s` user CPU is worthwhile once Issues 1–4 are closed.

---

## 3. Round 2 Verification Checklist

- [x] `const x = Math.random(); if (x > 0) divide(10, x);` and `safeRatio(Number("5"))` both pass `bs check --strict-throws` with `0` errors/warnings, while `if (x >= 0) divide(10, x);` and `unsafeRatio(Number("5"))` emit `may_throw RangeError`.
- [x] `const x = Math.random(); const d = x > 0 ? x : 1; divide(10, d);` and `const cfg = { divisor: Math.random() }; if (cfg.divisor > 0) divide(10, cfg.divisor);` pass `bs check --strict-throws` with `0` errors/warnings.
- [x] All four abrupt-control-flow V8 crashes (`do { if (x === 1) break; o.fn = () => 1; } while (false); o.fn();`, lexical `let fn = null; do { if (x === 1) break; fn = () => 42; } while (false); fn();`, `block: { if (x === 1) break block; o.fn = () => 1; } o.fn();`, and `for (...) { if (true) continue; o.fn = () => 1; } o.fn();`) emit Tier-1 `cannot call value of type undefined/null` errors.
- [x] `bs lsp` JSON-RPC test: `a.js` (open) $\to$ `b.js` (unopened) $\to$ `c.js` (open); `didChange` on `a.js` breaking `getHandler()`'s return type updates `b.js`'s summary and publishes the Tier-1 call error diagnostic on `c.js` (and works past 256 workspace files).
- [x] `Engine.apply_edit_and_recheck` test: editing `export function checkPair(a, b) { if (a === 0) throw new RangeError(); return 1; }` to `if (b === 0)` (and `for (const _ of a)` $\to$ `for (const _ of b)`) changes the export fingerprint, re-checks importer `checkPair(5, 0)`, and reports the guaranteed `RangeError`.
- [x] `[1, 2, 3].flatMap(x => [x + 1])[0].notAMethod()` and `[1, 2, 3].reduce((a, b) => a + b).notAMethod()` emit Tier-1 missing-method/call errors rather than collapsing to `dynamic`.
