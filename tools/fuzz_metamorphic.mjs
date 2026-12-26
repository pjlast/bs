#!/usr/bin/env node
// Layer 3 Metamorphic Law Fuzzer (`tools/fuzz_metamorphic.mjs`)
//
// In-process metamorphic fuzzer using `BsWasmClient` (`site/wasm/bs.wasm`) and
// `node:vm` V8 crash verification to test three semantic laws:
//
//   Law M1 — JSDoc Non-Masking (Comment-Erasure Crash Preservation)
//     Adding JSDoc comments (without `@param {*}`/`any` escapes on the crashing
//     flow) cannot prevent V8 from crashing, so if unannotated P crashes in V8
//     and bs reports >= 1 Tier-1 error, every JSDoc-annotated variant P1..P8
//     MUST still report >= 1 Tier-1 error.
//
//   Law M2 — 5-Layout Module-Split & HTML `<script>` Equivalence
//     Valid and invalid (Defs, Main) programs must agree across:
//       1. Single-file ESM (`/single.js`)
//       2. 2-file ESM (`/lib.js` -> `/main.js`)
//       3. 2-file CommonJS (`/lib.cjs` -> `/main.cjs`)
//       4. 4-file Diamond ESM (`/base.js` -> `/left.js`, `/right.js` -> `/main.js`)
//       5. Single `.html` with 2 sequential classic `<script>` blocks (`/app.html`)
//       6. 2-file Cyclic ESM (`/a.js` <-> `/b.js` with JSDoc `import(...)` type)
//     plus zero out-of-bounds / leaked EOF diagnostic spans.
//
//   Law M3 — Dynamic Monotonicity & Call-Site Specialization Isolation
//     - Replacing a concrete literal binding `const x = <lit>` with
//       `const x = JSON.parse(raw)` must not increase non-JSDoc Tier-1 errors.
//     - Appending an unrelated call `const r2 = fn(argB)` must not change the
//       inferred `// ^?` type string of an earlier call `const r1 = fn(argA)`.
//
// Usage:
//   node tools/fuzz_metamorphic.mjs [--iterations 500] [--seed 0x4D455441]
//                                   [--repro-seed <hex|int>] [--law all|m1|m2|m3]

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import { BsWasmClient } from "../site/js/wasm_client.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const WASM_PATH = path.join(ROOT, "site", "wasm", "bs.wasm");

// ---------------------------------------------------------------------------
// CLI Parsing
// ---------------------------------------------------------------------------

function parseIntAuto(s) {
  if (typeof s !== "string" || s.length === 0) {
    throw new Error(`Invalid integer value: ${s}`);
  }
  const v = s.startsWith("0x") || s.startsWith("0X") ? parseInt(s, 16) : parseInt(s, 10);
  if (!Number.isFinite(v)) {
    throw new Error(`Invalid integer value: ${s}`);
  }
  return v >>> 0;
}

function parseArgs(argv) {
  const opts = {
    iterations: 500,
    seed: 0x4d455441,
    reproSeed: null,
    law: "all",
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--iterations" && i + 1 < argv.length) {
      opts.iterations = Math.max(1, parseIntAuto(argv[++i]));
    } else if (arg === "--seed" && i + 1 < argv.length) {
      opts.seed = parseIntAuto(argv[++i]);
    } else if (arg === "--repro-seed" && i + 1 < argv.length) {
      opts.reproSeed = parseIntAuto(argv[++i]);
    } else if (arg === "--law" && i + 1 < argv.length) {
      const l = argv[++i].toLowerCase();
      if (!["all", "m1", "m2", "m3"].includes(l)) {
        throw new Error(`Invalid --law '${l}'; expected all|m1|m2|m3`);
      }
      opts.law = l;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node tools/fuzz_metamorphic.mjs [--iterations N] [--seed HEX|INT] [--repro-seed HEX|INT] [--law all|m1|m2|m3]"
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

// ---------------------------------------------------------------------------
// Deterministic Seeded PRNG (Mulberry32)
// ---------------------------------------------------------------------------

function makeRng(seed) {
  let state = seed >>> 0;
  return {
    nextU32() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0);
    },
    next() {
      return this.nextU32() / 4294967296;
    },
    int(min, maxInclusive) {
      if (maxInclusive <= min) return min;
      return min + (this.nextU32() % (maxInclusive - min + 1));
    },
    pick(arr) {
      return arr[this.nextU32() % arr.length];
    },
    bool(p = 0.5) {
      return this.next() < p;
    },
  };
}

function fmtSeed(s) {
  return "0x" + (s >>> 0).toString(16).toUpperCase().padStart(8, "0");
}

// ---------------------------------------------------------------------------
// BsWasmClient & node:vm Helpers
// ---------------------------------------------------------------------------

function analyzeFiles(client, files, activePath, opts = {}) {
  const req = {
    files,
    active_path: activePath,
    source_type: opts.sourceType ?? (files.length > 1 ? "auto" : "module"),
    strict_throws: Boolean(opts.strictThrows),
    explain_line: 1,
    explain_col: 1,
    include_cfg: false,
  };
  return client.analyze(req).response;
}

function analyzeSingle(client, code, filePath = "/test.js", opts = {}) {
  return analyzeFiles(client, [{ path: filePath, content: code }], filePath, opts);
}

function runV8(code, timeoutMs = 50) {
  try {
    vm.runInNewContext(code, {}, { timeout: timeoutMs, filename: "fuzz.js" });
    return { threw: false, errorName: "", errorMessage: "" };
  } catch (err) {
    const errorName = err && typeof err.name === "string" ? err.name : "Error";
    const errorMessage = err && typeof err.message === "string" ? err.message : String(err);
    return { threw: true, errorName, errorMessage };
  }
}

function isJsdocDiag(d) {
  if (!d || d.severity !== "error") return false;
  const code = d.code || "";
  const msg = d.message || "";
  return code.startsWith("jsdoc_") || msg.startsWith("JSDoc ");
}

function nonJsdocTier1Errors(resp) {
  return (resp.diagnostics || []).filter((d) => d.severity === "error" && !isJsdocDiag(d)).length;
}

function totalErrors(resp) {
  if (resp.stats && typeof resp.stats.error_count === "number") {
    return resp.stats.error_count;
  }
  return (resp.files || []).reduce((sum, f) => sum + (f.error_count || 0), 0);
}

function formatDiags(resp) {
  return (resp.diagnostics || [])
    .map((d) => `${d.file}:${d.start.line + 1}:${d.start.col + 1} [${d.severity}${d.code ? ":" + d.code : ""}] ${d.message}`)
    .join("\n    ");
}

function checkSpanBounds(resp, files) {
  const lineCounts = new Map();
  for (const f of files) {
    const lines = f.content.split("\n");
    lineCounts.set(f.path, lines.length);
  }
  const bad = [];
  for (const d of resp.diagnostics || []) {
    const count = lineCounts.get(d.file);
    if (count === undefined) {
      bad.push(`diag references unknown file ${d.file}: ${d.message}`);
      continue;
    }
    if (d.start.line < 0 || d.start.line >= count) {
      bad.push(`out-of-bounds start.line=${d.start.line} (file ${d.file} has ${count} lines): ${d.message}`);
    }
    if (d.start.col < 0) {
      bad.push(`negative start.col=${d.start.col} in ${d.file}: ${d.message}`);
    }
    if (d.end && (d.end.line < 0 || d.end.line > count)) {
      bad.push(`out-of-bounds end.line=${d.end.line} (file ${d.file} has ${count} lines): ${d.message}`);
    }
  }
  return bad;
}

// ---------------------------------------------------------------------------
// Failure Recording
// ---------------------------------------------------------------------------

function makeTracker() {
  const stats = {
    m1: { checks: 0, skipped: 0, violations: 0, variantsChecked: 0 },
    m2: { checks: 0, skipped: 0, violations: 0, layoutsChecked: 0 },
    m3: { checks: 0, skipped: 0, violations: 0, monoChecks: 0, isoChecks: 0 },
  };
  const seenKeys = new Set();
  const failures = [];

  function record(law, key, summary, detail) {
    stats[law].violations++;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      failures.push({ law, key, summary, detail });
    }
  }

  return { stats, failures, record };
}

// ---------------------------------------------------------------------------
// Law M1 — JSDoc Non-Masking (Comment-Erasure Crash Preservation)
// ---------------------------------------------------------------------------

const PROPS = ["name", "value", "count", "label", "data", "item", "id", "title"];
const NUM_LITS = [1, 2, 7, 13, 42, 99];
const STR_LITS = ['"a"', '"ok"', '"hi"', '"bs"', '"x"'];

function makeM1Templates(rng) {
  const prop = rng.pick(PROPS);
  const num = rng.pick(NUM_LITS);
  const str = rng.pick(STR_LITS);

  const templates = [
    // 1. Conditional return null dereferenced by caller
    () => {
      const base = [
        `function fetchObj(flag) {`,
        `  if (flag) {`,
        `    return { ${prop}: ${num} };`,
        `  }`,
        `  return null;`,
        `}`,
        `const res = fetchObj(false);`,
        `res.${prop};`,
      ].join("\n");
      const variants = [
        {
          name: "accurate_param",
          code: `/** @param {boolean} flag */\n` + base,
        },
        {
          name: "lying_returns_string",
          code: `/** @returns {string} */\n` + base,
        },
        {
          name: "nullable_nominal_returns",
          code: `class User { constructor(v) { this.${prop} = v; } }\n/** @returns {User} */\n` + base,
        },
        {
          name: "nonnull_nominal_returns",
          code: `class User { constructor(v) { this.${prop} = v; } }\n/** @returns {!User} */\n` + base,
        },
        {
          name: "local_type_annot",
          code: [
            `function fetchObj(flag) {`,
            `  if (flag) {`,
            `    return { ${prop}: ${num} };`,
            `  }`,
            `  return null;`,
            `}`,
            `/** @type {string | undefined} */`,
            `const res = fetchObj(false);`,
            `res.${prop};`,
          ].join("\n"),
        },
        {
          name: "template_wrapper",
          code: [
            `/** @template T @param {() => T} fn @returns {T} */`,
            `function run(fn) { return fn(); }`,
            `function fetchObj(flag) {`,
            `  if (flag) {`,
            `    return { ${prop}: ${num} };`,
            `  }`,
            `  return null;`,
            `}`,
            `const res = run(() => fetchObj(false));`,
            `res.${prop};`,
          ].join("\n"),
        },
        {
          name: "bounded_template_wrapper",
          code: [
            `class User { constructor(v) { this.${prop} = v; } }`,
            `/** @template {User} T @param {T} x @returns {T} */`,
            `function idBound(x) { return x; }`,
            `function fetchObj(flag) {`,
            `  if (flag) {`,
            `    return new User(${num});`,
            `  }`,
            `  return null;`,
            `}`,
            `const res = idBound(fetchObj(false));`,
            `res.${prop};`,
          ].join("\n"),
        },
        {
          name: "broad_jsdoc3_returns_object",
          code: `/** @returns {Object} */\n` + base,
        },
      ];
      return { id: "cond_null_deref", base, variants };
    },

    // 2. Class helper returning User | null dereferenced by caller
    () => {
      const base = [
        `class User {`,
        `  constructor(v) { this.${prop} = v; }`,
        `}`,
        `function getUser(ok) {`,
        `  return ok ? new User(${str}) : null;`,
        `}`,
        `const u = getUser(false);`,
        `u.${prop};`,
      ].join("\n");
      const variants = [
        {
          name: "accurate_param",
          code: base.replace("function getUser", "/** @param {boolean} ok */\nfunction getUser"),
        },
        {
          name: "lying_returns_number",
          code: base.replace("function getUser", "/** @returns {number} */\nfunction getUser"),
        },
        {
          name: "nullable_nominal_returns",
          code: base.replace("function getUser", "/** @returns {User} */\nfunction getUser"),
        },
        {
          name: "nonnull_nominal_returns",
          code: base.replace("function getUser", "/** @returns {!User} */\nfunction getUser"),
        },
        {
          name: "local_type_annot_nonnull",
          code: base.replace("const u = getUser(false);", "/** @type {!User} */\nconst u = getUser(false);"),
        },
        {
          name: "template_wrapper",
          code: [
            `/** @template T @param {() => T} fn @returns {T} */`,
            `function run(fn) { return fn(); }`,
            `class User { constructor(v) { this.${prop} = v; } }`,
            `function getUser(ok) { return ok ? new User(${str}) : null; }`,
            `const u = run(() => getUser(false));`,
            `u.${prop};`,
          ].join("\n"),
        },
        {
          name: "bounded_template_wrapper",
          code: [
            `class User { constructor(v) { this.${prop} = v; } }`,
            `/** @template {User} T @param {T} x @returns {T} */`,
            `function pass(x) { return x; }`,
            `function getUser(ok) { return ok ? new User(${str}) : null; }`,
            `const u = pass(getUser(false));`,
            `u.${prop};`,
          ].join("\n"),
        },
        {
          name: "broad_jsdoc3_returns_object",
          code: base.replace("function getUser", "/** @returns {Object} */\nfunction getUser"),
        },
      ];
      return { id: "class_null_deref", base, variants };
    },

    // 3. Wrong-type return called by caller
    () => {
      const lit = rng.pick([String(num), str, "true", "null"]);
      const base = [
        `function getHandler(flag) {`,
        `  return flag ? (() => ${num}) : ${lit};`,
        `}`,
        `const h = getHandler(false);`,
        `h();`,
      ].join("\n");
      const variants = [
        { name: "accurate_param", code: `/** @param {boolean} flag */\n` + base },
        { name: "lying_returns_number", code: `/** @returns {number} */\n` + base },
        { name: "nominal_returns_user", code: `class User {}\n/** @returns {User} */\n` + base },
        { name: "nonnull_returns_user", code: `class User {}\n/** @returns {!User} */\n` + base },
        {
          name: "local_type_annot",
          code: base.replace("const h = getHandler(false);", "/** @type {string | undefined} */\nconst h = getHandler(false);"),
        },
        {
          name: "template_wrapper",
          code: [
            `/** @template T @param {() => T} fn @returns {T} */`,
            `function run(fn) { return fn(); }`,
            `function getHandler(flag) { return flag ? (() => ${num}) : ${lit}; }`,
            `const h = run(() => getHandler(false));`,
            `h();`,
          ].join("\n"),
        },
        {
          name: "bounded_template_wrapper",
          code: [
            `class User {}`,
            `/** @template {User} T @param {() => T} fn @returns {T} */`,
            `function runBound(fn) { return fn(); }`,
            `function getHandler(flag) { return flag ? (() => ${num}) : ${lit}; }`,
            `const h = runBound(() => getHandler(false));`,
            `h();`,
          ].join("\n"),
        },
        { name: "broad_jsdoc3_returns_object", code: `/** @returns {Object} */\n` + base },
      ];
      return { id: "wrong_type_return_call", base, variants };
    },

    // 4. Math.max(0, undefined) producing NaN throwing TypeError
    () => {
      const base = [
        `function compute(x) {`,
        `  const m = Math.max(0, x);`,
        `  if (Number.isNaN(m)) {`,
        `    throw new TypeError("unexpected NaN");`,
        `  }`,
        `  return m;`,
        `}`,
        `compute(undefined);`,
      ].join("\n");
      const variants = [
        { name: "accurate_param_undef", code: `/** @param {number | undefined} x */\n` + base },
        { name: "lying_returns_number", code: `/** @returns {number} */\n` + base },
        { name: "lying_returns_string", code: `/** @returns {string} */\n` + base },
        { name: "lying_param_number", code: `/** @param {number} x */\n` + base },
        {
          name: "local_type_annot",
          code: base.replace("const m = Math.max(0, x);", "/** @type {number} */\n  const m = Math.max(0, x);"),
        },
        {
          name: "template_wrapper",
          code: [
            `/** @template T @param {() => T} fn @returns {T} */`,
            `function run(fn) { return fn(); }`,
            base.replace("compute(undefined);", "run(() => compute(undefined));"),
          ].join("\n"),
        },
        {
          name: "bounded_template_wrapper",
          code: [
            `class User {}`,
            `/** @template {number} T @param {T} x @returns {T} */`,
            `function idNum(x) { return x; }`,
            base.replace("compute(undefined);", "idNum(compute(undefined));"),
          ].join("\n"),
        },
        { name: "broad_jsdoc3_returns_object", code: `/** @returns {Object} */\n` + base },
      ];
      return { id: "math_max_nan_throw", base, variants };
    },

    // 5. Array helper returning array | null dereferenced by caller
    () => {
      const base = [
        `function getItems(flag) {`,
        `  return flag ? [${num}, ${num + 1}] : null;`,
        `}`,
        `const xs = getItems(false);`,
        `xs.length;`,
      ].join("\n");
      const variants = [
        { name: "accurate_param", code: `/** @param {boolean} flag */\n` + base },
        { name: "lying_returns_string", code: `/** @returns {string} */\n` + base },
        { name: "nullable_nominal_returns", code: `class User {}\n/** @returns {User} */\n` + base },
        { name: "nonnull_nominal_returns", code: `class User {}\n/** @returns {!User} */\n` + base },
        {
          name: "local_type_annot",
          code: base.replace("const xs = getItems(false);", "/** @type {!Array} */\nconst xs = getItems(false);"),
        },
        {
          name: "template_wrapper",
          code: [
            `/** @template T @param {() => T} fn @returns {T} */`,
            `function run(fn) { return fn(); }`,
            `function getItems(flag) { return flag ? [${num}, ${num + 1}] : null; }`,
            `const xs = run(() => getItems(false));`,
            `xs.length;`,
          ].join("\n"),
        },
        {
          name: "bounded_template_wrapper",
          code: [
            `/** @template {Array} T @param {T} x @returns {T} */`,
            `function passArr(x) { return x; }`,
            `function getItems(flag) { return flag ? [${num}, ${num + 1}] : null; }`,
            `const xs = passArr(getItems(false));`,
            `xs.length;`,
          ].join("\n"),
        },
        { name: "broad_jsdoc3_returns_array", code: `/** @returns {Array} */\n` + base },
      ];
      return { id: "array_null_deref", base, variants };
    },

    // 6. Calling non-callable value
    () => {
      const val = rng.pick([String(num), str, "null", "undefined", "true"]);
      const base = [
        `function getVal() { return ${val}; }`,
        `const f = getVal();`,
        `f();`,
      ].join("\n");
      const variants = [
        { name: "accurate_returns", code: `/** @returns {${val === "null" ? "null" : val === "undefined" ? "undefined" : val === "true" ? "boolean" : val.startsWith('"') ? "string" : "number"}} */\n` + base },
        { name: "lying_returns_number", code: `/** @returns {number} */\n` + base },
        { name: "lying_returns_string", code: `/** @returns {string} */\n` + base },
        { name: "nonnull_user_returns", code: `class User {}\n/** @returns {!User} */\n` + base },
        { name: "local_type_annot", code: base.replace("const f = getVal();", "/** @type {string | undefined} */\nconst f = getVal();") },
        {
          name: "template_wrapper",
          code: [
            `/** @template T @param {() => T} fn @returns {T} */`,
            `function run(fn) { return fn(); }`,
            `function getVal() { return ${val}; }`,
            `const f = run(() => getVal());`,
            `f();`,
          ].join("\n"),
        },
        {
          name: "bounded_template_wrapper",
          code: [
            `class User {}`,
            `/** @template {User} T @param {() => T} fn @returns {T} */`,
            `function runBound(fn) { return fn(); }`,
            `function getVal() { return ${val}; }`,
            `const f = runBound(() => getVal());`,
            `f();`,
          ].join("\n"),
        },
        { name: "broad_jsdoc3_returns_object", code: `/** @returns {Object} */\n` + base },
      ];
      return { id: "call_non_callable", base, variants };
    },

    // 7. `new` on arrow / primitive
    () => {
      const target = rng.pick([`() => ${num}`, String(num), str, "null"]);
      const base = [
        `function getCtor() { return ${target}; }`,
        `const C = getCtor();`,
        `new C();`,
      ].join("\n");
      const variants = [
        { name: "accurate_param_dummy", code: `/** @param {number} n */\nfunction getCtor(n) { return ${target}; }\nconst C = getCtor(${num});\nnew C();` },
        { name: "lying_returns_number", code: `/** @returns {number} */\n` + base },
        { name: "nullable_nominal_returns", code: `class User {}\n/** @returns {User} */\n` + base },
        { name: "nonnull_nominal_returns", code: `class User {}\n/** @returns {!User} */\n` + base },
        { name: "local_type_annot", code: base.replace("const C = getCtor();", "/** @type {string | undefined} */\nconst C = getCtor();") },
        {
          name: "template_wrapper",
          code: [
            `/** @template T @param {() => T} fn @returns {T} */`,
            `function run(fn) { return fn(); }`,
            `function getCtor() { return ${target}; }`,
            `const C = run(() => getCtor());`,
            `new C();`,
          ].join("\n"),
        },
        {
          name: "bounded_template_wrapper",
          code: [
            `class User {}`,
            `/** @template {User} T @param {() => T} fn @returns {T} */`,
            `function runBound(fn) { return fn(); }`,
            `function getCtor() { return ${target}; }`,
            `const C = runBound(() => getCtor());`,
            `new C();`,
          ].join("\n"),
        },
        { name: "broad_jsdoc3_returns_object", code: `/** @returns {Object} */\n` + base },
      ];
      return { id: "new_non_constructor", base, variants };
    },

    // 8. `"k" in prim`
    () => {
      const prim = rng.pick([String(num), str, "true", "null", "undefined"]);
      const base = [
        `function getTarget() { return ${prim}; }`,
        `const t = getTarget();`,
        `const has = "${prop}" in t;`,
      ].join("\n");
      const variants = [
        { name: "accurate_param_dummy", code: `/** @param {boolean} b */\nfunction getTarget(b) { return ${prim}; }\nconst t = getTarget(false);\nconst has = "${prop}" in t;` },
        { name: "lying_returns_string", code: `/** @returns {string} */\n` + base },
        { name: "nullable_nominal_returns", code: `class User {}\n/** @returns {User} */\n` + base },
        { name: "nonnull_nominal_returns", code: `class User {}\n/** @returns {!User} */\n` + base },
        { name: "local_type_annot", code: base.replace("const t = getTarget();", "/** @type {number | undefined} */\nconst t = getTarget();") },
        {
          name: "template_wrapper",
          code: [
            `/** @template T @param {() => T} fn @returns {T} */`,
            `function run(fn) { return fn(); }`,
            `function getTarget() { return ${prim}; }`,
            `const t = run(() => getTarget());`,
            `const has = "${prop}" in t;`,
          ].join("\n"),
        },
        {
          name: "bounded_template_wrapper",
          code: [
            `class User {}`,
            `/** @template {User} T @param {() => T} fn @returns {T} */`,
            `function runBound(fn) { return fn(); }`,
            `function getTarget() { return ${prim}; }`,
            `const t = runBound(() => getTarget());`,
            `const has = "${prop}" in t;`,
          ].join("\n"),
        },
        { name: "broad_jsdoc3_returns_object", code: `/** @returns {Object} */\n` + base },
      ];
      return { id: "in_operator_prim", base, variants };
    },

    // 9. Iterating non-iterable
    () => {
      const bad = rng.pick([String(num), "null", "undefined", `{ ${prop}: ${num} }`]);
      const base = [
        `function getSeq() { return ${bad}; }`,
        `const seq = getSeq();`,
        `for (const x of seq) { x; }`,
      ].join("\n");
      const variants = [
        { name: "accurate_param_dummy", code: `/** @param {number} n */\nfunction getSeq(n) { return ${bad}; }\nconst seq = getSeq(${num});\nfor (const x of seq) { x; }` },
        { name: "lying_returns_number", code: `/** @returns {number} */\n` + base },
        { name: "nullable_nominal_returns", code: `class User {}\n/** @returns {User} */\n` + base },
        { name: "nonnull_nominal_returns", code: `class User {}\n/** @returns {!User} */\n` + base },
        { name: "local_type_annot", code: base.replace("const seq = getSeq();", "/** @type {string | undefined} */\nconst seq = getSeq();") },
        {
          name: "template_wrapper",
          code: [
            `/** @template T @param {() => T} fn @returns {T} */`,
            `function run(fn) { return fn(); }`,
            `function getSeq() { return ${bad}; }`,
            `const seq = run(() => getSeq());`,
            `for (const x of seq) { x; }`,
          ].join("\n"),
        },
        {
          name: "bounded_template_wrapper",
          code: [
            `class User {}`,
            `/** @template {User} T @param {() => T} fn @returns {T} */`,
            `function runBound(fn) { return fn(); }`,
            `function getSeq() { return ${bad}; }`,
            `const seq = runBound(() => getSeq());`,
            `for (const x of seq) { x; }`,
          ].join("\n"),
        },
        { name: "broad_jsdoc3_returns_array", code: `/** @returns {Array} */\n` + base },
      ];
      return { id: "iterate_non_iterable", base, variants };
    },

    // 10. Unguarded throw on concrete argument
    () => {
      const base = [
        `function check(n) {`,
        `  if (n < 0) throw new RangeError("negative");`,
        `  return n;`,
        `}`,
        `check(-${num});`,
      ].join("\n");
      const variants = [
        { name: "accurate_param", code: `/** @param {number} n */\n` + base },
        { name: "lying_returns_string", code: `/** @returns {string} */\n` + base },
        { name: "nullable_nominal_returns", code: `class User {}\n/** @returns {User} */\n` + base },
        { name: "nonnull_nominal_returns", code: `class User {}\n/** @returns {!User} */\n` + base },
        { name: "local_type_annot", code: base.replace(`check(-${num});`, `/** @type {number} */\nconst r = check(-${num});`) },
        {
          name: "template_wrapper",
          code: [
            `/** @template T @param {() => T} fn @returns {T} */`,
            `function run(fn) { return fn(); }`,
            base.replace(`check(-${num});`, `run(() => check(-${num}));`),
          ].join("\n"),
        },
        {
          name: "bounded_template_wrapper",
          code: [
            `class User {}`,
            `/** @template {number} T @param {T} n @returns {T} */`,
            `function idNum(n) { return n; }`,
            base.replace(`check(-${num});`, `idNum(check(-${num}));`),
          ].join("\n"),
        },
        { name: "broad_jsdoc3_returns_object", code: `/** @returns {Object} */\n` + base },
      ];
      return { id: "unguarded_throw_concrete", base, variants };
    },

    // 11. Property overwrite `o.fn = null; o.fn();`
    () => {
      const base = [
        `function makeBox() {`,
        `  const o = { fn: () => ${num} };`,
        `  o.fn = null;`,
        `  return o;`,
        `}`,
        `const box = makeBox();`,
        `box.fn();`,
      ].join("\n");
      const variants = [
        { name: "accurate_param_dummy", code: `/** @param {boolean} flag */\nfunction makeBox(flag) { const o = { fn: () => ${num} }; o.fn = null; return o; }\nconst box = makeBox(false);\nbox.fn();` },
        { name: "lying_returns_number", code: `/** @returns {number} */\n` + base },
        { name: "nullable_nominal_returns", code: `class User {}\n/** @returns {User} */\n` + base },
        { name: "nonnull_nominal_returns", code: `class User {}\n/** @returns {!User} */\n` + base },
        { name: "local_type_annot", code: base.replace("const box = makeBox();", "/** @type {!Object} */\nconst box = makeBox();") },
        {
          name: "template_wrapper",
          code: [
            `/** @template T @param {() => T} fn @returns {T} */`,
            `function run(fn) { return fn(); }`,
            `function makeBox() { const o = { fn: () => ${num} }; o.fn = null; return o; }`,
            `const box = run(() => makeBox());`,
            `box.fn();`,
          ].join("\n"),
        },
        {
          name: "bounded_template_wrapper",
          code: [
            `class User {}`,
            `/** @template {User} T @param {() => T} fn @returns {T} */`,
            `function runBound(fn) { return fn(); }`,
            `function makeBox() { const o = { fn: () => ${num} }; o.fn = null; return o; }`,
            `const box = runBound(() => makeBox());`,
            `box.fn();`,
          ].join("\n"),
        },
        { name: "broad_jsdoc3_returns_object", code: `/** @returns {Object} */\n` + base },
      ];
      return { id: "prop_overwrite_null_call", base, variants };
    },

    // 12. try..finally crash flow
    () => {
      const base = [
        `function load(flag) {`,
        `  let r = null;`,
        `  try {`,
        `    if (flag) {`,
        `      r = { ${prop}: ${num} };`,
        `    }`,
        `  } finally {`,
        `  }`,
        `  return r;`,
        `}`,
        `const out = load(false);`,
        `out.${prop};`,
      ].join("\n");
      const variants = [
        { name: "accurate_param", code: `/** @param {boolean} flag */\n` + base },
        { name: "lying_returns_string", code: `/** @returns {string} */\n` + base },
        { name: "nullable_nominal_returns", code: `class User { constructor(v) { this.${prop} = v; } }\n/** @returns {User} */\n` + base },
        { name: "nonnull_nominal_returns", code: `class User { constructor(v) { this.${prop} = v; } }\n/** @returns {!User} */\n` + base },
        { name: "local_type_annot", code: base.replace("const out = load(false);", "/** @type {string | undefined} */\nconst out = load(false);") },
        {
          name: "template_wrapper",
          code: [
            `/** @template T @param {() => T} fn @returns {T} */`,
            `function run(fn) { return fn(); }`,
            `function load(flag) { let r = null; try { if (flag) { r = { ${prop}: ${num} }; } } finally {} return r; }`,
            `const out = run(() => load(false));`,
            `out.${prop};`,
          ].join("\n"),
        },
        {
          name: "bounded_template_wrapper",
          code: [
            `class User { constructor(v) { this.${prop} = v; } }`,
            `/** @template {User} T @param {T} x @returns {T} */`,
            `function pass(x) { return x; }`,
            `function load(flag) { let r = null; try { if (flag) { r = new User(${num}); } } finally {} return r; }`,
            `const out = pass(load(false));`,
            `out.${prop};`,
          ].join("\n"),
        },
        { name: "broad_jsdoc3_returns_object", code: `/** @returns {Object} */\n` + base },
      ];
      return { id: "try_finally_null_deref", base, variants };
    },

    // 13. const reassignment
    () => {
      const base = [
        `const val = ${num};`,
        `val = ${num + 1};`,
      ].join("\n");
      const variants = [
        { name: "accurate_type", code: `/** @type {number} */\n` + base },
        { name: "lying_type_string", code: `/** @type {string} */\n` + base },
        { name: "nominal_user_type", code: `class User {}\n/** @type {User} */\n` + base },
        { name: "nonnull_user_type", code: `class User {}\n/** @type {!User} */\n` + base },
        { name: "local_union_type", code: `/** @type {number | undefined} */\n` + base },
        {
          name: "template_wrapper",
          code: [
            `/** @template T @param {() => T} fn @returns {T} */`,
            `function run(fn) { return fn(); }`,
            `const val = run(() => ${num});`,
            `val = ${num + 1};`,
          ].join("\n"),
        },
        {
          name: "bounded_template_wrapper",
          code: [
            `/** @template {number} T @param {T} x @returns {T} */`,
            `function idNum(x) { return x; }`,
            `const val = idNum(${num});`,
            `val = ${num + 1};`,
          ].join("\n"),
        },
        { name: "broad_jsdoc3_object", code: `/** @type {Object} */\n` + base },
      ];
      return { id: "const_reassignment", base, variants };
    },
  ];

  return rng.pick(templates)();
}

function loadCorpusErrorSeeds(client) {
  const corpusDir = path.join(ROOT, "corpus");
  if (!fs.existsSync(corpusDir)) return [];
  const seeds = [];
  for (const entry of fs.readdirSync(corpusDir).sort()) {
    const errFile = path.join(corpusDir, entry, "errors.js");
    if (!fs.existsSync(errFile)) continue;
    const raw = fs.readFileSync(errFile, "utf8");
    // Strip // @error comments for cleanliness, skip ESM/dynamic snippets that won't run in vm
    if (/^\s*(import|export)\s/m.test(raw)) continue;
    const lines = raw.split("\n").filter((l) => !/^\s*\/\/\s*(@|[\^~]+|\?)/.test(l));
    const code = lines.join("\n").trim();
    if (!code || code.length > 600) continue;
    const v8 = runV8(code, 30);
    if (!v8.threw) continue;
    const resp = analyzeSingle(client, code, "/corpus_err.js");
    if (!resp.ok || totalErrors(resp) < 1) continue;
    seeds.push({ entry, code });
  }
  return seeds;
}

function runM1(client, rng, tracker, iterSeed, corpusSeeds, verbose) {
  // Occasionally test a corpus/*/errors.js seed wrapped with JSDoc annotations
  let sample;
  if (corpusSeeds.length > 0 && rng.bool(0.1)) {
    const cs = rng.pick(corpusSeeds);
    const base = cs.code;
    const fnMatch = base.match(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/);
    const variants = [
      { name: "corpus_leading_returns_object", code: fnMatch ? base.replace(fnMatch[0], `/** @returns {Object} */\n${fnMatch[0]}`) : `/** @type {Object} */\n${base}` },
      { name: "corpus_leading_returns_string", code: fnMatch ? base.replace(fnMatch[0], `/** @returns {string} */\n${fnMatch[0]}`) : `/** @type {string} */\n${base}` },
      { name: "corpus_leading_param_num", code: fnMatch ? base.replace(fnMatch[0], `/** @param {number} _a */\n${fnMatch[0]}`) : `/** @type {number} */\n${base}` },
      { name: "corpus_leading_returns_array", code: fnMatch ? base.replace(fnMatch[0], `/** @returns {Array} */\n${fnMatch[0]}`) : `/** @type {Array} */\n${base}` },
      { name: "corpus_leading_nonnull_user", code: `class __User {}\n` + (fnMatch ? base.replace(fnMatch[0], `/** @returns {!__User} */\n${fnMatch[0]}`) : `/** @type {!__User} */\n${base}`) },
      { name: "corpus_leading_nullable_user", code: `class __User {}\n` + (fnMatch ? base.replace(fnMatch[0], `/** @returns {__User} */\n${fnMatch[0]}`) : `/** @type {__User} */\n${base}`) },
      { name: "corpus_template_wrapper", code: `/** @template T @param {() => T} fn @returns {T} */\nfunction __run(fn) { return fn(); }\n__run(() => {\n${base}\n});` },
      { name: "corpus_type_undef_union", code: `/** @type {string | undefined} */\n` + base },
    ];
    sample = { id: `corpus:${cs.entry}`, base, variants };
  } else {
    sample = makeM1Templates(rng);
  }

  const v8 = runV8(sample.base);
  if (!v8.threw) {
    tracker.stats.m1.skipped++;
    if (verbose) console.log(`[M1 ${fmtSeed(iterSeed)}] skipped ${sample.id}: V8 did not throw`);
    return;
  }

  const baseResp = analyzeSingle(client, sample.base, "/m1_base.js");
  if (!baseResp.ok || totalErrors(baseResp) < 1) {
    tracker.stats.m1.skipped++;
    if (verbose) {
      console.log(`[M1 ${fmtSeed(iterSeed)}] skipped ${sample.id}: unannotated bs reported ${totalErrors(baseResp)} errors`);
    }
    return;
  }

  tracker.stats.m1.checks++;
  for (const v of sample.variants) {
    tracker.stats.m1.variantsChecked++;
    const vResp = analyzeSingle(client, v.code, `/m1_${v.name}.js`);
    if (!vResp.ok) {
      tracker.record(
        "m1",
        `m1:${sample.id}:${v.name}:not_ok`,
        `M1 ${sample.id} variant '${v.name}' returned ok=false: ${vResp.error}`,
        `seed=${fmtSeed(iterSeed)}\n--- code ---\n${v.code}`
      );
      continue;
    }
    const errs = totalErrors(vResp);
    if (verbose) {
      console.log(`[M1 ${fmtSeed(iterSeed)}] ${sample.id}/${v.name}: errors=${errs}`);
    }
    if (errs < 1) {
      tracker.record(
        "m1",
        `m1:${sample.id}:${v.name}:masked`,
        `M1 JSDoc masking: ${sample.id} variant '${v.name}' reduced errors from ${totalErrors(baseResp)} to 0 (V8 threw ${v8.errorName}: ${v8.errorMessage})`,
        `seed=${fmtSeed(iterSeed)}\n--- unannotated (errors=${totalErrors(baseResp)}, V8=${v8.errorName}) ---\n${sample.base}\n--- annotated (${v.name}, errors=0) ---\n${v.code}`
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Law M2 — 5-Layout Module-Split & HTML `<script>` Equivalence
// ---------------------------------------------------------------------------

function buildM2Layouts(spec) {
  const layouts = [];
  const namesStr = spec.exports.join(", ");

  // 1. Single-file ESM
  layouts.push({
    name: "single_esm",
    activePath: "/single.js",
    sourceType: "module",
    files: [
      {
        path: "/single.js",
        content: `${spec.defs}\n\n${spec.main}\n`,
      },
    ],
  });

  // 2. 2-file ESM
  layouts.push({
    name: "esm_2file",
    activePath: "/main.js",
    sourceType: "auto",
    files: [
      {
        path: "/lib.js",
        content: `${spec.defs}\nexport { ${namesStr} };\n`,
      },
      {
        path: "/main.js",
        content: `import { ${namesStr} } from "./lib.js";\n${spec.main}\n`,
      },
    ],
  });

  // 3. 2-file CommonJS
  layouts.push({
    name: "cjs_2file",
    activePath: "/main.cjs",
    sourceType: "auto",
    files: [
      {
        path: "/lib.cjs",
        content: `${spec.defs}\nmodule.exports = { ${namesStr} };\n`,
      },
      {
        path: "/main.cjs",
        content: `const { ${namesStr} } = require("./lib.cjs");\n${spec.main}\n`,
      },
    ],
  });

  // 4. 4-file Diamond ESM (when provided)
  if (spec.diamond) {
    layouts.push({
      name: "diamond_4file",
      activePath: "/main.js",
      sourceType: "auto",
      files: spec.diamond,
    });
  }

  // 5. HTML with 2 sequential classic `<script>` blocks
  layouts.push({
    name: "html_2script",
    activePath: "/app.html",
    sourceType: "auto",
    files: [
      {
        path: "/app.html",
        content: `<!doctype html><html><body>\n<script>\n${spec.defs}\n</script>\n<script>\n${spec.main}\n</script>\n</body></html>\n`,
      },
    ],
  });

  // 6. Cyclic 2-file ESM (when provided)
  if (spec.cyclic) {
    layouts.push({
      name: "cyclic_2file",
      activePath: "/b.js",
      sourceType: "auto",
      files: spec.cyclic,
    });
  }

  return layouts;
}

function makeM2Spec(rng) {
  const num = rng.pick(NUM_LITS);
  const str = rng.pick(STR_LITS);
  const prop = rng.pick(PROPS);
  const invalid = rng.bool(0.5);

  const specs = [
    // 1. @param + @returns contract
    () => ({
      id: `jsdoc_param_returns_${invalid ? "invalid" : "valid"}`,
      expectValid: !invalid,
      exports: ["doubleVal"],
      defs: [
        `/**`,
        ` * @param {number} x`,
        ` * @returns {number}`,
        ` */`,
        `function doubleVal(x) { return x * 2; }`,
      ].join("\n"),
      main: invalid
        ? `const out = doubleVal(${str});`
        : `const out = doubleVal(${num});`,
      diamond: [
        { path: "/base.js", content: `export class NumBox { constructor(v) { this.v = v; } }\n` },
        { path: "/left.js", content: `import { NumBox } from "./base.js";\nexport function makeBox() { return new NumBox(${invalid ? str : num}); }\n` },
        { path: "/right.js", content: `import { NumBox } from "./base.js";\n/** @param {NumBox} b @returns {number} */\nexport function readBox(b) { return b.v; }\n` },
        { path: "/main.js", content: `import { makeBox } from "./left.js";\nimport { readBox } from "./right.js";\nconst r = readBox(${invalid ? str : "makeBox()"});\n` },
      ],
      cyclic: [
        { path: "/a.js", content: `import { useTag } from "./b.js";\nexport class Tag { constructor(v) { this.v = v; } }\nexport const t0 = useTag(${invalid ? num : `new Tag(${str})`});\n` },
        { path: "/b.js", content: `/** @param {import("./a.js").Tag} tag */\nexport function useTag(tag) { return tag; }\n` },
      ],
    }),

    // 2. @abstract class instantiation
    () => ({
      id: `class_abstract_${invalid ? "invalid" : "valid"}`,
      expectValid: !invalid,
      exports: ["Base", "Sub"],
      defs: [
        `/** @abstract */`,
        `class Base {`,
        `  /** @abstract @returns {number} */`,
        `  get() { return 0; }`,
        `}`,
        `class Sub extends Base {`,
        `  get() { return ${num}; }`,
        `}`,
      ].join("\n"),
      main: invalid
        ? `const inst = new Base();`
        : `const inst = new Sub();\nconst v = inst.get();`,
      diamond: [
        { path: "/base.js", content: `/** @abstract */\nexport class Base { /** @abstract @returns {number} */ get() { return 0; } }\n` },
        { path: "/left.js", content: `import { Base } from "./base.js";\nexport class Sub extends Base { get() { return ${num}; } }\nexport function make() { return new ${invalid ? "Base" : "Sub"}(); }\n` },
        { path: "/right.js", content: `import { Base } from "./base.js";\n/** @param {Base} b */\nexport function consume(b) { return b.get(); }\n` },
        { path: "/main.js", content: `import { make } from "./left.js";\nimport { consume } from "./right.js";\nconst v = consume(make());\n` },
      ],
    }),

    // 3. @private member access
    () => ({
      id: `class_private_${invalid ? "invalid" : "valid"}`,
      expectValid: !invalid,
      exports: ["Vault"],
      defs: [
        `class Vault {`,
        `  constructor(s) {`,
        `    /** @private */`,
        `    this.secret = s;`,
        `  }`,
        `  read() { return this.secret; }`,
        `}`,
      ].join("\n"),
      main: invalid
        ? `const v = new Vault(${num});\nconst x = v.secret;`
        : `const v = new Vault(${num});\nconst x = v.read();`,
    }),

    // 4. @protected member access
    () => ({
      id: `class_protected_${invalid ? "invalid" : "valid"}`,
      expectValid: !invalid,
      exports: ["Parent", "Child"],
      defs: [
        `class Parent {`,
        `  constructor(k) {`,
        `    /** @protected */`,
        `    this.key = k;`,
        `  }`,
        `}`,
        `class Child extends Parent {`,
        `  readKey() { return this.key; }`,
        `}`,
      ].join("\n"),
      main: invalid
        ? `const p = new Parent(${num});\nconst x = p.key;`
        : `const c = new Child(${num});\nconst x = c.readKey();`,
    }),

    // 5. @readonly property mutation
    () => ({
      id: `class_readonly_${invalid ? "invalid" : "valid"}`,
      expectValid: !invalid,
      exports: ["Config"],
      defs: [
        `class Config {`,
        `  constructor(p) {`,
        `    /** @readonly */`,
        `    this.${prop} = p;`,
        `  }`,
        `}`,
      ].join("\n"),
      main: invalid
        ? `const cfg = new Config(${num});\ncfg.${prop} = ${num + 1};`
        : `const cfg = new Config(${num});\nconst v = cfg.${prop};`,
    }),

    // 6. @typedef shape check
    () => ({
      id: `typedef_shape_${invalid ? "invalid" : "valid"}`,
      expectValid: !invalid,
      exports: ["readRec"],
      defs: [
        `/** @typedef {{ ${prop}: number, ok: boolean }} Rec */`,
        `/** @param {Rec} r */`,
        `function readRec(r) { return r.${prop}; }`,
      ].join("\n"),
      main: invalid
        ? `const out = readRec({ ${prop}: ${str}, ok: true });`
        : `const out = readRec({ ${prop}: ${num}, ok: true });`,
    }),

    // 7. @throws / guarded conditional throw
    () => ({
      id: `conditional_throw_${invalid ? "invalid" : "valid"}`,
      expectValid: !invalid,
      exports: ["requirePositive"],
      defs: [
        `function requirePositive(n) {`,
        `  if (n < 0) throw new RangeError("must be >= 0");`,
        `  return n;`,
        `}`,
      ].join("\n"),
      main: invalid
        ? `const out = requirePositive(-${num});`
        : `const out = requirePositive(${num});`,
    }),

    // 8. Math.max interval producer
    () => ({
      id: `interval_math_max_${invalid ? "invalid" : "valid"}`,
      expectValid: !invalid,
      exports: ["clampNonNeg"],
      defs: [
        `function clampNonNeg(x) {`,
        `  const m = Math.max(0, x);`,
        `  if (Number.isNaN(m)) {`,
        `    throw new TypeError("nan");`,
        `  }`,
        `  return m;`,
        `}`,
      ].join("\n"),
      main: invalid
        ? `const out = clampNonNeg(undefined);`
        : `const out = clampNonNeg(${num});`,
    }),

    // 9. arr.length interval + conditional return null
    () => ({
      id: `arr_length_null_${invalid ? "invalid" : "valid"}`,
      expectValid: !invalid,
      exports: ["firstItem"],
      defs: [
        `function firstItem(arr) {`,
        `  if (arr.length > 0) {`,
        `    return { ${prop}: arr[0] };`,
        `  }`,
        `  return null;`,
        `}`,
      ].join("\n"),
      main: invalid
        ? `const item = firstItem([]);\nconst v = item.${prop};`
        : `const item = firstItem([${num}]);\nconst v = item ? item.${prop} : 0;`,
    }),

    // 10. Diamond nominal class identity
    () => ({
      id: `diamond_nominal_${invalid ? "invalid" : "valid"}`,
      expectValid: !invalid,
      exports: ["Node", "makeNode", "useNode"],
      defs: [
        `class Node { constructor(v) { this.${prop} = v; } }`,
        `function makeNode() { return new Node(${num}); }`,
        `/** @param {Node} n */`,
        `function useNode(n) { return n.${prop}; }`,
      ].join("\n"),
      main: invalid
        ? `const out = useNode({ ${prop}: ${num} });`
        : `const out = useNode(makeNode());`,
      diamond: [
        { path: "/base.js", content: `export class Node { constructor(v) { this.${prop} = v; } }\n` },
        { path: "/left.js", content: `import { Node } from "./base.js";\nexport function makeNode() { return new Node(${num}); }\n` },
        { path: "/right.js", content: `import { Node } from "./base.js";\n/** @param {Node} n */\nexport function useNode(n) { return n.${prop}; }\n` },
        { path: "/main.js", content: `import { makeNode } from "./left.js";\nimport { useNode } from "./right.js";\nconst out = useNode(${invalid ? `{ ${prop}: ${num} }` : "makeNode()"});\n` },
      ],
      cyclic: [
        { path: "/a.js", content: `import { useNode } from "./b.js";\nexport class Node { constructor(v) { this.${prop} = v; } }\nexport const out = useNode(${invalid ? `{ ${prop}: ${num} }` : `new Node(${num})`});\n` },
        { path: "/b.js", content: `/** @param {import("./a.js").Node} n */\nexport function useNode(n) { return n.${prop}; }\n` },
      ],
    }),
  ];

  return rng.pick(specs)();
}

function runM2(client, rng, tracker, iterSeed, verbose) {
  const spec = makeM2Spec(rng);
  const layouts = buildM2Layouts(spec);

  tracker.stats.m2.checks++;
  const results = [];
  for (const layout of layouts) {
    tracker.stats.m2.layoutsChecked++;
    const resp = analyzeFiles(client, layout.files, layout.activePath, {
      sourceType: layout.sourceType,
      strictThrows: false,
    });
    if (!resp.ok) {
      tracker.record(
        "m2",
        `m2:${spec.id}:${layout.name}:not_ok`,
        `M2 ${spec.id} layout '${layout.name}' returned ok=false: ${resp.error}`,
        `seed=${fmtSeed(iterSeed)}\nfiles=${layout.files.map((f) => f.path).join(", ")}`
      );
      continue;
    }

    const spanIssues = checkSpanBounds(resp, layout.files);
    if (spanIssues.length > 0) {
      tracker.record(
        "m2",
        `m2:${spec.id}:${layout.name}:span_oob`,
        `M2 ${spec.id} layout '${layout.name}' emitted out-of-bounds/EOF span: ${spanIssues[0]}`,
        `seed=${fmtSeed(iterSeed)}\nissues:\n  ${spanIssues.join("\n  ")}`
      );
    }

    const errs = totalErrors(resp);
    results.push({ name: layout.name, errs, resp, files: layout.files });
    if (verbose) {
      console.log(`[M2 ${fmtSeed(iterSeed)}] ${spec.id}/${layout.name}: errors=${errs}`);
    }
  }

  for (const r of results) {
    if (spec.expectValid && r.errs !== 0) {
      tracker.record(
        "m2",
        `m2:${spec.id}:${r.name}:unexpected_error`,
        `M2 valid program '${spec.id}' produced ${r.errs} error(s) in layout '${r.name}'`,
        `seed=${fmtSeed(iterSeed)}\ndiags:\n    ${formatDiags(r.resp)}\n--- files ---\n${r.files.map((f) => `// ${f.path}\n${f.content}`).join("\n")}`
      );
    } else if (!spec.expectValid && r.errs < 1) {
      const single = results.find((x) => x.name === "single_esm");
      const singleErrs = single ? single.errs : "?";
      tracker.record(
        "m2",
        `m2:${spec.id}:${r.name}:lost_error`,
        `M2 invalid program '${spec.id}' produced 0 errors in layout '${r.name}' (single_esm=${singleErrs})`,
        `seed=${fmtSeed(iterSeed)}\n--- files ---\n${r.files.map((f) => `// ${f.path}\n${f.content}`).join("\n")}`
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Law M3 — Dynamic Monotonicity & Call-Site Specialization Isolation
// ---------------------------------------------------------------------------

function makeM3MonoProgram(rng) {
  const num = rng.pick(NUM_LITS);
  const str = rng.pick(STR_LITS);
  const prop = rng.pick(PROPS);
  const raw = JSON.stringify({ [prop]: num });

  const templates = [
    () => ({
      id: "null_deref_mono",
      concrete: `const x = null;\nconst v = x.${prop};`,
      dyn: `const raw = ${JSON.stringify(raw)};\nconst x = JSON.parse(raw);\nconst v = x.${prop};`,
    }),
    () => ({
      id: "call_prim_mono",
      concrete: `const x = ${num};\nconst v = x();`,
      dyn: `const raw = ${JSON.stringify(String(num))};\nconst x = JSON.parse(raw);\nconst v = x();`,
    }),
    () => ({
      id: "in_prim_mono",
      concrete: `const x = ${str};\nconst v = "${prop}" in x;`,
      dyn: `const raw = ${JSON.stringify(raw)};\nconst x = JSON.parse(raw);\nconst v = "${prop}" in x;`,
    }),
    () => ({
      id: "for_of_prim_mono",
      concrete: `const x = ${num};\nfor (const e of x) { e; }`,
      dyn: `const raw = "[1,2,3]";\nconst x = JSON.parse(raw);\nfor (const e of x) { e; }`,
    }),
    () => ({
      id: "new_prim_mono",
      concrete: `const x = ${str};\nnew x();`,
      dyn: `const raw = ${JSON.stringify(raw)};\nconst x = JSON.parse(raw);\nnew x();`,
    }),
    () => ({
      id: "valid_obj_mono",
      concrete: `const x = { ${prop}: ${num} };\nconst v = x.${prop} + 1;`,
      dyn: `const raw = ${JSON.stringify(raw)};\nconst x = JSON.parse(raw);\nconst v = x.${prop} + 1;`,
    }),
    () => ({
      id: "helper_cond_mono",
      concrete: [
        `function read(obj) {`,
        `  return obj.${prop};`,
        `}`,
        `const x = null;`,
        `const v = read(x);`,
      ].join("\n"),
      dyn: [
        `function read(obj) {`,
        `  return obj.${prop};`,
        `}`,
        `const raw = ${JSON.stringify(raw)};`,
        `const x = JSON.parse(raw);`,
        `const v = read(x);`,
      ].join("\n"),
    }),
    () => ({
      id: "branch_mono",
      concrete: [
        `const x = ${rng.pick(["null", String(num), str, `{ ${prop}: ${num} }`])};`,
        `if (x !== null) {`,
        `  x.${prop};`,
        `} else {`,
        `  x.${prop};`,
        `}`,
      ].join("\n"),
      dyn: [
        `const raw = ${JSON.stringify(raw)};`,
        `const x = JSON.parse(raw);`,
        `if (x !== null) {`,
        `  x.${prop};`,
        `} else {`,
        `  x.${prop};`,
        `}`,
      ].join("\n"),
    }),
  ];

  return rng.pick(templates)();
}

function makeM3IsoProgram(rng) {
  const num = rng.pick(NUM_LITS);
  const str = rng.pick(STR_LITS);
  const prop = rng.pick(PROPS);

  const templates = [
    () => ({
      id: "id_poly",
      before: [
        `function id(x) { return x; }`,
        `const r1 = id(${num});`,
        `//    ^?`,
      ].join("\n"),
      extra: `const r2 = id(${rng.pick([str, "null", "true", `{ ${prop}: ${num} }`])});`,
    }),
    () => ({
      id: "wrap_poly",
      before: [
        `function wrap(x) { return { ${prop}: x }; }`,
        `const r1 = wrap(${num});`,
        `//    ^?`,
      ].join("\n"),
      extra: `const r2 = wrap(${rng.pick([str, "null", "undefined", "[1, 2]"])});`,
    }),
    () => ({
      id: "add_poly",
      before: [
        `function add(a, b) { return a + b; }`,
        `const r1 = add(${num}, ${num + 1});`,
        `//    ^?`,
      ].join("\n"),
      extra: `const r2 = add(${str}, "z");`,
    }),
    () => ({
      id: "apply_poly_crash_second",
      before: [
        `function apply(fn, x) { return fn(x); }`,
        `const r1 = apply((v) => v, ${num});`,
        `//    ^?`,
      ].join("\n"),
      extra: `const r2 = apply(null, ${str});`,
    }),
    () => ({
      id: "cond_throw_poly",
      before: [
        `function check(n) {`,
        `  if (n < 0) throw new RangeError("neg");`,
        `  return n;`,
        `}`,
        `const r1 = check(${num});`,
        `//    ^?`,
      ].join("\n"),
      extra: `const r2 = check(-${num});`,
    }),
    () => ({
      id: "pick_prop_poly",
      before: [
        `function pick(o) { return o.${prop}; }`,
        `const r1 = pick({ ${prop}: ${num} });`,
        `//    ^?`,
      ].join("\n"),
      extra: `const r2 = pick(${rng.pick(["null", `{ ${prop}: ${str} }`, `{}`])});`,
    }),
  ];

  return rng.pick(templates)();
}

function runM3(client, rng, tracker, iterSeed, verbose) {
  tracker.stats.m3.checks++;

  // Part A: Dynamic Monotonicity
  const mono = makeM3MonoProgram(rng);
  tracker.stats.m3.monoChecks++;
  const cResp = analyzeSingle(client, mono.concrete, "/m3_concrete.js", { strictThrows: false });
  const dResp = analyzeSingle(client, mono.dyn, "/m3_dynamic.js", { strictThrows: false });
  if (cResp.ok && dResp.ok) {
    const cErrs = nonJsdocTier1Errors(cResp);
    const dErrs = nonJsdocTier1Errors(dResp);
    if (verbose) {
      console.log(`[M3-mono ${fmtSeed(iterSeed)}] ${mono.id}: concrete=${cErrs}, dynamic=${dErrs}`);
    }
    if (dErrs > cErrs) {
      tracker.record(
        "m3",
        `m3:mono:${mono.id}`,
        `M3 Dynamic Monotonicity violated in '${mono.id}': dynamic non-JSDoc Tier-1 errors (${dErrs}) > concrete (${cErrs})`,
        `seed=${fmtSeed(iterSeed)}\n--- concrete (${cErrs} errs) ---\n${mono.concrete}\n    ${formatDiags(cResp)}\n--- dynamic (${dErrs} errs) ---\n${mono.dyn}\n    ${formatDiags(dResp)}`
      );
    }
  } else {
    tracker.record("m3", `m3:mono:${mono.id}:not_ok`, `M3 mono '${mono.id}' returned ok=false`, `seed=${fmtSeed(iterSeed)}`);
  }

  // Part B: Call-Site Specialization Isolation
  const iso = makeM3IsoProgram(rng);
  tracker.stats.m3.isoChecks++;
  const beforeResp = analyzeSingle(client, iso.before, "/m3_iso_a.js", { strictThrows: false });
  const afterCode = `${iso.before}\n${iso.extra}\n`;
  const afterResp = analyzeSingle(client, afterCode, "/m3_iso_b.js", { strictThrows: false });
  if (beforeResp.ok && afterResp.ok) {
    const tA = beforeResp.twoslash && beforeResp.twoslash[0] ? beforeResp.twoslash[0].actual : "<missing>";
    const tB = afterResp.twoslash && afterResp.twoslash[0] ? afterResp.twoslash[0].actual : "<missing>";
    if (verbose) {
      console.log(`[M3-iso ${fmtSeed(iterSeed)}] ${iso.id}: before='${tA}', after='${tB}'`);
    }
    if (tA !== tB) {
      tracker.record(
        "m3",
        `m3:iso:${iso.id}`,
        `M3 Call-Site Isolation violated in '${iso.id}': r1 changed from '${tA}' to '${tB}'`,
        `seed=${fmtSeed(iterSeed)}\n--- before ('${tA}') ---\n${iso.before}\n--- after ('${tB}') ---\n${afterCode}`
      );
    }
  } else {
    tracker.record("m3", `m3:iso:${iso.id}:not_ok`, `M3 iso '${iso.id}' returned ok=false`, `seed=${fmtSeed(iterSeed)}`);
  }
}

// ---------------------------------------------------------------------------
// Main Driver
// ---------------------------------------------------------------------------

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(WASM_PATH)) {
    throw new Error(`Missing WebAssembly binary at ${WASM_PATH}`);
  }
  const wasmBytes = fs.readFileSync(WASM_PATH);
  const client = await BsWasmClient.load(wasmBytes);
  const corpusSeeds = loadCorpusErrorSeeds(client);
  const tracker = makeTracker();

  const isRepro = opts.reproSeed !== null;
  const iterations = isRepro ? 1 : opts.iterations;
  const baseSeed = isRepro ? opts.reproSeed : opts.seed;

  const t0 = performance.now();
  for (let i = 0; i < iterations; i++) {
    const iterSeed = isRepro ? baseSeed : ((baseSeed + Math.imul(i, 0x9e3779b1)) >>> 0);
    const rng = makeRng(iterSeed);

    if (opts.law === "all" || opts.law === "m1") {
      runM1(client, rng, tracker, iterSeed, corpusSeeds, isRepro);
    }
    if (opts.law === "all" || opts.law === "m2") {
      runM2(client, rng, tracker, iterSeed, isRepro);
    }
    if (opts.law === "all" || opts.law === "m3") {
      runM3(client, rng, tracker, iterSeed, isRepro);
    }
  }
  const elapsedMs = performance.now() - t0;

  console.log(`fuzz_metamorphic (${client.version}) — seed=${fmtSeed(baseSeed)}, iterations=${iterations}, law=${opts.law}, elapsed=${(elapsedMs / 1000).toFixed(2)}s`);
  console.log(`  corpus error seeds loaded: ${corpusSeeds.length}`);
  if (opts.law === "all" || opts.law === "m1") {
    const s = tracker.stats.m1;
    console.log(`  M1 (JSDoc Non-Masking):     ${s.checks} programs (${s.variantsChecked} variants), ${s.skipped} skipped, ${s.violations} violation(s)`);
  }
  if (opts.law === "all" || opts.law === "m2") {
    const s = tracker.stats.m2;
    console.log(`  M2 (Module/HTML Split):     ${s.checks} programs (${s.layoutsChecked} layouts), ${s.violations} violation(s)`);
  }
  if (opts.law === "all" || opts.law === "m3") {
    const s = tracker.stats.m3;
    console.log(`  M3 (Dyn Mono & Isolation):  ${s.monoChecks} mono + ${s.isoChecks} iso checks, ${s.violations} violation(s)`);
  }

  if (tracker.failures.length > 0) {
    console.log(`\nUnique Counterexamples (${tracker.failures.length}):`);
    for (const f of tracker.failures) {
      console.log(`\n[${f.law.toUpperCase()}] ${f.summary}`);
      console.log(`  ${f.detail}`);
    }
    process.exit(1);
  }
  console.log("\nALL METAMORPHIC LAWS PASSED (0 violations).");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
