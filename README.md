# `bs`

**`bs`** is a fast, dynamic-first static verifier, polymorphic type & exception inferencer, CI checker, and Language Server (LSP) for **plain JavaScript** (`.js`, `.mjs`, `.cjs`) and **inline `<script>` tags in `.html` files**—written in pure [Blood](https://github.com/anomalyco/blood) with zero C FFI dependencies.

No `tsconfig.json`. No build step. No mandatory JSDoc annotations. Point `bs` at vanilla JavaScript or HTML and get principal polymorphic inference, **call-site-pruned exception & Promise rejection proving**, rich editor completions, and **zero false-positive hard errors**.

> **Verified on real-world vanilla JS (`blood build --release`):**
> Checks all **766 files** of [`three.js/src`](https://github.com/mrdoob/three.js) in **`2.25 s`** (`170.6 MB` peak RSS) with **`0` false-positive hard errors**, [`acorn/src`](https://github.com/acornjs/acorn) (`26` files) in **`79 ms`** (`0` errors), and [`express/lib`](https://github.com/expressjs/express) (`11` CommonJS files) in **`54 ms`** (`0` errors). See [`docs/BENCHMARKS.md`](./docs/BENCHMARKS.md).

---

## Quick Start

### 1. Build & Install

Requires the [Blood](https://github.com/anomalyco/blood) toolchain (`v0.0.19+`) on your `PATH`:

```sh
git clone https://github.com/pjlast/bs.git
cd bs

# Bind the Blood workspace and build an optimized native single binary
blood load .
blood build --release bs.main -o ./bs

# Install onto your PATH (for CLI & editor LSP use)
install -m 755 ./bs ~/.local/bin/bs
bs --version
```

### 2. Verify a File or Project (`bs check`)

Run `bs check` on any mix of `.js`, `.mjs`, `.cjs`, `.html` files, or project directories:

```sh
# Check a project (exits 0 when clean or warnings-only; exits 1 on guaranteed crashes/throws)
bs check src/ public/index.html

# Promote potential uncaught entrypoint throws (`may throw`) & floating Promise rejections to errors
bs check --strict-throws src/

# Emit machine-readable RFC-8259 JSON diagnostics for CI pipelines
bs check --format json src/
```

When `bs` flags a hard error, it proves a runtime crash or uncaught exception is **guaranteed** along a reachable path and points to **both** where the bad value was consumed and where it originated (or was thrown):

```text
error[uncaught_throw]: uncaught `RangeError` guaranteed to be thrown
  --> src/math.js:11:15
     |
  11 | const crash = divide(10, 0);
     |               ^^^^^^^^^^^^^
   = note: `RangeError` is thrown here
  --> src/math.js:5:16
     |
   5 |   if (b === 0) throw new RangeError("division by zero");
     |                -----------------------------------------
```

### 3. Inspect Inferred Types, Exceptions & Effects (`bs inspect`)

Curious what `bs` inferred for every binding in a file without opening an editor?

```sh
bs inspect --throws --effects src/math.js
```

```text
1:17  divide: (number, number) => number  [throws: RangeError | TypeError]  [effects: pure]
10:7  safe: 5
```

### 4. Run Benchmarks (`bs bench`)

```sh
# Run the built-in 500-file in-memory synthetic workspace benchmark (cold check, hover, early-cutoff edits)
bs bench --check

# Benchmark against pinned real-world corpora (Three.js, Acorn, Express)
./tools/corpora.sh fetch
bs bench --check "$(./tools/corpora.sh path three-src)/src"
```

### 5. Interactive WebAssembly Tutorial & Playground (`site/`)

Explore all **36 progressive JavaScript & HTML `<script>` specification chapters** in an interactive Svelte-tutorial-style browser workbench powered by the real `bs` compiler compiled to freestanding WebAssembly (`pkg/wasm` → `site/wasm/bs.wasm`):

```sh
# Rebuild site/wasm/bs.wasm, site/data/curriculum.js, and run all 64 Wasm verification presets
./tools/build_site.sh

# Serve the zero-dependency static site locally
python3 -m http.server -d site 8080
```

Every chapter includes a live CodeMirror 6 multi-file editor with sub-millisecond squiggles, multi-span blame jumps, hover types & `throws` rows, live inline `// ^?` type pills, `Caught Bugs & Crashes` challenges, and click-to-inspect `bs explain` provenance graphs. Pushes to `main` automatically verify and deploy `site/` to GitHub Pages via [`.github/workflows/pages.yml`](./.github/workflows/pages.yml).

---

## Neovim LSP Setup (`bs lsp`)

`bs` ships a complete stdio Language Server (`bs lsp`) supporting `.js`, `.mjs`, `.cjs`, and `.html` out of the box—no Node runtime or npm language-server wrapper needed.

### Neovim `0.11+` (Built-in `vim.lsp.config` — Zero Plugins Required)

Add this to your `init.lua`:

```lua
vim.lsp.config("bs", {
  cmd = { "bs", "lsp" },
  filetypes = { "javascript", "html" },
  root_markers = { "package.json", ".git" },
})

vim.lsp.enable("bs")
```

### Neovim `0.9` / `0.10` (`vim.lsp.start` — Zero Plugins Required)

```lua
vim.api.nvim_create_autocmd("FileType", {
  pattern = { "javascript", "html" },
  callback = function(args)
    local root = vim.fs.root(args.buf, { "package.json", ".git" }) or vim.fn.getcwd()
    vim.lsp.start({
      name = "bs",
      cmd = { "bs", "lsp" },
      root_dir = root,
    })
  end,
})
```

### Optional: Enable Inferred Return / Throw Inlay Hints & Keymaps

```lua
vim.api.nvim_create_autocmd("LspAttach", {
  callback = function(args)
    local client = vim.lsp.get_client_by_id(args.data.client_id)
    if not client or client.name ~= "bs" then
      return
    end
    -- Show non-noisy inferred return & throw hints
    if vim.lsp.inlay_hint then
      vim.lsp.inlay_hint.enable(true, { bufnr = args.buf })
    end
    local opts = { buffer = args.buf }
    vim.keymap.set("n", "K", vim.lsp.buf.hover, opts)
    vim.keymap.set("n", "gd", vim.lsp.buf.definition, opts)
    vim.keymap.set("n", "gr", vim.lsp.buf.references, opts)
    vim.keymap.set("n", "<leader>rn", vim.lsp.buf.rename, opts)
    vim.keymap.set("n", "<leader>ca", vim.lsp.buf.code_action, opts)
  end,
})
```

### What `bs lsp` Gives You in the Editor
- **Sub-microsecond warm `hover`:** Displays simplified polymorphic types, inferred `// throws ...` rows, effect badges, and Markdown JSDoc prose.
- **Zero-reparse dot & auto-import `completion`:** Completes structural fields, ES2024 & Web/DOM APIs, properties inferred from usage on uncalled function parameters, and cross-file workspace exports (automatically inserting `import` edits).
- **Live diagnostics with multi-span provenance:** Jumps straight to value origins and `throw` sites via LSP `relatedInformation`.
- **Cross-file `definition`, `references`, `documentHighlight`, & safe `rename`:** Follows ESM `import`/`export`, barrel re-exports, CommonJS, and HTML `<script>` bindings across files.
- **Smart `codeAction`s (`<leader>ca`):** Wrap a throwing call in `try / catch`, guard a nullable read with `?.`, auto-import an unresolved symbol, organize/prune unused imports, or **generate a JSDoc block directly from `bs`'s inferred types and `throws` row**.
- **Full outline, `workspace/symbol`, `foldingRange`, `signatureHelp`, `inlayHint`, and UTF-16 `semanticTokens/full`.**

---

## Intriguing Examples: What `bs` Proves on Plain JavaScript

### 1. Call-Site-Pruned Exceptions, Typed `catch (e)` Subtraction & Async Rejections

TypeScript ignores `throw` completely, while classic ML exception analyses flag every call to `divide` as throwing even when the denominator is `2`. `bs` pairs each `throw` with its 3-valued branch guard (`ConditionalThrow`) and evaluates that guard against concrete arguments or caller narrowings at every call site:

```js
function divide(a, b) {
  if (typeof a !== "number" || typeof b !== "number") {
    throw new TypeError("expected numbers");
  }
  if (b === 0) {
    throw new RangeError("division by zero");
  }
  return a / b;
}

// 1. Both throw guards are provably false -> throws: never, exact literal 5!
const safe = divide(10, 2); // 5 (throws: never)

// 2. `b === 0` is provably true -> guaranteed uncaught exception!
const boom = divide(10, 0);
//           ^^^^^^^^^^^^^ error: uncaught `RangeError` guaranteed to be thrown

// 3. Caller's own guard discharges `TypeError | RangeError` at the call site:
export function computeRatio(x) {
  if (typeof x === "number" && x !== 0 && !Number.isNaN(x)) {
    return divide(100, x); // number (throws: never!)
  }
  return 0;
}
```

Inside `try / catch (e)`, `e` receives the exact union of exceptions thrown in the `try` block, `instanceof` checks subtract handled errors on re-throw, unreachable `catch` blocks warn, and `async` functions lift uncaught throws into `Promise<T, E>` rejection rows:

```js
export function loadPort(raw) {
  try {
    const parsed = JSON.parse(raw); // built-in: may throw SyntaxError
    if (parsed.port <= 0) throw new RangeError("invalid port");
    return parsed.port;
  } catch (e) {
    // `e` is inferred as `SyntaxError | RangeError` (not `unknown`!)
    if (e instanceof SyntaxError) {
      return 3000; // SyntaxError handled!
    }
    throw e; // Only `RangeError` escapes `loadPort`!
  }
}

async function fetchConfig(raw) {
  return JSON.parse(raw); // Promise<dynamic, SyntaxError>
}

export function fireAndForget(raw) {
  fetchConfig(raw);
  // ^^^^^^^^^^^^^ warning: unhandled floating Promise that may reject with `SyntaxError`
}
```

### 2. Correlated Lookup-Table Dispatch & Plain-JS `assert` Narrowing

Two everyday JavaScript idioms that TypeScript rejects without manual type gymnastics work naturally in `bs`:

```js
// Correlated union dispatch: each handler is checked only against its matching variant's payload
const handlers = {
  num: (x) => x.toFixed(2),
  str: (x) => x.toUpperCase(),
};

function dispatch(msg) {
  return handlers[msg.kind](msg.val);
}

const a = dispatch({ kind: "num", val: 3.14 });    // string (safe!)
const b = dispatch({ kind: "num", val: "wrong" }); // error: property `toFixed` does not exist on `string`

// Plain-JS assertion helpers narrow caller continuations — no `: asserts x` syntax!
function assertNonNull(x) {
  if (x == null) throw new TypeError("unexpected nullish value");
}

function shout(name) {
  assertNonNull(name);
  return name.toUpperCase(); // `name` narrowed to non-nullish automatically
}

shout("ada"); // string
shout(null);  // error: uncaught `TypeError` guaranteed to be thrown
```

### 3. Backward Shape Inference, `this` Sensitivity & `super({})` Guards

Even before an exported function has any callers, `bs` infers parameter shapes from usage—and tracks `this` as a first-class hidden parameter across methods, `const scope = this` aliases, detached calls, and subclass `super(...)` constructor chains:

```js
// Zero callers needed — `bs` infers `user: { name: { toUpperCase: () => string } }`
export function greet(user) {
  return user.name.toUpperCase();
}

const counter = {
  value: 0,
  inc() {
    this.value += 1;
    return this.value;
  },
};

const n = counter.inc();        // number
const detached = counter.inc;
detached();                     // error: cannot read property `value` of `undefined`

class BasePlayer {
  constructor(source) {
    if ("onFrame" in source) {
      source.onFrame();
    }
  }
}

class DummyPlayer extends BasePlayer {
  constructor() {
    super({}); // Proven safe! `"onFrame" in {}` is provably false at this `super` site.
  }
}
```

### 4. Stepwise Builders, Container Aliasing & Non-Punitive JSDoc

`bs` tracks heap allocation sites (`AllocId`): uniquely owned local `{}` and `[]` builders evolve via exact **strong updates**, then transition automatically to sound **weak updates** as soon as they escape into another container or closure. Optional JSDoc tags refine opaque boundaries (`JSON.parse`) without punishing stale comments on concrete values:

```js
function buildPacket(id) {
  const pkt = {};
  pkt.id = id;
  const items = [];
  items.push(10);
  pkt.items = items;
  return pkt;
}

const p = buildPacket("abc"); // { id: string, items: 10[] }

// Container-element aliasing: `bs` knows `targets[0]` aliases `last`
const last = { f: 1 };
const targets = [last];
targets[0].f = () => "ok";
last.f(); // Safe (`last.f` widened to `1 | (() => string)`)

/**
 * @typedef {Object} User
 * @property {string} name
 * @property {number} [age]
 */
function parseUser(raw) {
  const u = /** @type {User} */ (JSON.parse(raw));
  return u; // { age?: number, name: string }
}
```

### 5. First-Class HTML `<script>` & `<script type="importmap">` Verification

Point `bs check` or `bs lsp` directly at `.html` files. Classic `<script>` blocks share document globals in order, `<script type="module">` blocks stay isolated and resolve `<script type="importmap">` bare specifiers, non-JS MIME blocks (`application/json`) are skipped, and every diagnostic and hover maps to exact `.html` line and column coordinates:

```html
<!doctype html>
<html>
  <head>
    <script type="importmap">
      { "imports": { "@app/": "./src/" } }
    </script>
  </head>
  <body>
    <script type="application/json">{ "ignored": true }</script>

    <script>
      function wrap(x) {
        return [x];
      }
    </script>

    <script>
      const items = wrap("hello"); // string[] (shared classic script scope)
    </script>

    <script type="module">
      import { format } from "@app/format.js";
      const el = document.getElementById("out");
      if (el !== null) {
        el.textContent = format(42);
      }
    </script>
  </body>
</html>
```

---

## Comparison: `bs` vs. TypeScript (`checkJs`) vs. ESLint

| Capability on Plain Unannotated `.js` / `.html` | `bs` | `tsc --checkJs` | ESLint |
| :--- | :---: | :---: | :---: |
| Polymorphic inference without JSDoc (`wrap(x) => [x]`) | **Yes** | Collapses to `any[]` | No |
| Shape inference & checking on uncalled function parameters | **Yes** | Collapses to `any` | No |
| Call-site-pruned exception inference (`throws` / dead `catch`) | **Yes** | No | No |
| Typed `catch (e)` & `instanceof` exception subtraction | **Yes** | Always `unknown`/`any` | No |
| Unhandled rejecting `Promise<T, E>` detection | **Yes** | No rejection types | Partial (needs TS types) |
| Stepwise local object builders (`const o = {}; o.x = 1;`) | **Yes** | Error or `any` | N/A |
| Correlated union dispatch (`handlers[msg.kind](msg.val)`) | **Yes** | Rejected (`never`) | No |
| Plain-JS assertion narrowing (`assert(x)` without `: asserts x`) | **Yes** | Rejected without TS syntax | No |
| Detached method `this` crash detection (`const f = obj.m; f()`) | **Yes** | Missed by default | Partial (needs TS types) |
| Inline `.html` `<script>` & `<script type="importmap">` analysis | **Yes** | Ignored | Plugin only (no types) |
| Consumes `.d.ts` & JSDoc hints without punishing stale docs | **Yes** | Rigid | No |

---

## Learn More (Documentation)

### Guides & Comparisons
- **[User Guide (`docs/USER_GUIDE.md`)](./docs/USER_GUIDE.md)** — Deep dive into polymorphism, 3-valued control-flow narrowing, `AllocId` builders, `this`, call-site exception & `Promise<T, E>` rejection proving, HTML `<script>` support, `.d.ts`/JSDoc boundary hints, CLI flags, and LSP features.
- **[`bs` vs. TypeScript (`docs/VS_TYPESCRIPT.md`)](./docs/VS_TYPESCRIPT.md)** — Side-by-side examples of real runtime bugs `bs` catches that TypeScript misses, valid dynamic JS patterns TypeScript rejects that `bs` proves safe, and honest trade-offs where TypeScript is still the better choice.
- **[Benchmarks & Reproducible Corpora (`docs/BENCHMARKS.md`)](./docs/BENCHMARKS.md)** — Latency, memory, early-cutoff invalidation, and zero-false-positive measurements across the 500-file synthetic workspace and pinned `three.js`, `acorn`, and `express` repositories.

### Architecture, Verification & Research
- **[Architecture (`docs/ARCHITECTURE.md`)](./docs/ARCHITECTURE.md)** — Compiler-enforced `caps: []` pure core, SIMD JS/HTML/`.d.ts` frontend, arena CFG+SSA+`PathGuardId` lowering, polar `Simple-sub` + DNF `ConditionalThrow` solver, `PoolTasks` parallel Tarjan-SCC workspace engine, and LSP server internals.
- **[Canonical Twoslash Test Corpus (`docs/TEST_CORPUS.md`)](./docs/TEST_CORPUS.md)** — Inline `// ^?`, `// @throws:`, `// @error:`, `// @warn:`, and `// @no-error` specification fixtures covering every inference and verification rule.
- **[Research References & Novel Extensions (`docs/REFERENCES.md`)](./docs/REFERENCES.md)** — Academic bibliography with DOIs (Damas–Milner, Parreaux *Simple-sub*, Lindahl–Sagonas *Success Typing*, Leroy–Pessaux exception rows, Tobin-Hochstadt *Occurrence Typing*, TAJS, Blanchet escape analysis, Blood failure/capability rows), original `bs` extensions (§5), and engineering lab notes (§6).
- **[Development Roadmap (`docs/ROADMAP.md`)](./docs/ROADMAP.md)** — Completed Phases 0–8 vertical slices and exit gates.
- **[Contributor & Agent Playbook (`AGENTS.md`)](./AGENTS.md)** — Architectural invariants, idiomatic Blood conventions, testing/fuzzing discipline, and workflow guide.
