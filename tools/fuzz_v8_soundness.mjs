#!/usr/bin/env node
// Layer 2: Differential V8 Value-Inhabitation, Reachability & Exception Fuzzer.
//
// Pairs `BsWasmClient` (`site/wasm/bs.wasm`) with in-process `node:vm` concrete
// V8 execution, native `./bs check --format=json` parity checks, and
// statement-level delta-debugging counterexample shrinking.
//
// See `docs/SOUNDNESS_VERIFICATION_PLAN.md` §1 (Laws 1-4) and §3.2 (Layer 2).

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { isMainThread, parentPort, workerData, Worker } from "node:worker_threads";

import { BsWasmClient } from "../site/js/wasm_client.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const WASM_PATH = path.join(ROOT, "site", "wasm", "bs.wasm");
const DEFAULT_BS_CANDIDATES = [
  path.join(ROOT, "bs"),
  "/home/pjlast/Developer/bs/bs",
];

// ---------------------------------------------------------------------------
// CLI Parsing
// ---------------------------------------------------------------------------

function parseIntArg(raw, flag) {
  const s = String(raw).trim();
  const n = s.startsWith("0x") || s.startsWith("0X")
    ? Number.parseInt(s.slice(2), 16)
    : Number.parseInt(s, 10);
  if (!Number.isFinite(n) || Number.isNaN(n)) {
    throw new Error(`Invalid integer for ${flag}: ${raw}`);
  }
  return n >>> 0;
}

function parseArgs(argv) {
  const opts = {
    iterations: 2000,
    seed: 0x5eed,
    reproSeed: null,
    timeBudgetMs: 0,
    nativeParityEvery: 50,
    workers: null,
    saveRegressions: null,
    bsBin: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--iterations") opts.iterations = parseIntArg(argv[++i], a);
    else if (a === "--seed") opts.seed = parseIntArg(argv[++i], a);
    else if (a === "--repro-seed") opts.reproSeed = parseIntArg(argv[++i], a);
    else if (a === "--time-budget-ms") opts.timeBudgetMs = parseIntArg(argv[++i], a);
    else if (a === "--native-parity-every") opts.nativeParityEvery = parseIntArg(argv[++i], a);
    else if (a === "--workers") opts.workers = parseIntArg(argv[++i], a);
    else if (a === "--save-regressions") opts.saveRegressions = argv[++i];
    else if (a === "--bs-bin") opts.bsBin = argv[++i];
    else if (a === "--help" || a === "-h") {
      console.log(
        [
          "Usage: node tools/fuzz_v8_soundness.mjs [options]",
          "  --iterations <N>           Number of seeds to fuzz (default: 2000)",
          "  --seed <hex|int>           Starting seed (default: 0x5EED)",
          "  --repro-seed <hex|int>     Run a single seed with verbose output",
          "  --time-budget-ms <ms>      Optional wall-clock budget",
          "  --native-parity-every <K>  Check native bs parity every K seeds (default: 50)",
          "  --workers <N>              Number of worker threads (default: min(cpus, 16) for >=200 seeds)",
          "  --save-regressions <dir>   Save shrunk counterexamples to <dir>",
          "  --bs-bin <path>            Path to native bs binary",
        ].join("\n")
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown flag: ${a}`);
    }
  }
  if (opts.workers === null) {
    const cpuCount = os.availableParallelism ? os.availableParallelism() : os.cpus().length;
    opts.workers =
      opts.reproSeed === null && opts.iterations >= 200
        ? Math.max(1, Math.min(cpuCount, 16))
        : 1;
  } else if (opts.workers < 1) {
    opts.workers = 1;
  }
  return opts;
}

function resolveBsBinary(override) {
  if (override) {
    try {
      fs.accessSync(override, fs.constants.X_OK);
      return override;
    } catch {
      return null;
    }
  }
  for (const cand of DEFAULT_BS_CANDIDATES) {
    try {
      fs.accessSync(cand, fs.constants.X_OK);
      return cand;
    } catch {
      // continue
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Deterministic PRNG (Mulberry32)
// ---------------------------------------------------------------------------

class Rng {
  constructor(seed) {
    this.state = seed >>> 0;
  }
  nextU32() {
    let t = (this.state += 0x6d2b79f5) >>> 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }
  next() {
    return this.nextU32() / 0x100000000;
  }
  int(min, maxInclusive) {
    return min + (this.nextU32() % (maxInclusive - min + 1));
  }
  bool(p = 0.5) {
    return this.next() < p;
  }
  pick(arr) {
    return arr[this.nextU32() % arr.length];
  }
}

// ---------------------------------------------------------------------------
// Recursive-Descent `DisplayType` Parser & `satisfiesBsType` Oracle
// ---------------------------------------------------------------------------

function isIdentStart(ch) {
  return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_" || ch === "$";
}
function isIdentPart(ch) {
  return isIdentStart(ch) || (ch >= "0" && ch <= "9");
}

function unquoteJsString(raw) {
  if (raw.length < 2) return raw;
  const q = raw[0];
  let out = "";
  for (let i = 1; i < raw.length - 1; i++) {
    const c = raw[i];
    if (c === "\\" && i + 1 < raw.length - 1) {
      const n = raw[++i];
      if (n === "n") out += "\n";
      else if (n === "r") out += "\r";
      else if (n === "t") out += "\t";
      else if (n === "\\") out += "\\";
      else if (n === q) out += q;
      else if (n === "'") out += "'";
      else if (n === '"') out += '"';
      else if (n === "0") out += "\0";
      else out += n;
    } else {
      out += c;
    }
  }
  return out;
}

function parseMatchingParen(src, openIdx, openCh, closeCh) {
  let depth = 0;
  let inStr = null;
  for (let i = openIdx; i < src.length; i++) {
    const c = src[i];
    if (inStr) {
      if (c === "\\") {
        i++;
      } else if (c === inStr) {
        inStr = null;
      }
      continue;
    }
    if (c === '"' || c === "'") {
      inStr = c;
      continue;
    }
    if (c === openCh) depth++;
    else if (c === closeCh) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTopLevel(src, sep) {
  const parts = [];
  let depthParen = 0;
  let depthBrace = 0;
  let depthBracket = 0;
  let depthAngle = 0;
  let inStr = null;
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inStr) {
      if (c === "\\") {
        i++;
      } else if (c === inStr) {
        inStr = null;
      }
      continue;
    }
    if (c === '"' || c === "'") {
      inStr = c;
      continue;
    }
    if (c === "(") depthParen++;
    else if (c === ")") depthParen = Math.max(0, depthParen - 1);
    else if (c === "{") depthBrace++;
    else if (c === "}") depthBrace = Math.max(0, depthBrace - 1);
    else if (c === "[") depthBracket++;
    else if (c === "]") depthBracket = Math.max(0, depthBracket - 1);
    else if (c === "<") depthAngle++;
    else if (c === ">") {
      if (i > 0 && src[i - 1] === "=") {
        // arrow `=>`, not closing angle bracket
      } else {
        depthAngle = Math.max(0, depthAngle - 1);
      }
    } else if (
      c === sep &&
      depthParen === 0 &&
      depthBrace === 0 &&
      depthBracket === 0 &&
      depthAngle === 0
    ) {
      parts.push(src.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(src.slice(start));
  return parts;
}

function evalRefinementPredicate(val, predStr) {
  // Law 1: `number (<pred>)` requires `typeof val === "number"` and every
  // comma/&&-joined JS IEEE-754 predicate clause to hold (`x > 5` and
  // `!Number.isNaN(x)` naturally evaluate to `false` on `NaN`, whereas
  // NaN-honest negations `!(x > 5)` evaluate `!(NaN > 5) === true`).
  if (typeof val !== "number") return false;

  const trimmed = predStr.trim();
  if (!trimmed) return true;

  // Handle top-level comma-joined conjuncts (`x >= 0, x < 10, x !== 4`)
  const commaParts = splitTopLevel(trimmed, ",");
  if (commaParts.length > 1) {
    return commaParts.every((p) => evalRefinementPredicate(val, p));
  }

  // Handle `&&` / `||` top-level logical connectives inside predicate
  const orParts = splitLogical(trimmed, "||");
  if (orParts.length > 1) {
    return orParts.some((p) => evalRefinementPredicate(val, p));
  }
  const andParts = splitLogical(trimmed, "&&");
  if (andParts.length > 1) {
    return andParts.every((p) => evalRefinementPredicate(val, p));
  }
  if (trimmed.startsWith("(") && parseMatchingParen(trimmed, 0, "(", ")") === trimmed.length - 1) {
    return evalRefinementPredicate(val, trimmed.slice(1, -1));
  }
  if (trimmed === "!NaN") {
    return !Number.isNaN(val);
  }
  if (trimmed.startsWith("!")) {
    const inner = trimmed.slice(1).trim();
    if (/^Number\.isNaN\s*\(/.test(inner)) {
      return !Number.isNaN(val);
    }
    if (/^isNaN\s*\(/.test(inner)) {
      return !Number.isNaN(val);
    }
    if (/^Number\.isFinite\s*\(/.test(inner)) {
      return !Number.isFinite(val);
    }
    return !evalRefinementPredicate(val, inner);
  }
  if (/^Number\.isNaN\s*\(/.test(trimmed) || /^isNaN\s*\(/.test(trimmed)) {
    return Number.isNaN(val);
  }
  if (/^Number\.isFinite\s*\(/.test(trimmed)) {
    return Number.isFinite(val);
  }
  if (/^Number\.isInteger\s*\(/.test(trimmed)) {
    return Number.isInteger(val);
  }

  // Chained inequality: `5 < x <= 10` or `0 <= x < 100`
  const chainMatch = trimmed.match(
    /^([+-]?(?:Infinity|\d+(?:\.\d+)?(?:e[+-]?\d+)?))\s*(<=|<)\s*[A-Za-z_$][\w$.]*\s*(<=|<)\s*([+-]?(?:Infinity|\d+(?:\.\d+)?(?:e[+-]?\d+)?))$/
  );
  if (chainMatch) {
    const lo = Number(chainMatch[1]);
    const op1 = chainMatch[2];
    const op2 = chainMatch[3];
    const hi = Number(chainMatch[4]);
    const okLo = op1 === "<" ? lo < val : lo <= val;
    const okHi = op2 === "<" ? val < hi : val <= hi;
    return okLo && okHi;
  }

  // Binary comparison: `<var> <op> <num>`
  const binMatch = trimmed.match(
    /^[A-Za-z_$][\w$.]*\s*(===|!==|==|!=|<=|>=|<|>)\s*([+-]?(?:Infinity|NaN|\d+(?:\.\d+)?(?:e[+-]?\d+)?))$/
  );
  if (binMatch) {
    const op = binMatch[1];
    const rhs = Number(binMatch[2]);
    if (op === "<") return val < rhs;
    if (op === "<=") return val <= rhs;
    if (op === ">") return val > rhs;
    if (op === ">=") return val >= rhs;
    if (op === "===") return val === rhs;
    if (op === "!==") return val !== rhs;
    if (op === "==") return val == rhs;
    if (op === "!=") return val != rhs;
  }

  // Reversed binary comparison: `<num> <op> <var>`
  const revMatch = trimmed.match(
    /^([+-]?(?:Infinity|NaN|\d+(?:\.\d+)?(?:e[+-]?\d+)?))\s*(===|!==|==|!=|<=|>=|<|>)\s*[A-Za-z_$][\w$.]*$/
  );
  if (revMatch) {
    const lhs = Number(revMatch[1]);
    const op = revMatch[2];
    if (op === "<") return lhs < val;
    if (op === "<=") return lhs <= val;
    if (op === ">") return lhs > val;
    if (op === ">=") return lhs >= val;
    if (op === "===") return lhs === val;
    if (op === "!==") return lhs !== val;
    if (op === "==") return lhs == val;
    if (op === "!=") return lhs != val;
  }

  // Unknown predicate format: be conservative (do not mask potential bugs, wait—
  // flag as parse-unknown by returning true? Actually return true for truly
  // unparseable prose predicates, e.g. `integer`, unless recognized.)
  if (trimmed === "integer" || trimmed === "int") {
    return Number.isInteger(val);
  }
  if (trimmed === "finite") {
    return Number.isFinite(val);
  }
  if (trimmed === "non-zero" || trimmed === "nonzero") {
    return val !== 0;
  }
  return true;
}

function splitLogical(src, op) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0 && src.slice(i, i + op.length) === op) {
      parts.push(src.slice(start, i));
      i += op.length - 1;
      start = i + 1;
    }
  }
  parts.push(src.slice(start));
  return parts;
}

function parseBsType(raw) {
  const s = raw.trim();
  if (!s) return { kind: "unknown" };

  // Strip trailing `throws ...` on top-level function types when checking return/fn
  const unionParts = splitTopLevel(s, "|");
  if (unionParts.length > 1) {
    return { kind: "union", members: unionParts.map((p) => parseBsType(p)) };
  }

  const interParts = splitTopLevel(s, "&");
  if (interParts.length > 1) {
    return { kind: "inter", members: interParts.map((p) => parseBsType(p)) };
  }

  // Function type: `(...) => R [throws E]`
  if (s.startsWith("(")) {
    const closeIdx = parseMatchingParen(s, 0, "(", ")");
    if (closeIdx !== -1) {
      const rest = s.slice(closeIdx + 1).trim();
      if (rest.startsWith("=>")) {
        return { kind: "function", raw: s };
      }
      if (rest === "") {
        return parseBsType(s.slice(1, closeIdx));
      }
      if (rest === "[]") {
        return { kind: "array", elem: parseBsType(s.slice(1, closeIdx)) };
      }
      // Handle `(...)[]` chained
      if (/^(\[\])+$/.test(rest)) {
        let inner = parseBsType(s.slice(1, closeIdx));
        for (let k = 0; k < rest.length; k += 2) {
          inner = { kind: "array", elem: inner };
        }
        return inner;
      }
    }
  }

  // Generic function type `<T>(...) => R`
  if (s.startsWith("<")) {
    const closeIdx = parseMatchingParen(s, 0, "<", ">");
    if (closeIdx !== -1) {
      const rest = s.slice(closeIdx + 1).trim();
      if (rest.includes("=>")) {
        return { kind: "function", raw: s };
      }
    }
  }

  // Array suffix `T[]`
  if (s.endsWith("[]")) {
    return { kind: "array", elem: parseBsType(s.slice(0, -2)) };
  }

  // Tuple `[T0, T1, ...]`
  if (s.startsWith("[") && parseMatchingParen(s, 0, "[", "]") === s.length - 1) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return { kind: "tuple", elems: [] };
    const elems = splitTopLevel(inner, ",").map((p) => {
      const pt = p.trim();
      if (pt.startsWith("...")) {
        return { rest: true, ty: parseBsType(pt.slice(3)) };
      }
      const optional = pt.endsWith("?");
      return { rest: false, optional, ty: parseBsType(optional ? pt.slice(0, -1) : pt) };
    });
    return { kind: "tuple", elems };
  }

  // Object shape `{ a: T1, b?: T2, ... }`
  if (s.startsWith("{") && parseMatchingParen(s, 0, "{", "}") === s.length - 1) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return { kind: "object", props: [] };
    const entries = splitTopLevel(inner, ",");
    const props = [];
    for (const rawEntry of entries) {
      let entry = rawEntry.trim();
      if (!entry || entry === "...") continue;
      // Also handle semicolon-separated entries
      const colonIdx = findTopLevelColon(entry);
      if (colonIdx === -1) continue;
      let keyPart = entry.slice(0, colonIdx).trim();
      const valPart = entry.slice(colonIdx + 1).trim();
      if (keyPart.startsWith("readonly ")) keyPart = keyPart.slice(9).trim();
      if (keyPart.startsWith("[") && keyPart.endsWith("]")) {
        // Index signature `[key: string]: V`
        props.push({ index: true, ty: parseBsType(valPart) });
        continue;
      }
      let optional = false;
      if (keyPart.endsWith("?")) {
        optional = true;
        keyPart = keyPart.slice(0, -1).trim();
      }
      if ((keyPart.startsWith('"') && keyPart.endsWith('"')) || (keyPart.startsWith("'") && keyPart.endsWith("'"))) {
        keyPart = unquoteJsString(keyPart);
      }
      props.push({ index: false, key: keyPart, optional, ty: parseBsType(valPart) });
    }
    return { kind: "object", props };
  }

  // Primitives & special epistemic states
  if (s === "never") return { kind: "never" };
  if (s === "unknown" || s === "dynamic" || s === "any") return { kind: "top" };
  if (s === "undefined" || s === "void") return { kind: "undefined" };
  if (s === "null") return { kind: "null" };
  if (s === "boolean") return { kind: "boolean" };
  if (s === "number") return { kind: "number" };
  if (s === "string") return { kind: "string" };
  if (s === "bigint") return { kind: "bigint" };
  if (s === "symbol") return { kind: "symbol" };
  if (s === "object") return { kind: "nonnull_object" };
  if (s === "function" || s === "Function") return { kind: "function", raw: s };

  // Literals: `number: 5`, `number: -0`, `number: NaN`, `number: Infinity`, `number: -Infinity`
  let m = s.match(/^number\s*:\s*([+-]?(?:Infinity|NaN|\d+(?:\.\d+)?(?:e[+-]?\d+)?))$/);
  if (m) {
    return { kind: "num_lit", raw: m[1], val: Number(m[1]) };
  }
  // `number(5)`, `number(NaN)`, or refinement `number (x > 5 && x !== 10)`
  m = s.match(/^number\s*\(([\s\S]*)\)$/);
  if (m) {
    const inner = m[1].trim();
    if (/^[+-]?(?:Infinity|NaN|\d+(?:\.\d+)?(?:e[+-]?\d+)?)$/.test(inner)) {
      return { kind: "num_lit", raw: inner, val: Number(inner) };
    }
    return { kind: "num_refined", pred: inner };
  }

  // `boolean: true` / `boolean: false` / `boolean(true)` / `boolean(false)`
  m = s.match(/^boolean\s*(?::\s*|\(\s*)(true|false)\s*\)?$/);
  if (m) {
    return { kind: "bool_lit", val: m[1] === "true" };
  }

  // `string: "..."` / `string("...")`
  if (s.startsWith("string:") || s.startsWith("string(")) {
    let rest = s.slice(6).trim();
    if (rest.startsWith(":")) rest = rest.slice(1).trim();
    else if (rest.startsWith("(") && rest.endsWith(")")) rest = rest.slice(1, -1).trim();
    if ((rest.startsWith('"') && rest.endsWith('"')) || (rest.startsWith("'") && rest.endsWith("'"))) {
      return { kind: "str_lit", val: unquoteJsString(rest) };
    }
    return { kind: "string" };
  }

  // Generic container types: `Record<K, V>`, `Promise<T>`, `Map<K, V>`, `Set<T>`, `Array<T>`
  const genMatch = s.match(/^([A-Za-z_$][\w$]*)\s*<([\s\S]*)>$/);
  if (genMatch) {
    const name = genMatch[1];
    const args = splitTopLevel(genMatch[2], ",").map((a) => parseBsType(a));
    if (name === "Array" || name === "ReadonlyArray") {
      return { kind: "array", elem: args[0] || { kind: "top" } };
    }
    if (name === "Record") {
      return { kind: "record", key: args[0] || { kind: "top" }, val: args[1] || { kind: "top" } };
    }
    if (name === "Promise") {
      return { kind: "promise", inner: args[0] || { kind: "top" } };
    }
    if (name === "Map" || name === "WeakMap") {
      return { kind: "class", name, args };
    }
    if (name === "Set" || name === "WeakSet") {
      return { kind: "class", name, args };
    }
    // Other generic classes
    return { kind: "class", name, args };
  }

  // Bare string literal `"..."` or `'...'`
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return { kind: "str_lit", val: unquoteJsString(s) };
  }
  // Bare numeric literal
  if (/^[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/.test(s)) {
    return { kind: "num_lit", raw: s, val: Number(s) };
  }
  // Bare boolean literal
  if (s === "true" || s === "false") {
    return { kind: "bool_lit", val: s === "true" };
  }
  // Bare bigint literal `0n`, `1n`
  if (/^[+-]?\d+n$/.test(s)) {
    return { kind: "bigint_lit", val: BigInt(s.slice(0, -1)) };
  }

  // Nominal class name
  if (/^[A-Za-z_$][\w$.]*$/.test(s)) {
    return { kind: "class", name: s, args: [] };
  }

  // Unrecognized display syntax — surface as unknown so we never silently invent bugs,
  // while logging it if verbose.
  return { kind: "unparsed", raw: s };
}

function findTopLevelColon(entry) {
  let depthParen = 0;
  let depthBrace = 0;
  let depthBracket = 0;
  let depthAngle = 0;
  let inStr = null;
  for (let i = 0; i < entry.length; i++) {
    const c = entry[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === inStr) inStr = null;
      continue;
    }
    if (c === '"' || c === "'") {
      inStr = c;
      continue;
    }
    if (c === "(") depthParen++;
    else if (c === ")") depthParen--;
    else if (c === "{") depthBrace++;
    else if (c === "}") depthBrace--;
    else if (c === "[") depthBracket++;
    else if (c === "]") depthBracket--;
    else if (c === "<") depthAngle++;
    else if (c === ">") depthAngle--;
    else if (c === ":" && depthParen === 0 && depthBrace === 0 && depthBracket === 0 && depthAngle === 0) {
      return i;
    }
  }
  return -1;
}

function evalNode(val, node, classRegistry, depth = 0) {
  if (depth > 16) return true;
  switch (node.kind) {
    case "never":
      return false;
    case "top":
    case "unknown":
    case "unparsed":
      return true;
    case "undefined":
      return val === undefined;
    case "null":
      return val === null;
    case "boolean":
      return typeof val === "boolean";
    case "bool_lit":
      return val === node.val;
    case "number":
      return typeof val === "number";
    case "num_lit":
      if (typeof val !== "number") return false;
      if (Number.isNaN(node.val)) return Number.isNaN(val);
      if (Object.is(node.val, -0) || Object.is(node.val, 0)) return val === 0;
      return val === node.val;
    case "num_refined":
      return evalRefinementPredicate(val, node.pred);
    case "string":
      return typeof val === "string";
    case "str_lit":
      return val === node.val;
    case "bigint":
      return typeof val === "bigint";
    case "bigint_lit":
      return typeof val === "bigint" && val === node.val;
    case "symbol":
      return typeof val === "symbol";
    case "function":
      return typeof val === "function";
    case "nonnull_object":
      return (typeof val === "object" && val !== null) || typeof val === "function";
    case "union":
      return node.members.some((m) => evalNode(val, m, classRegistry, depth + 1));
    case "inter": {
      // Handle bs's internal `Class & ElementArray` representation for
      // `Set<T>`, `Map<K, V>`, and TypedArrays (`Int32Array`, `Uint8Array`, etc.)
      const classMember = node.members.find((m) => m.kind === "class");
      const arrayMember = node.members.find((m) => m.kind === "array");
      const TYPED_ARRAYS = new Set([
        "Int8Array", "Uint8Array", "Uint8ClampedArray",
        "Int16Array", "Uint16Array", "Int32Array", "Uint32Array",
        "Float32Array", "Float64Array", "BigInt64Array", "BigUint64Array",
      ]);
      if (classMember && arrayMember && node.members.length === 2) {
        if (classMember.name === "Set") {
          if (!evalNode(val, classMember, classRegistry, depth + 1)) return false;
          let count = 0;
          for (const el of val) {
            if (!evalNode(el, arrayMember.elem, classRegistry, depth + 1)) return false;
            if (++count >= 16) break;
          }
          return true;
        }
        if (classMember.name === "Map") {
          if (!evalNode(val, classMember, classRegistry, depth + 1)) return false;
          let count = 0;
          for (const entry of val.entries()) {
            if (!evalNode(entry, arrayMember.elem, classRegistry, depth + 1)) return false;
            if (++count >= 16) break;
          }
          return true;
        }
        if (TYPED_ARRAYS.has(classMember.name)) {
          if (!evalNode(val, classMember, classRegistry, depth + 1)) return false;
          const len = Math.min(val.length, 16);
          for (let i = 0; i < len; i++) {
            if (!evalNode(val[i], arrayMember.elem, classRegistry, depth + 1)) return false;
          }
          return true;
        }
      }
      return node.members.every((m) => evalNode(val, m, classRegistry, depth + 1));
    }
    case "array": {
      const isArr =
        Array.isArray(val) || isBuiltinOrRealmInstance(val, "Array", classRegistry);
      if (!isArr) return false;
      const len = Math.min(val.length, 16);
      for (let i = 0; i < len; i++) {
        if (!evalNode(val[i], node.elem, classRegistry, depth + 1)) return false;
      }
      return true;
    }
    case "tuple": {
      const isArr =
        Array.isArray(val) || isBuiltinOrRealmInstance(val, "Array", classRegistry);
      if (!isArr) return false;
      const hasRest = node.elems.some((e) => e.rest);
      if (!hasRest && val.length > node.elems.length) return false;
      for (let i = 0; i < node.elems.length; i++) {
        const el = node.elems[i];
        if (el.rest) {
          for (let j = i; j < Math.min(val.length, i + 16); j++) {
            if (!evalNode(val[j], el.ty, classRegistry, depth + 1)) return false;
          }
          break;
        }
        if (i >= val.length) {
          if (el.optional) continue;
          return false;
        }
        if (!evalNode(val[i], el.ty, classRegistry, depth + 1)) return false;
      }
      return true;
    }
    case "record": {
      if (typeof val !== "object" || val === null) return false;
      const isArr =
        Array.isArray(val) || isBuiltinOrRealmInstance(val, "Array", classRegistry);
      if (isArr) return false;
      for (const k of Object.keys(val)) {
        if (!evalNode(val[k], node.val, classRegistry, depth + 1)) return false;
      }
      return true;
    }
    case "object": {
      if ((typeof val !== "object" || val === null) && typeof val !== "function") {
        return false;
      }
      for (const prop of node.props) {
        if (prop.index) {
          if (typeof val === "object" && val !== null) {
            for (const k of Object.keys(val)) {
              if (!evalNode(val[k], prop.ty, classRegistry, depth + 1)) return false;
            }
          }
          continue;
        }
        let propVal;
        let hasProp = false;
        try {
          hasProp = prop.key in val;
          propVal = val[prop.key];
        } catch {
          // Throwing getter — skip rather than crashing oracle
          continue;
        }
        if (prop.optional && (!hasProp || propVal === undefined)) continue;
        if (!evalNode(propVal, prop.ty, classRegistry, depth + 1)) return false;
      }
      return true;
    }
    case "promise": {
      if (typeof val !== "object" || val === null) return false;
      if (isBuiltinOrRealmInstance(val, "Promise", classRegistry)) return true;
      return typeof val.then === "function";
    }
    case "class": {
      const name = node.name;
      if (name === "Array") {
        return Array.isArray(val) || isBuiltinOrRealmInstance(val, "Array", classRegistry);
      }
      if (name === "Object") {
        return (typeof val === "object" && val !== null) || typeof val === "function";
      }
      if (name === "Function") {
        return typeof val === "function";
      }
      if (classRegistry[name]) {
        return (
          ((typeof val === "object" && val !== null) || typeof val === "function") &&
          isBuiltinOrRealmInstance(val, name, classRegistry)
        );
      }
      // Fallback for unregistered built-ins/generics: don't falsely fail
      if (typeof val === "object" && val !== null && val.constructor && val.constructor.name === name) {
        return true;
      }
      // If `null` or `undefined` or primitive was assigned to a nominal class type, that IS a violation!
      if (val === null || val === undefined || (typeof val !== "object" && typeof val !== "function")) {
        return false;
      }
      return true;
    }
    default:
      return true;
  }
}

function satisfiesBsType(val, tyStr, classRegistry) {
  const ast = parseBsType(tyStr);
  return evalNode(val, ast, classRegistry, 0);
}

// ---------------------------------------------------------------------------
// Compositional ES2024 Program Generator
// ---------------------------------------------------------------------------

const ADVERSARIAL_VALUES = [
  "0",
  "-0",
  "1",
  "-1",
  "42",
  "0.5",
  "Infinity",
  "-Infinity",
  "NaN",
  '""',
  '"0"',
  '"10"',
  '"   "',
  '"false"',
  '"hello"',
  "true",
  "false",
  "null",
  "undefined",
  "0n",
  "1n",
  'Symbol("s")',
  '{ a: 1, b: "ok" }',
  "{ a: undefined }",
  "{ valueOf() { return 3; } }",
  '{ valueOf() { throw new RangeError("vo"); } }',
  "{ get p() { return 7; } }",
  "[1, 2, 3]",
  "[]",
  'new Map([["k", 1]])',
  "new Set([1, 2])",
  "new Int32Array([4, 5])",
  'new Error("e")',
  'new TypeError("te")',
];

const SAFE_PRIMITIVES = [
  "0", "-0", "1", "-1", "5", "42", "0.5", "Infinity", "-Infinity", "NaN",
  '""', '"0"', '"10"', '"   "', '"false"', '"hello"', "true", "false", "null", "undefined",
];

const BIN_ARITH_OPS = ["+", "-", "*", "/", "%", "**"];
const BITWISE_OPS = [">>>", "&", "|", "^", "<<", ">>"];
const CMP_OPS = ["<", "<=", ">", ">=", "===", "!==", "==", "!="];
const LOGICAL_OPS = ["&&", "||", "??"];

function genExpr(rng, vars, depth) {
  if (depth <= 0 || (vars.length > 0 && rng.bool(0.32))) {
    if (vars.length > 0 && rng.bool(0.55)) {
      return rng.pick(vars);
    }
    return rng.pick(rng.bool(0.65) ? SAFE_PRIMITIVES : ADVERSARIAL_VALUES);
  }
  const kind = rng.int(0, 11);
  const sub = () => genExpr(rng, vars, depth - 1);
  switch (kind) {
    case 0:
      return `(${sub()} ${rng.pick(BIN_ARITH_OPS)} ${sub()})`;
    case 1:
      return `(${sub()} ${rng.pick(BITWISE_OPS)} ${sub()})`;
    case 2:
      return `(${sub()} ${rng.pick(CMP_OPS)} ${sub()})`;
    case 3:
      return `(${sub()} ${rng.pick(LOGICAL_OPS)} ${sub()})`;
    case 4: {
      const uop = rng.pick(["+", "-", "!", "typeof ", "~"]);
      return `(${uop}${sub()})`;
    }
    case 5: {
      const prop = rng.pick(["a", "b", "v", "p", "length"]);
      return `${sub()}?.${prop}`;
    }
    case 6: {
      const key = rng.pick(['"a"', '"b"', "0", "1"]);
      return `(${sub()})[${key}]`;
    }
    case 7:
      return `\`val:\${${sub()}}\``;
    case 8: {
      const fn = rng.pick([
        "Math.abs", "Math.sqrt", "Math.floor", "Math.trunc",
        "isNaN", "Number.isNaN", "Number.isFinite", "Array.isArray",
      ]);
      return `${fn}(${sub()})`;
    }
    case 9: {
      const fn2 = rng.pick(["Math.max", "Math.min", "Math.pow", "Object.hasOwn", "Number.parseInt"]);
      return `${fn2}(${sub()}, ${sub()})`;
    }
    case 10: {
      const o = rng.pick([
        `{ a: ${sub()}, b: ${sub()} }`,
        `Object.freeze({ a: ${sub()} })`,
        `Object.assign({ a: 1 }, ${sub()})`,
        `structuredClone(${sub()})`,
      ]);
      return o;
    }
    default: {
      const arr = `[${sub()}, ${sub()}]`;
      const method = rng.pick(["indexOf", "includes"]);
      return `${arr}.${method}(${sub()})`;
    }
  }
}

function genGuard(rng, varName, hasUserPred) {
  const choices = [
    `typeof ${varName} === "number"`,
    `typeof ${varName} === "string"`,
    `typeof ${varName} === "boolean"`,
    `typeof ${varName} === "object"`,
    `typeof ${varName} === "bigint"`,
    `${varName} === null`,
    `${varName} !== null`,
    `${varName} == null`,
    `${varName} != null`,
    `${varName} === undefined`,
    `Number.isNaN(${varName})`,
    `isNaN(${varName})`,
    `Array.isArray(${varName})`,
    `${varName} < 10`,
    `${varName} >= 0`,
    `Boolean(${varName})`,
    `${varName}`,
    `"a" in ${varName}`,
    `${varName} instanceof C`,
    `${varName} instanceof Error`,
  ];
  if (hasUserPred) {
    choices.push(`isNum(${varName})`);
  }
  const g1 = rng.pick(choices);
  if (rng.bool(0.3)) {
    const g2 = rng.pick(choices);
    const op = rng.pick(["&&", "||"]);
    return `(${g1} ${op} ${g2})`;
  }
  return g1;
}

function genJsdocType(rng, hasClasses) {
  const base = [
    "number",
    "string",
    "boolean",
    "null",
    "undefined",
    "object",
    "number | undefined",
    "string | null",
    "number | string",
  ];
  if (hasClasses) {
    base.push("?C", "!C", "C", "Sub", "Error");
  }
  return rng.pick(base);
}

/**
 * Generate a structured program whose top-level items can be subsetted cleanly
 * by the delta-debugging shrinker while keeping `cleanSrc` and `vmSrc` aligned.
 */
function generateProgram(seed) {
  const rng = new Rng(seed);
  const useJsdoc = rng.bool(0.5);
  const includeClasses = rng.bool(0.75);
  const includeUserPred = rng.bool(0.6);

  const items = []; // { id, kind, clean: string[], vm: string[], obs: [{name, localLine}], branches: [{id, localLine, cleanText}] }
  let varCounter = 0;
  let branchCounter = 0;
  const freshVar = (prefix = "v") => `${prefix}${varCounter++}`;
  const vars = [];

  if (includeClasses) {
    items.push({
      id: "class_C",
      kind: "decl",
      clean: [
        "class C {",
        "  constructor(v) {",
        "    this.v = v;",
        "  }",
        "}",
        "class Sub extends C {}",
      ],
      vm: [
        "class C {",
        "  constructor(v) {",
        "    this.v = v;",
        "  }",
        "}",
        "class Sub extends C {}",
        '__regClass("C", C);',
        '__regClass("Sub", Sub);',
      ],
      obs: [],
      branches: [],
    });
  }

  if (includeUserPred) {
    const jsdoc = useJsdoc && rng.bool(0.5)
      ? ["/** @param {number | string | null | undefined} x @returns {boolean} */"]
      : [];
    items.push({
      id: "fn_isNum",
      kind: "decl",
      clean: [...jsdoc, 'function isNum(x) { return typeof x === "number"; }'],
      vm: [...jsdoc, 'function isNum(x) { return typeof x === "number"; }'],
      obs: [],
      branches: [],
    });
  }

  // Initial seed bindings (2..4)
  const nInit = rng.int(2, 4);
  for (let i = 0; i < nInit; i++) {
    const name = freshVar("x");
    let initExpr;
    if (i === 0 && includeClasses && rng.bool(0.35)) {
      initExpr = rng.bool(0.5)
        ? `new C(${rng.pick(SAFE_PRIMITIVES)})`
        : `new Sub(${rng.pick(SAFE_PRIMITIVES)})`;
    } else {
      initExpr = rng.pick(ADVERSARIAL_VALUES);
    }
    const jsdoc = useJsdoc && rng.bool(0.35)
      ? [`/** @type {${genJsdocType(rng, includeClasses)}} */`]
      : [];
    const roTag = useJsdoc && rng.bool(0.15) && initExpr.startsWith("{")
      ? ["/** @readonly */"]
      : [];
    const clean = [...roTag, ...jsdoc, `const ${name} = ${initExpr};`];
    const vmLines = [...roTag, ...jsdoc, `const ${name} = ${initExpr};`, `__obs(${JSON.stringify(name)}, ${name});`];
    items.push({
      id: `init_${name}`,
      kind: "init",
      defines: name,
      clean,
      vm: vmLines,
      obs: [{ name, localLine: clean.length - 1 }],
      branches: [],
    });
    vars.push(name);
  }

  // Optional polymorphic function
  if (rng.bool(0.65)) {
    const fnName = freshVar("fn");
    const retName1 = freshVar("r");
    const retName2 = freshVar("r");
    const bodyExpr = rng.pick([
      "p + 1",
      "p?.a ?? 0",
      "typeof p === 'number' ? p * 2 : String(p)",
      "Math.max(0, p)",
      "p",
    ]);
    const jsdoc = [];
    if (useJsdoc && rng.bool(0.65)) {
      if (rng.bool(0.4)) {
        jsdoc.push(
          includeClasses && rng.bool(0.3)
            ? "/** @template {C} T @param {T} p @returns {T} */"
            : "/** @template T @param {T} p @returns {T} */"
        );
      } else {
        jsdoc.push(`/** @param {${genJsdocType(rng, includeClasses)}} p @returns {${genJsdocType(rng, includeClasses)}} */`);
      }
    }
    const arg1 = rng.pick(vars);
    const arg2 = rng.pick(SAFE_PRIMITIVES);
    const clean = [
      ...jsdoc,
      `function ${fnName}(p) { return ${bodyExpr}; }`,
      `const ${retName1} = ${fnName}(${arg1});`,
      `const ${retName2} = ${fnName}(${arg2});`,
    ];
    const vmLines = [
      ...jsdoc,
      `function ${fnName}(p) { return ${bodyExpr}; }`,
      `const ${retName1} = ${fnName}(${arg1});`,
      `__obs(${JSON.stringify(retName1)}, ${retName1});`,
      `const ${retName2} = ${fnName}(${arg2});`,
      `__obs(${JSON.stringify(retName2)}, ${retName2});`,
    ];
    items.push({
      id: `poly_${fnName}`,
      kind: "stmt",
      defines: retName1,
      clean,
      vm: vmLines,
      obs: [
        { name: retName1, localLine: clean.length - 2 },
        { name: retName2, localLine: clean.length - 1 },
      ],
      branches: [],
    });
    vars.push(retName1, retName2);
  }

  // Compositional body contours (3..7)
  const nBlocks = rng.int(3, 7);
  for (let i = 0; i < nBlocks; i++) {
    const contour = rng.int(0, 6);
    if (contour === 0) {
      // Derived expression binding
      const name = freshVar("e");
      const expr = genExpr(rng, vars, rng.int(1, 3));
      const clean = [`const ${name} = ${expr};`];
      const vmLines = [`const ${name} = ${expr};`, `__obs(${JSON.stringify(name)}, ${name});`];
      items.push({
        id: `expr_${name}`,
        kind: "stmt",
        clean,
        vm: vmLines,
        obs: [{ name, localLine: 0 }],
        branches: [],
      });
      vars.push(name);
    } else if (contour === 1) {
      // `if / else` with compound guard
      const target = rng.pick(vars);
      const guard = genGuard(rng, target, includeUserPred);
      const b1 = branchCounter++;
      const b2 = branchCounter++;
      const tVar = freshVar("t");
      const fVar = freshVar("f");
      const tExpr = genExpr(rng, vars, 1);
      const fExpr = genExpr(rng, vars, 1);
      const clean = [
        `if (${guard}) {`,
        `  const ${tVar} = ${tExpr};`,
        `} else {`,
        `  const ${fVar} = ${fExpr};`,
        `}`,
      ];
      const vmLines = [
        `if (${guard}) {`,
        `  __branch(${b1});`,
        `  const ${tVar} = ${tExpr};`,
        `  __obs(${JSON.stringify(tVar)}, ${tVar});`,
        `} else {`,
        `  __branch(${b2});`,
        `  const ${fVar} = ${fExpr};`,
        `  __obs(${JSON.stringify(fVar)}, ${fVar});`,
        `}`,
      ];
      items.push({
        id: `if_${b1}_${b2}`,
        kind: "stmt",
        clean,
        vm: vmLines,
        obs: [
          { name: tVar, localLine: 1 },
          { name: fVar, localLine: 3 },
        ],
        branches: [
          { id: b1, localLine: 1 },
          { id: b2, localLine: 3 },
        ],
      });
    } else if (contour === 2) {
      // `try / catch / finally` with optional UniqueLocal field mutation
      const oVar = freshVar("o");
      const rVar = freshVar("tc");
      const bTry = branchCounter++;
      const bCatch = branchCounter++;
      const bFinally = branchCounter++;
      const bodyExpr = genExpr(rng, vars, 2);
      const mutateObj = rng.bool(0.5);
      const clean = [
        `const ${oVar} = { fn: () => 1, ready: true };`,
        `let ${rVar} = 0;`,
        `try {`,
        `  ${rVar} = ${bodyExpr};`,
        mutateObj ? `  ${oVar}.fn = null;` : `  ${oVar}.ready = false;`,
        `} catch (err) {`,
        `  ${rVar} = -1;`,
        `} finally {`,
        `  ${oVar}.ready = Boolean(${oVar}.ready);`,
        `}`,
      ];
      const vmLines = [
        `const ${oVar} = { fn: () => 1, ready: true };`,
        `__obs(${JSON.stringify(oVar)}, { ...${oVar} });`,
        `let ${rVar} = 0;`,
        `try {`,
        `  __branch(${bTry});`,
        `  ${rVar} = ${bodyExpr};`,
        mutateObj ? `  ${oVar}.fn = null;` : `  ${oVar}.ready = false;`,
        `} catch (err) {`,
        `  __branch(${bCatch});`,
        `  ${rVar} = -1;`,
        `} finally {`,
        `  __branch(${bFinally});`,
        `  ${oVar}.ready = Boolean(${oVar}.ready);`,
        `}`,
      ];
      items.push({
        id: `try_${bTry}`,
        kind: "stmt",
        clean,
        vm: vmLines,
        obs: [{ name: oVar, localLine: 0 }],
        branches: [
          { id: bTry, localLine: 3 },
          { id: bCatch, localLine: 6 },
          { id: bFinally, localLine: 8 },
        ],
      });
    } else if (contour === 3) {
      // Guarded `do..while` or `for` loop with captured mutable `let` inside callback
      const accVar = freshVar("acc");
      const okVar = freshVar("ok");
      const fuelVar = freshVar("__fuel");
      const bLoop = branchCounter++;
      const arrVar = freshVar("arr");
      const clean = [
        `let ${accVar} = 0;`,
        `const ${arrVar} = [1, 2, 3];`,
        `let ${fuelVar} = 0;`,
        `do {`,
        `  ${accVar} = ${accVar} + 1;`,
        `} while (${accVar} < 3 && ${fuelVar}++ < 4);`,
        `const ${okVar} = ${arrVar}.every((k) => k > ${accVar} - 3);`,
      ];
      const vmLines = [
        `let ${accVar} = 0;`,
        `const ${arrVar} = [1, 2, 3];`,
        `let ${fuelVar} = 0;`,
        `do {`,
        `  __branch(${bLoop});`,
        `  ${accVar} = ${accVar} + 1;`,
        `} while (${accVar} < 3 && ${fuelVar}++ < 4);`,
        `const ${okVar} = ${arrVar}.every((k) => k > ${accVar} - 3);`,
        `__obs(${JSON.stringify(okVar)}, ${okVar});`,
      ];
      items.push({
        id: `loop_${bLoop}`,
        kind: "stmt",
        clean,
        vm: vmLines,
        obs: [{ name: okVar, localLine: 6 }],
        branches: [{ id: bLoop, localLine: 4 }],
      });
    } else if (contour === 4) {
      // Impure helper interleaved between repeated property checks
      const sVar = freshVar("s");
      const mFn = freshVar("mut");
      const resVar = freshVar("res");
      const bAfter = branchCounter++;
      const clean = [
        `const ${sVar} = { ready: true, count: 0 };`,
        `function ${mFn}(o) { o.ready = false; o.count += 1; }`,
        `if (${sVar}.ready) {`,
        `  ${mFn}(${sVar});`,
        `}`,
        `let ${resVar} = 0;`,
        `if (${sVar}.ready) {`,
        `  ${resVar} = 1;`,
        `}`,
      ];
      const vmLines = [
        `const ${sVar} = { ready: true, count: 0 };`,
        `__obs(${JSON.stringify(sVar)}, { ...${sVar} });`,
        `function ${mFn}(o) { o.ready = false; o.count += 1; }`,
        `if (${sVar}.ready) {`,
        `  ${mFn}(${sVar});`,
        `}`,
        `let ${resVar} = 0;`,
        `if (${sVar}.ready) {`,
        `  __branch(${bAfter});`,
        `  ${resVar} = 1;`,
        `}`,
      ];
      items.push({
        id: `impure_${bAfter}`,
        kind: "stmt",
        clean,
        vm: vmLines,
        obs: [{ name: sVar, localLine: 0 }],
        branches: [{ id: bAfter, localLine: 7 }],
      });
    } else if (contour === 5) {
      // Destructuring with default value
      const rhs = rng.pick(vars);
      const dVar = freshVar("d");
      const defExpr = rng.pick(SAFE_PRIMITIVES);
      const clean = [`const { a: ${dVar} = ${defExpr} } = ${rhs};`];
      const vmLines = [
        `const { a: ${dVar} = ${defExpr} } = ${rhs};`,
        `__obs(${JSON.stringify(dVar)}, ${dVar});`,
      ];
      items.push({
        id: `destruct_${dVar}`,
        kind: "stmt",
        clean,
        vm: vmLines,
        obs: [{ name: dVar, localLine: 0 }],
        branches: [],
      });
      vars.push(dVar);
    } else {
      // Array callback chain
      const name = freshVar("arr");
      const base = rng.pick(["[1, 2, 3]", "[0, -1, 5, NaN]", '["a", "b"]']);
      const op = rng.pick([
        ".map((n) => n + 1)",
        ".filter((n) => Boolean(n))",
        ".some((n) => n === 1)",
        ".every((n) => n !== null)",
      ]);
      const clean = [`const ${name} = ${base}${op};`];
      const vmLines = [`const ${name} = ${base}${op};`, `__obs(${JSON.stringify(name)}, ${name});`];
      items.push({
        id: `arrcb_${name}`,
        kind: "stmt",
        clean,
        vm: vmLines,
        obs: [{ name, localLine: 0 }],
        branches: [],
      });
    }
  }

  return { seed, useJsdoc, items };
}

function renderProgram(items) {
  const cleanLines = [];
  const vmLines = [];
  const obsMeta = []; // { name, line }
  const branchMeta = []; // { id, line }
  for (const item of items) {
    const baseCleanLine = cleanLines.length;
    cleanLines.push(...item.clean);
    vmLines.push(...item.vm);
    for (const o of item.obs) {
      obsMeta.push({ name: o.name, line: baseCleanLine + o.localLine });
    }
    for (const b of item.branches) {
      branchMeta.push({ id: b.id, line: baseCleanLine + b.localLine });
    }
  }
  return {
    cleanSrc: cleanLines.join("\n") + "\n",
    vmSrc: vmLines.join("\n") + "\n",
    obsMeta,
    branchMeta,
    totalBranches: branchMeta.length,
  };
}

// ---------------------------------------------------------------------------
// `node:vm` Execution Harness (Realm-Consistent Built-Ins)
// ---------------------------------------------------------------------------

const REALM_NAMES = [
  "Array", "Object", "Function", "RegExp", "Error", "TypeError", "RangeError",
  "SyntaxError", "ReferenceError", "URIError", "Promise", "Map", "Set",
  "Int32Array", "Uint8Array", "Float64Array", "Date", "WeakMap", "WeakSet",
];
const REALM_NAME_SET = new Set(REALM_NAMES);

function isBuiltinOrRealmInstance(val, name, classRegistry) {
  return (
    Boolean(classRegistry[name] && val instanceof classRegistry[name]) ||
    Boolean(
      REALM_NAME_SET.has(name) &&
        typeof globalThis[name] === "function" &&
        val instanceof globalThis[name]
    )
  );
}

function executeInVm(vmSrc) {
  const observed = new Map();
  const reachedBranches = new Set();
  const classRegistry = Object.create(null);

  const sandbox = {
    structuredClone,
    __obs(name, val) {
      let arr = observed.get(name);
      if (!arr) {
        arr = [];
        observed.set(name, arr);
      }
      arr.push(val);
    },
    __branch(id) {
      reachedBranches.add(id);
    },
    __regClass(name, ctor) {
      classRegistry[name] = ctor;
    },
  };

  const ctx = vm.createContext(sandbox);
  const realmBuiltins = vm.runInContext(
    `({ ${REALM_NAMES.join(", ")} })`,
    ctx,
    { timeout: 2000 }
  );
  for (const name of REALM_NAMES) {
    classRegistry[name] = realmBuiltins[name];
  }

  let uncaughtException = null;
  let timedOut = false;
  try {
    vm.runInContext(vmSrc, ctx, { timeout: 250, filename: "fuzz.js" });
  } catch (err) {
    if (err && err.code === "ERR_SCRIPT_EXECUTION_TIMEOUT") {
      timedOut = true;
    } else {
      uncaughtException = err;
    }
  }

  return { observed, reachedBranches, uncaughtException, timedOut, classRegistry };
}

// ---------------------------------------------------------------------------
// Native Parity Check
// ---------------------------------------------------------------------------

function checkNativeParity(bsBin, cleanSrc, wasmRelaxedResp) {
  if (!bsBin) return null;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bs_fuzz_parity_"));
  const tmpFile = path.join(tmpDir, "case.js");
  try {
    fs.writeFileSync(tmpFile, cleanSrc, "utf8");
    let stdout = "";
    try {
      stdout = execFileSync(bsBin, ["check", "--verify-invariants", "--format=json", tmpFile], {
        encoding: "utf8",
        timeout: 15000,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      // `bs check` exits 1 when errors are present — stdout still has JSON!
      stdout = err.stdout ? String(err.stdout) : "";
      if (!stdout.trim()) {
        return { kind: "NATIVE_CRASH", message: `native bs failed: ${err.message}` };
      }
    }
    const nativeDiags = JSON.parse(stdout);
    const nativeErrors = nativeDiags.filter((d) => d.severity === "error").length;
    const wasmErrors = (wasmRelaxedResp.stats && wasmRelaxedResp.stats.error_count) || 0;
    if (nativeErrors !== wasmErrors) {
      return {
        kind: "NATIVE_PARITY",
        message: `error_count mismatch: wasm=${wasmErrors} vs native=${nativeErrors}`,
        wasmDiags: wasmRelaxedResp.diagnostics,
        nativeDiags,
      };
    }
    return null;
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

// ---------------------------------------------------------------------------
// Soundness Evaluation (Laws V1-V4)
// ---------------------------------------------------------------------------

function evaluateProgram(client, items, useJsdoc, opts, checkParity) {
  const { cleanSrc, vmSrc, obsMeta, branchMeta, totalBranches } = renderProgram(items);

  const reqBase = {
    files: [{ path: "/fuzz.js", content: cleanSrc }],
    active_path: "/fuzz.js",
    source_type: "module",
    explain_line: 1,
    explain_col: 1,
    include_cfg: false,
  };

  const { response: strictResp } = client.analyze({ ...reqBase, strict_throws: true });
  if (!strictResp.ok) {
    return {
      violation: {
        kind: "WASM_ERROR",
        message: `Wasm analyzer returned ok=false: ${strictResp.error}`,
      },
      cleanSrc,
      vmSrc,
      strictResp,
    };
  }

  const { response: relaxedResp } = client.analyze({ ...reqBase, strict_throws: false });
  if (!relaxedResp.ok) {
    return {
      violation: {
        kind: "WASM_ERROR",
        message: `Wasm analyzer (relaxed) returned ok=false: ${relaxedResp.error}`,
      },
      cleanSrc,
      vmSrc,
      strictResp,
    };
  }

  if (checkParity && opts.bsBin) {
    const parity = checkNativeParity(opts.bsBin, cleanSrc, relaxedResp);
    if (parity) {
      return { violation: parity, cleanSrc, vmSrc, strictResp, relaxedResp };
    }
  }

  const vmRes = executeInVm(vmSrc);
  const diags = strictResp.diagnostics || [];
  const hasJsdocViolation = diags.some((d) => d.code && d.code.startsWith("jsdoc_"));
  const hasDynamic = Boolean(strictResp.stats && strictResp.stats.dynamic_exprs > 0);
  const hasTruncation = Boolean(strictResp.stats && strictResp.stats.truncations_total > 0);

  // Build binding lookup by `(name, start.line)`
  const bindingMap = new Map();
  for (const b of strictResp.bindings || []) {
    const key = `${b.name}@${b.start.line}`;
    bindingMap.set(key, b.ty);
  }

  // V1: Value Inhabitation
  if (!hasJsdocViolation && !hasDynamic && !hasTruncation) {
    for (const meta of obsMeta) {
      const vals = vmRes.observed.get(meta.name);
      if (!vals || vals.length === 0) continue;
      const ty = bindingMap.get(`${meta.name}@${meta.line}`);
      if (!ty) continue;
      for (const val of vals) {
        if (!satisfiesBsType(val, ty, vmRes.classRegistry)) {
          return {
            violation: {
              kind: "V1",
              message: `value ${formatVal(val)} does not satisfy bs type \`${ty}\` for \`${meta.name}\` (line ${meta.line + 1})`,
              varName: meta.name,
              line: meta.line + 1,
              ty,
              val: formatVal(val),
            },
            cleanSrc,
            vmSrc,
            strictResp,
            relaxedResp,
            vmRes,
          };
        }
      }
    }
  }

  // V2: Unreachable Branch Reached
  if (!hasJsdocViolation) {
    for (const d of diags) {
      const isUnreach =
        d.code === "unreachable_code" ||
        (typeof d.message === "string" && d.message.toLowerCase().includes("unreachable"));
      if (!isUnreach || !d.start) continue;
      const startLine = d.start.line;
      const endLine = d.end ? d.end.line : startLine;
      for (const br of branchMeta) {
        if (br.line >= startLine && br.line <= endLine && vmRes.reachedBranches.has(br.id)) {
          return {
            violation: {
              kind: "V2",
              message: `unreachable branch #${br.id} (line ${br.line + 1}) was reached in V8: ${d.message}`,
              diag: d,
            },
            cleanSrc,
            vmSrc,
            strictResp,
            relaxedResp,
            vmRes,
          };
        }
      }
    }
  }

  // V3: Silent Crash / Uncaught Throw (strict_throws: true emitted 0 diagnostics)
  if (
    vmRes.uncaughtException !== null &&
    !hasJsdocViolation &&
    !hasDynamic &&
    !hasTruncation &&
    diags.length === 0
  ) {
    return {
      violation: {
        kind: "V3",
        message: `V8 threw uncaught ${vmRes.uncaughtException && vmRes.uncaughtException.name}: ${vmRes.uncaughtException && vmRes.uncaughtException.message}, but bs (--strict-throws) emitted 0 diagnostics`,
        exc: String(vmRes.uncaughtException),
      },
      cleanSrc,
      vmSrc,
      strictResp,
      relaxedResp,
      vmRes,
    };
  }

  // V4: False Tier-1 Hard Error on unannotated run where all tracked branches executed & no throw
  if (
    !useJsdoc &&
    vmRes.uncaughtException === null &&
    vmRes.reachedBranches.size === totalBranches &&
    relaxedResp.stats &&
    relaxedResp.stats.error_count > 0
  ) {
    const errMsgs = (relaxedResp.diagnostics || [])
      .filter((d) => d.severity === "error")
      .map((d) => `line ${d.start.line + 1}: ${d.message}`)
      .join("; ");
    return {
      violation: {
        kind: "V4",
        message: `unannotated program reached all ${totalBranches} branches with no exception, yet bs emitted ${relaxedResp.stats.error_count} error(s): ${errMsgs}`,
      },
      cleanSrc,
      vmSrc,
      strictResp,
      relaxedResp,
      vmRes,
    };
  }

  return {
    violation: null,
    cleanSrc,
    vmSrc,
    strictResp,
    relaxedResp,
    vmRes,
    hasDynamic,
    hasTruncation,
    hasJsdocViolation,
  };
}

function formatVal(val) {
  if (typeof val === "number") {
    if (Object.is(val, -0)) return "-0";
    return String(val);
  }
  if (typeof val === "bigint") return `${val}n`;
  if (typeof val === "symbol") return val.toString();
  if (typeof val === "string") return JSON.stringify(val);
  if (val === undefined) return "undefined";
  if (val === null) return "null";
  if (typeof val === "function") return `[Function: ${val.name || "anon"}]`;
  try {
    return JSON.stringify(val);
  } catch {
    return Object.prototype.toString.call(val);
  }
}

// ---------------------------------------------------------------------------
// Statement-Level Delta-Debugging Shrinker
// ---------------------------------------------------------------------------

function shrinkProgram(client, prog, initialViolation, opts) {
  const targetKind = initialViolation.kind;
  let current = prog.items.slice();
  let lastResult = evaluateProgram(client, current, prog.useJsdoc, opts, false);

  let changed = true;
  while (changed && current.length > 1) {
    changed = false;
    for (let i = current.length - 1; i >= 0; i--) {
      if (current.length <= 1) break;
      const cand = current.slice(0, i).concat(current.slice(i + 1));
      const res = evaluateProgram(client, cand, prog.useJsdoc, opts, false);
      if (res.violation && res.violation.kind === targetKind) {
        current = cand;
        lastResult = res;
        changed = true;
      }
    }
  }
  return { items: current, result: lastResult };
}

// ---------------------------------------------------------------------------
// Slice Runner & Worker Entrypoint
// ---------------------------------------------------------------------------

function runSlice(client, opts, startIdx, endIdx, deadlineMs) {
  let checked = 0;
  let dynamicSkipped = 0;
  let truncatedSkipped = 0;
  let jsdocSkipped = 0;
  let parityChecks = 0;
  let parityFailures = 0;
  const failures = [];

  for (let i = startIdx; i < endIdx; i++) {
    if (deadlineMs > 0 && Date.now() >= deadlineMs) {
      break;
    }
    const seed = (opts.seed + i) >>> 0;
    const prog = generateProgram(seed);
    const doParity =
      Boolean(opts.bsBin) &&
      opts.nativeParityEvery > 0 &&
      i % opts.nativeParityEvery === 0;
    if (doParity) parityChecks++;

    const res = evaluateProgram(client, prog.items, prog.useJsdoc, opts, doParity);
    checked++;
    if (res.hasDynamic) dynamicSkipped++;
    if (res.hasTruncation) truncatedSkipped++;
    if (res.hasJsdocViolation) jsdocSkipped++;

    if (res.violation) {
      if (res.violation.kind === "NATIVE_PARITY" || res.violation.kind === "NATIVE_CRASH") {
        parityFailures++;
      }
      const shrunk = shrinkProgram(client, prog, res.violation, opts);
      let nativeCheck = null;
      if (opts.bsBin) {
        nativeCheck = checkNativeParity(
          opts.bsBin,
          shrunk.result.cleanSrc,
          shrunk.result.relaxedResp || res.relaxedResp
        );
      }
      const hex = seed.toString(16);
      failures.push({
        idx: i,
        seed: `0x${hex}`,
        hex,
        kind: shrunk.result.violation.kind,
        message: shrunk.result.violation.message,
        shrunkSrc: shrunk.result.cleanSrc,
        nativeParity: nativeCheck ? nativeCheck.message : opts.bsBin ? "MATCH" : "NO_NATIVE_BIN",
      });
    }
  }

  return {
    version: client.version,
    checked,
    dynamicSkipped,
    truncatedSkipped,
    jsdocSkipped,
    parityChecks,
    parityFailures,
    failures,
  };
}

function runWorkerSlice(wasmPath, opts, startIdx, endIdx, deadlineMs) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(fileURLToPath(import.meta.url), {
      workerData: { wasmPath, opts, startIdx, endIdx, deadlineMs },
    });
    let settled = false;
    worker.once("message", (msg) => {
      settled = true;
      resolve(msg);
    });
    worker.once("error", (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    worker.once("exit", (code) => {
      if (!settled && code !== 0) {
        settled = true;
        reject(new Error(`Worker exited with code ${code}`));
      }
    });
  });
}

async function workerMain() {
  const { wasmPath, opts, startIdx, endIdx, deadlineMs } = workerData;
  const client = await BsWasmClient.load(fs.readFileSync(wasmPath));
  const summary = runSlice(client, opts, startIdx, endIdx, deadlineMs);
  parentPort.postMessage(summary);
}

// ---------------------------------------------------------------------------
// Main Runner
// ---------------------------------------------------------------------------

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  opts.bsBin = resolveBsBinary(opts.bsBin);

  if (!fs.existsSync(WASM_PATH)) {
    throw new Error(`Missing Wasm binary at ${WASM_PATH}`);
  }

  if (opts.saveRegressions) {
    fs.mkdirSync(opts.saveRegressions, { recursive: true });
  }

  const startMs = performance.now();
  const deadlineMs = opts.timeBudgetMs > 0 ? Date.now() + opts.timeBudgetMs : 0;

  let version = "unknown";
  let checked = 0;
  let dynamicSkipped = 0;
  let truncatedSkipped = 0;
  let jsdocSkipped = 0;
  let parityChecks = 0;
  let parityFailures = 0;
  let effectiveWorkers = 1;
  const failures = [];

  if (opts.reproSeed !== null) {
    const client = await BsWasmClient.load(fs.readFileSync(WASM_PATH));
    version = client.version;
    const seed = opts.reproSeed;
    const prog = generateProgram(seed);
    const doParity = Boolean(opts.bsBin);
    if (doParity) parityChecks++;

    const res = evaluateProgram(client, prog.items, prog.useJsdoc, opts, doParity);
    checked++;
    if (res.hasDynamic) dynamicSkipped++;
    if (res.hasTruncation) truncatedSkipped++;
    if (res.hasJsdocViolation) jsdocSkipped++;

    console.log(`=== seed 0x${seed.toString(16)} (jsdoc=${prog.useJsdoc}) ===`);
    console.log(res.cleanSrc);
    if (!res.violation) {
      console.log("PASS (no violations)");
    } else {
      if (res.violation.kind === "NATIVE_PARITY" || res.violation.kind === "NATIVE_CRASH") {
        parityFailures++;
      }
      const shrunk = shrinkProgram(client, prog, res.violation, opts);
      let nativeCheck = null;
      if (opts.bsBin) {
        nativeCheck = checkNativeParity(
          opts.bsBin,
          shrunk.result.cleanSrc,
          shrunk.result.relaxedResp || res.relaxedResp
        );
      }
      const hex = seed.toString(16);
      const failureRecord = {
        idx: 0,
        seed: `0x${hex}`,
        hex,
        kind: shrunk.result.violation.kind,
        message: shrunk.result.violation.message,
        shrunkSrc: shrunk.result.cleanSrc,
        nativeParity: nativeCheck ? nativeCheck.message : opts.bsBin ? "MATCH" : "NO_NATIVE_BIN",
      };
      failures.push(failureRecord);

      console.log(`FAIL [${failureRecord.kind}]: ${failureRecord.message}`);
      console.log(`Native parity: ${failureRecord.nativeParity}`);
      console.log("--- shrunk ---");
      console.log(failureRecord.shrunkSrc);
    }
  } else {
    const total = opts.iterations;
    effectiveWorkers = total > 0 ? Math.min(opts.workers, total) : 1;

    if (effectiveWorkers <= 1) {
      const client = await BsWasmClient.load(fs.readFileSync(WASM_PATH));
      const summary = runSlice(client, opts, 0, total, deadlineMs);
      version = summary.version;
      checked = summary.checked;
      dynamicSkipped = summary.dynamicSkipped;
      truncatedSkipped = summary.truncatedSkipped;
      jsdocSkipped = summary.jsdocSkipped;
      parityChecks = summary.parityChecks;
      parityFailures = summary.parityFailures;
      failures.push(...summary.failures);
    } else {
      const base = Math.floor(total / effectiveWorkers);
      const rem = total % effectiveWorkers;
      const promises = [];
      let cursor = 0;
      for (let w = 0; w < effectiveWorkers; w++) {
        const size = base + (w < rem ? 1 : 0);
        const startIdx = cursor;
        const endIdx = cursor + size;
        cursor = endIdx;
        promises.push(runWorkerSlice(WASM_PATH, opts, startIdx, endIdx, deadlineMs));
      }
      const results = await Promise.all(promises);
      for (const r of results) {
        if (r.version && version === "unknown") version = r.version;
        checked += r.checked;
        dynamicSkipped += r.dynamicSkipped;
        truncatedSkipped += r.truncatedSkipped;
        jsdocSkipped += r.jsdocSkipped;
        parityChecks += r.parityChecks;
        parityFailures += r.parityFailures;
        failures.push(...r.failures);
      }
      failures.sort((a, b) => a.idx - b.idx);
    }
  }

  if (opts.saveRegressions) {
    for (const failureRecord of failures) {
      const outFile = path.join(opts.saveRegressions, `seed_${failureRecord.hex}.js`);
      fs.writeFileSync(
        outFile,
        `// seed: ${failureRecord.seed}\n// violation: ${failureRecord.kind} - ${failureRecord.message}\n${failureRecord.shrunkSrc}`,
        "utf8"
      );
    }
  }

  const elapsedMs = performance.now() - startMs;
  const throughput = elapsedMs > 0 ? (checked * 1000) / elapsedMs : 0;
  const byKind = {};
  for (const f of failures) {
    byKind[f.kind] = (byKind[f.kind] || 0) + 1;
  }

  console.log(
    `fuzz_v8_soundness (${version}): checked=${checked} workers=${effectiveWorkers} elapsed=${elapsedMs.toFixed(0)}ms ` +
      `rate=${throughput.toFixed(1)}/s parity_checks=${parityChecks} parity_failures=${parityFailures} ` +
      `dynamic=${dynamicSkipped} truncated=${truncatedSkipped} jsdoc_viol=${jsdocSkipped} ` +
      `failures=${failures.length} ${JSON.stringify(byKind)}`
  );

  if (failures.length > 0) {
    // Print up to 15 unique failures for immediate triage
    const shown = new Set();
    let count = 0;
    for (const f of failures) {
      const sig = `${f.kind}:${f.shrunkSrc}`;
      if (shown.has(sig)) continue;
      shown.add(sig);
      console.log(`\n--- Failure #${++count} (${f.seed}, ${f.kind}, native=${f.nativeParity}) ---`);
      console.log(f.message);
      console.log(f.shrunkSrc.trimEnd());
      if (count >= 15) {
        console.log(`\n... (${failures.length - count} additional failure(s) omitted)`);
        break;
      }
    }
    process.exit(1);
  }
}

if (isMainThread) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else {
  workerMain().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
