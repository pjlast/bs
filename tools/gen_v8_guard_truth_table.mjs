#!/usr/bin/env node
// Generates `pkg/types/guard_v8_table_tests.blood` directly from live V8 execution.
//
// Zero-dependency deterministic ES module verifying every `(leaf_group, GuardNode)`
// pair against real ECMA-262 runtime semantics (`docs/SOUNDNESS_VERIFICATION_PLAN.md` §3 Layer 1B).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const OUT_PATH = path.join(REPO_ROOT, "pkg/types/guard_v8_table_tests.blood");

class C {}
class SubC extends C {}

const SYM_X = Symbol("x");
const FN_ONE = () => 1;
const PROMISE_ONE = Promise.resolve(1);
// Avoid unhandled rejection warnings (none here, resolved promise).

const ALL_NUMBERS = [0, -0, 1, -1, 42, 0.5, Infinity, -Infinity, NaN];
const ALL_STRINGS = ["", "0", "   ", "false", "0x10", "hello"];
const ALL_BOOLEANS = [true, false];
const ALL_BIGINTS = [0n, 1n];
const ALL_SYMBOLS = [SYM_X];
const OBJ_EMPTY = {};
const OBJ_A_1 = { a: 1 };
const OBJ_A_2 = { a: 2 };
const OBJ_A_UNDEF = { a: undefined };
const OBJ_A_NULL = { a: null };
const ARR_EMPTY = [];
const ARR_1 = [1];
const ARR_1_2 = [1, 2];
const INST_C = new C();
const INST_SUB_C = new SubC();
const INST_ERR = new Error("e");
const INST_TYPE_ERR = new TypeError("te");
const INST_MAP = new Map();
const INST_SET = new Set();

// Leaf groups mapping `bs` `TypeData` leaf abstractions -> concrete V8 representatives.
// Note: we keep `leafNames` aligned with the `leaves` Vec constructed in the generated Blood test.
const LEAF_GROUPS = [
  // Numeric literals & singletons
  { name: "lit_num_0", values: [0], bloodExpr: "s.arena.literal_num(0.0)" },
  { name: "lit_num_neg0", values: [-0], bloodExpr: "s.arena.literal_num_bits(0x8000_0000_0000_0000u64)" },
  { name: "lit_num_1", values: [1], bloodExpr: "s.arena.literal_num(1.0)" },
  { name: "lit_num_neg1", values: [-1], bloodExpr: "s.arena.literal_num(-1.0)" },
  { name: "lit_num_42", values: [42], bloodExpr: "s.arena.literal_num(42.0)" },
  { name: "lit_num_0_5", values: [0.5], bloodExpr: "s.arena.literal_num(0.5)" },
  { name: "TYPE_INFINITY", values: [Infinity], bloodExpr: "TYPE_INFINITY" },
  { name: "TYPE_NEG_INFINITY", values: [-Infinity], bloodExpr: "TYPE_NEG_INFINITY" },
  { name: "TYPE_NAN", values: [NaN], bloodExpr: "TYPE_NAN" },

  // String literals
  { name: "lit_str_empty", values: [""], bloodExpr: "s.arena.literal_str_in(atoms, common.ATOM_EMPTY)" },
  { name: "lit_str_0", values: ["0"], bloodExpr: 's.arena.literal_str_in(atoms, atoms.intern("0"[..]))' },
  { name: "lit_str_spaces", values: ["   "], bloodExpr: 's.arena.literal_str_in(atoms, atoms.intern("   "[..]))' },
  { name: "lit_str_false", values: ["false"], bloodExpr: 's.arena.literal_str_in(atoms, atoms.intern("false"[..]))' },
  { name: "lit_str_0x10", values: ["0x10"], bloodExpr: 's.arena.literal_str_in(atoms, atoms.intern("0x10"[..]))' },
  { name: "lit_str_hello", values: ["hello"], bloodExpr: 's.arena.literal_str_in(atoms, atoms.intern("hello"[..]))' },

  // Booleans & nullish
  { name: "TYPE_TRUE", values: [true], bloodExpr: "TYPE_TRUE" },
  { name: "TYPE_FALSE", values: [false], bloodExpr: "TYPE_FALSE" },
  { name: "TYPE_NULL", values: [null], bloodExpr: "TYPE_NULL" },
  { name: "TYPE_UNDEFINED", values: [undefined], bloodExpr: "TYPE_UNDEFINED" },

  // Widened primitives
  { name: "TYPE_NUMBER", values: ALL_NUMBERS, bloodExpr: "TYPE_NUMBER" },
  { name: "TYPE_STRING", values: ALL_STRINGS, bloodExpr: "TYPE_STRING" },
  { name: "TYPE_BOOLEAN", values: ALL_BOOLEANS, bloodExpr: "TYPE_BOOLEAN" },
  { name: "TYPE_BIGINT", values: ALL_BIGINTS, bloodExpr: "TYPE_BIGINT" },
  { name: "TYPE_SYMBOL", values: ALL_SYMBOLS, bloodExpr: "TYPE_SYMBOL" },

  // Objects, arrays, tuples, callables, nominal classes, collections, promises
  { name: "closed_empty", values: [OBJ_EMPTY], bloodExpr: "s.arena.alloc_object([], false, .None)" },
  { name: "open_empty", values: [OBJ_EMPTY, OBJ_A_1, OBJ_A_2, OBJ_A_UNDEF, OBJ_A_NULL], bloodExpr: "s.arena.alloc_object([], true, .None)" },
  { name: "closed_a_1", values: [OBJ_A_1], bloodExpr: "s.arena.alloc_object([ObjField { name: k_a, ty: n_one, optional: false, access: .ReadWrite }], false, .None)" },
  { name: "closed_a_num", values: [OBJ_A_1, OBJ_A_2], bloodExpr: "s.arena.alloc_object([ObjField { name: k_a, ty: TYPE_NUMBER, optional: false, access: .ReadWrite }], false, .None)" },
  { name: "closed_a_undef", values: [OBJ_A_UNDEF], bloodExpr: "s.arena.alloc_object([ObjField { name: k_a, ty: TYPE_UNDEFINED, optional: false, access: .ReadWrite }], false, .None)" },
  { name: "closed_a_opt_1", values: [OBJ_EMPTY, OBJ_A_1, OBJ_A_UNDEF], bloodExpr: "s.arena.alloc_object([ObjField { name: k_a, ty: n_one, optional: true, access: .ReadWrite }], false, .None)" },
  { name: "arr_num", values: [ARR_EMPTY, ARR_1, ARR_1_2], bloodExpr: "s.arena.alloc_array(TYPE_NUMBER)" },
  { name: "tup_1", values: [ARR_1], bloodExpr: "s.arena.alloc_tuple([n_one])" },
  { name: "func", values: [FN_ONE], bloodExpr: "s.arena.alloc_func(.None, [], .None, TYPE_NUMBER, TYPE_NEVER, EffectBits.none(), .None)" },
  { name: "cls_c", values: [INST_C, INST_SUB_C], bloodExpr: "s.arena.alloc_object([], false, .Some(cls_c))" },
  { name: "exact_cls_c", values: [INST_C], bloodExpr: "s.arena.alloc_exact_class_type(s.arena.alloc_object([], false, .Some(cls_c)))" },
  { name: "cls_sub_c", values: [INST_SUB_C], bloodExpr: "s.arena.alloc_object([], false, .Some(cls_sub_c))" },
  { name: "cls_error", values: [INST_ERR, INST_TYPE_ERR], bloodExpr: "s.arena.alloc_object([], false, .Some(cls_error))" },
  { name: "promise_num", values: [PROMISE_ONE], bloodExpr: "s.arena.alloc_promise(TYPE_NUMBER, TYPE_NEVER)" },
  // Extra runtime values covered individually in documentation/consistency:
  { name: "map_inst", values: [INST_MAP], bloodExpr: "s.arena.alloc_object([], false, .Some(cls_map))" },
  { name: "set_inst", values: [INST_SET], bloodExpr: "s.arena.alloc_object([], false, .Some(cls_set))" },
];

// IEEE-754 double -> Blood u64 hex literal string (deterministic, handles -0, NaN, +/-Infinity).
const f64Buf = new ArrayBuffer(8);
const f64View = new DataView(f64Buf);
function f64BitsHex(v) {
  if (Number.isNaN(v)) return "CANONICAL_NAN_BITS";
  f64View.setFloat64(0, v, false);
  const hi = f64View.getUint32(0, false).toString(16).padStart(8, "0");
  const lo = f64View.getUint32(4, false).toString(16).padStart(8, "0");
  return `0x${hi}_${lo}u64`;
}

function fmtNumTag(v) {
  if (Object.is(v, -0)) return "neg0";
  if (Object.is(v, 0)) return "0";
  if (Number.isNaN(v)) return "NaN";
  if (v === Infinity) return "Inf";
  if (v === -Infinity) return "negInf";
  return String(v).replace("-", "neg").replace(".", "_");
}

function mkGuard(family, name, bloodExpr, fn, canThrowCheck = true) {
  return { family, name, bloodExpr, fn, canThrowCheck };
}

const GUARDS = [];

// 1. Truthy
GUARDS.push(mkGuard("truthy", "Truthy", "g_truthy", (x) => Boolean(x)));

// 2. Nullish / IsNull / IsUndefined / IsArray
for (const pos of [true, false]) {
  GUARDS.push(mkGuard("nullish", `Nullish(${pos})`, `s.arena.alloc_guard(.Nullish { positive: ${pos} })`, (x) => pos ? (x == null) : (x != null)));
  GUARDS.push(mkGuard("nullish", `IsNull(${pos})`, `s.arena.alloc_guard(.IsNull { positive: ${pos} })`, (x) => pos ? (x === null) : (x !== null)));
  GUARDS.push(mkGuard("nullish", `IsUndefined(${pos})`, `s.arena.alloc_guard(.IsUndefined { positive: ${pos} })`, (x) => pos ? (x === undefined) : (x !== undefined)));
  GUARDS.push(mkGuard("is_array", `IsArray(${pos})`, `s.arena.alloc_guard(.IsArray { positive: ${pos} })`, (x) => pos ? Array.isArray(x) : !Array.isArray(x)));
}

// 3. IsNaN (non-coercing & coercing)
for (const pos of [true, false]) {
  GUARDS.push(mkGuard("is_nan", `Number_isNaN(${pos})`, `s.arena.alloc_guard(.IsNaN { coercing: false, positive: ${pos} })`, (x) => pos ? Number.isNaN(x) : !Number.isNaN(x)));
  GUARDS.push(mkGuard("is_nan", `global_isNaN(${pos})`, `s.arena.alloc_guard(.IsNaN { coercing: true, positive: ${pos} })`, (x) => pos ? isNaN(x) : !isNaN(x)));
}

// 4. Typeof (all 8 tags x positive/negative)
const TYPEOF_TAGS = [
  ["undefined", "common.ATOM_UNDEFINED"],
  ["boolean", "common.ATOM_BOOLEAN"],
  ["number", "common.ATOM_NUMBER"],
  ["bigint", "common.ATOM_BIGINT"],
  ["string", "common.ATOM_STRING"],
  ["symbol", "common.ATOM_SYMBOL"],
  ["function", "common.ATOM_FUNCTION"],
  ["object", "common.ATOM_OBJECT"],
];
for (const [tag, atomExpr] of TYPEOF_TAGS) {
  for (const pos of [true, false]) {
    GUARDS.push(mkGuard("typeof", `Typeof_${tag}(${pos})`, `s.arena.alloc_guard(.Typeof { tag: ${atomExpr}, positive: ${pos} })`, (x) => pos ? (typeof x === tag) : (typeof x !== tag)));
  }
}

// 5. StrictEqStr
const EQ_STRS = [
  ["empty", "", "common.ATOM_EMPTY"],
  ["0", "0", 'atoms.intern("0"[..])'],
  ["hello", "hello", 'atoms.intern("hello"[..])'],
];
for (const [label, strVal, atomExpr] of EQ_STRS) {
  for (const pos of [true, false]) {
    GUARDS.push(mkGuard("strict_eq_str", `StrictEqStr_${label}(${pos})`, `s.arena.alloc_guard(.StrictEqStr { value: ${atomExpr}, positive: ${pos} })`, (x) => pos ? (x === strVal) : (x !== strVal)));
  }
}

// 6. StrictEqBool
for (const val of [true, false]) {
  for (const pos of [true, false]) {
    GUARDS.push(mkGuard("strict_eq_bool", `StrictEqBool_${val}(${pos})`, `s.arena.alloc_guard(.StrictEqBool { value: ${val}, positive: ${pos} })`, (x) => pos ? (x === val) : (x !== val)));
  }
}

// 7. StrictEqNum
for (const val of [0, -0, 1, NaN, Infinity]) {
  const bits = f64BitsHex(val);
  const tag = fmtNumTag(val);
  for (const pos of [true, false]) {
    GUARDS.push(mkGuard("strict_eq_num", `StrictEqNum_${tag}(${pos})`, `s.arena.alloc_guard(.StrictEqNum { bits: ${bits}, positive: ${pos} })`, (x) => pos ? (x === val) : (x !== val)));
  }
}

// 8. NumCmp
const CMP_OPS = [
  ["Lt", (a, b) => a < b],
  ["Le", (a, b) => a <= b],
  ["Gt", (a, b) => a > b],
  ["Ge", (a, b) => a >= b],
];
for (const [opName, opFn] of CMP_OPS) {
  for (const val of [0, -0, 1, -1, NaN, Infinity, -Infinity]) {
    const bits = f64BitsHex(val);
    const tag = fmtNumTag(val);
    for (const pos of [true, false]) {
      GUARDS.push(mkGuard("num_cmp", `NumCmp_${opName}_${tag}(${pos})`, `s.arena.alloc_guard(.NumCmp { op: .${opName}, bits: ${bits}, positive: ${pos} })`, (x) => pos ? opFn(x, val) : !opFn(x, val)));
    }
  }
}

// 9. HasProp
for (const [propName, atomExpr] of [["a", "k_a"], ["length", "common.ATOM_LENGTH"]]) {
  for (const pos of [true, false]) {
    GUARDS.push(mkGuard("has_prop", `HasProp_${propName}(${pos})`, `s.arena.alloc_guard(.HasProp { prop: ${atomExpr}, positive: ${pos} })`, (x) => pos ? (propName in x) : !(propName in x)));
  }
}

// 10. InstanceOf
for (const [clsName, clsObj, bloodCls] of [["C", C, "cls_c"], ["SubC", SubC, "cls_sub_c"], ["Error", Error, "cls_error"]]) {
  for (const pos of [true, false]) {
    GUARDS.push(mkGuard("instanceof", `InstanceOf_${clsName}(${pos})`, `s.arena.alloc_guard(.InstanceOf { class_id: ${bloodCls}, positive: ${pos} })`, (x) => pos ? (x instanceof clsObj) : !(x instanceof clsObj)));
  }
}

// 11. Prop & OptionalProp
const PROP_INNERS = [
  ["eq_1", "g_eq_1_t", (v) => v === 1],
  ["is_undef", "g_undef_t", (v) => v === undefined],
];
for (const [innerName, innerExpr, innerFn] of PROP_INNERS) {
  GUARDS.push(mkGuard("prop", `Prop_a_${innerName}`, `s.arena.alloc_guard(.Prop { prop: k_a, inner: ${innerExpr} })`, (x) => innerFn(x.a)));
  GUARDS.push(mkGuard("optional_prop", `OptionalProp_a_${innerName}`, `s.arena.alloc_guard(.OptionalProp { prop: k_a, inner: ${innerExpr} })`, (x) => innerFn(x?.a)));
}

// 12. Compound And, Or, Not combinations
GUARDS.push(mkGuard("compound", "And_Truthy_NotNullish", "s.arena.alloc_guard(.And { lhs: g_truthy, rhs: g_not_nullish })", (x) => Boolean(x) && (x != null)));
GUARDS.push(mkGuard("compound", "Or_IsNull_IsUndefined", "s.arena.alloc_guard(.Or { lhs: g_null_t, rhs: g_undef_t })", (x) => (x === null) || (x === undefined)));
GUARDS.push(mkGuard("compound", "And_TypeofNum_Gt0", "s.arena.alloc_guard(.And { lhs: g_typeof_num, rhs: g_gt_0 })", (x) => (typeof x === "number") && (x > 0)));
GUARDS.push(mkGuard("compound", "Or_Eq1_EqStrHello", "s.arena.alloc_guard(.Or { lhs: g_eq_1_t, rhs: g_eq_hello })", (x) => (x === 1) || (x === "hello")));
GUARDS.push(mkGuard("compound", "Not_Truthy", "s.arena.alloc_guard(.Not(g_truthy))", (x) => !Boolean(x)));
GUARDS.push(mkGuard("compound", "Not_Nullish", "s.arena.alloc_guard(.Not(g_nullish_t))", (x) => !(x == null)));
GUARDS.push(mkGuard("compound", "Not_OptProp_IsUndef", "s.arena.alloc_guard(.Not(s.arena.alloc_guard(.OptionalProp { prop: k_a, inner: g_undef_t })))", (x) => !(x?.a === undefined)));

function evalOnGroup(values, fn) {
  let allTrue = true;
  let allFalse = true;
  let anyThrows = false;
  for (const v of values) {
    try {
      const r = Boolean(fn(v));
      if (r) {
        allFalse = false;
      } else {
        allTrue = false;
      }
    } catch {
      anyThrows = true;
      allTrue = false;
      allFalse = false;
    }
  }
  return { allTrue, allFalse, anyThrows };
}

// Compute full matrix.
const families = new Map();
let totalPairs = 0;
let throwPairs = 0;
let alwaysTruePairs = 0;
let alwaysFalsePairs = 0;
let eitherPairs = 0;

for (const g of GUARDS) {
  if (!families.has(g.family)) {
    families.set(g.family, []);
  }
  const rows = [];
  for (let li = 0; li < LEAF_GROUPS.length; li++) {
    const lg = LEAF_GROUPS[li];
    const res = evalOnGroup(lg.values, g.fn);
    totalPairs++;
    if (res.anyThrows) throwPairs++;
    else if (res.allTrue) alwaysTruePairs++;
    else if (res.allFalse) alwaysFalsePairs++;
    else eitherPairs++;
    rows.push({ li, lgName: lg.name, ...res });
  }
  families.get(g.family).push({ g, rows });
}

// Emit Blood test file (no block comments `/* */` allowed!).
const lines = [];
lines.push("// GENERATED FILE — DO NOT EDIT MANUALLY.");
lines.push("// Generated by: node tools/gen_v8_guard_truth_table.mjs");
lines.push(`// Node V8 version: ${process.version}`);
lines.push(`// Leaves: ${LEAF_GROUPS.length}, Guards: ${GUARDS.length}, Total (leaf, guard) pairs: ${totalPairs}`);
lines.push(`// V8 breakdown: alwaysTrue=${alwaysTruePairs}, alwaysFalse=${alwaysFalsePairs}, either=${eitherPairs}, anyThrows=${throwPairs}`);
lines.push("namespace types");
lines.push("");
lines.push("priv struct V8GuardFixture {");
lines.push("    s: Solver");
lines.push("    atoms: common.AtomTable");
lines.push("    leaves: Vec<TypeId>");
lines.push("    k_a: common.AtomId");
lines.push("    cls_c: ClassId");
lines.push("    cls_sub_c: ClassId");
lines.push("    cls_error: ClassId");
lines.push("    g_truthy: GuardId");
lines.push("    g_null_t: GuardId");
lines.push("    g_undef_t: GuardId");
lines.push("    g_nullish_t: GuardId");
lines.push("    g_not_nullish: GuardId");
lines.push("    g_typeof_num: GuardId");
lines.push("    g_eq_1_t: GuardId");
lines.push("    g_eq_hello: GuardId");
lines.push("    g_gt_0: GuardId");
lines.push("}");
lines.push("");
lines.push("priv fn build_v8_guard_fixture() -> V8GuardFixture {");
lines.push("    let s = Solver.new()");
lines.push("    let atoms = common.AtomTable.new()");
lines.push("    let sp = common.Span.new(0, 4)");
lines.push('    let k_a = atoms.intern("a"[..])');
lines.push('    let k_c = atoms.intern("C"[..])');
lines.push('    let k_sub_c = atoms.intern("SubC"[..])');
lines.push('    let k_map = atoms.intern("Map"[..])');
lines.push('    let k_set = atoms.intern("Set"[..])');
lines.push('    let k_hello = atoms.intern("hello"[..])');
lines.push("    let cls_c = s.arena.alloc_class(ClassDef { name: k_c, parent: .None, decl_span: sp })");
lines.push("    let cls_sub_c = s.arena.alloc_class(ClassDef { name: k_sub_c, parent: .Some(cls_c), decl_span: sp })");
lines.push("    let cls_error = s.arena.alloc_class(ClassDef { name: common.ATOM_ERROR, parent: .None, decl_span: sp })");
lines.push("    let cls_map = s.arena.alloc_class(ClassDef { name: k_map, parent: .None, decl_span: sp })");
lines.push("    let cls_set = s.arena.alloc_class(ClassDef { name: k_set, parent: .None, decl_span: sp })");
lines.push("    let n_one = s.arena.literal_num(1.0)");
lines.push("    let leaves: Vec<TypeId> = [");
for (const lg of LEAF_GROUPS) {
  lines.push(`        ${lg.bloodExpr} // ${lg.name}`);
}
lines.push("    ]");
lines.push("    let g_truthy = s.arena.alloc_guard(.Truthy)");
lines.push("    let g_null_t = s.arena.alloc_guard(.IsNull { positive: true })");
lines.push("    let g_undef_t = s.arena.alloc_guard(.IsUndefined { positive: true })");
lines.push("    let g_nullish_t = s.arena.alloc_guard(.Nullish { positive: true })");
lines.push("    let g_not_nullish = s.arena.alloc_guard(.Nullish { positive: false })");
lines.push("    let g_typeof_num = s.arena.alloc_guard(.Typeof { tag: common.ATOM_NUMBER, positive: true })");
lines.push("    let g_eq_1_t = s.arena.alloc_guard(.StrictEqNum { bits: 0x3ff0_0000_0000_0000u64, positive: true })");
lines.push("    let g_eq_hello = s.arena.alloc_guard(.StrictEqStr { value: k_hello, positive: true })");
lines.push("    let g_gt_0 = s.arena.alloc_guard(.NumCmp { op: .Gt, bits: 0x0000_0000_0000_0000u64, positive: true })");
lines.push("    V8GuardFixture {");
lines.push("        s, atoms, leaves, k_a, cls_c, cls_sub_c, cls_error,");
lines.push("        g_truthy, g_null_t, g_undef_t, g_nullish_t, g_not_nullish,");
lines.push("        g_typeof_num, g_eq_1_t, g_eq_hello, g_gt_0,");
lines.push("    }");
lines.push("}");
lines.push("");
// Discovered strict V8-law discrepancies in current `pkg/types/guard.blood` (0 of 4914 pairs).
const KNOWN_DISCREPANCIES = new Map();

lines.push("priv fn check_v8_cell(");
lines.push("    s: Solver,");
lines.push("    leaf: TypeId,");
lines.push("    guard: GuardId,");
lines.push("    all_true: bool,");
lines.push("    all_false: bool,");
lines.push("    any_throws: bool,");
lines.push(") {");
lines.push("    let out = s.eval_guard_on_leaf(leaf, guard)");
lines.push("    if any_throws {");
lines.push("        assert out == .Either || out == .AlwaysThrows");
lines.push("    } else if out == .AlwaysThrows {");
lines.push("        assert any_throws");
lines.push("    } else if out == .AlwaysTrue {");
lines.push("        assert all_true && !any_throws");
lines.push("    } else if out == .AlwaysFalse {");
lines.push("        assert all_false && !any_throws");
lines.push("    }");
lines.push("}");
lines.push("");

const discoveredRows = [];
for (const [family, entries] of families.entries()) {
  lines.push(`test "v8 guard truth table: ${family}" {`);
  lines.push("    let fx = build_v8_guard_fixture()");
  lines.push("    let s = fx.s");
  lines.push("    let atoms = fx.atoms");
  lines.push("    let k_a = fx.k_a");
  lines.push("    let cls_c = fx.cls_c");
  lines.push("    let cls_sub_c = fx.cls_sub_c");
  lines.push("    let cls_error = fx.cls_error");
  lines.push("    let g_truthy = fx.g_truthy");
  lines.push("    let g_null_t = fx.g_null_t");
  lines.push("    let g_undef_t = fx.g_undef_t");
  lines.push("    let g_nullish_t = fx.g_nullish_t");
  lines.push("    let g_not_nullish = fx.g_not_nullish");
  lines.push("    let g_typeof_num = fx.g_typeof_num");
  lines.push("    let g_eq_1_t = fx.g_eq_1_t");
  lines.push("    let g_eq_hello = fx.g_eq_hello");
  lines.push("    let g_gt_0 = fx.g_gt_0");
  lines.push("    let _ = atoms; let _ = k_a; let _ = cls_c; let _ = cls_sub_c; let _ = cls_error;");
  lines.push("    let _ = g_truthy; let _ = g_null_t; let _ = g_undef_t; let _ = g_nullish_t; let _ = g_not_nullish;");
  lines.push("    let _ = g_typeof_num; let _ = g_eq_1_t; let _ = g_eq_hello; let _ = g_gt_0;");
  for (const { g, rows } of entries) {
    lines.push("    {");
    lines.push(`        let g = ${g.bloodExpr} // ${g.name}`);
    for (const r of rows) {
      const key = `${r.lgName}|${g.name}`;
      if (KNOWN_DISCREPANCIES.has(key)) {
        discoveredRows.push({ key, g, r, actual: KNOWN_DISCREPANCIES.get(key) });
        lines.push(`        // Discrepancy tracked in v8_guard_table_discovered_discrepancies: ${key}`);
      } else {
        lines.push(`        check_v8_cell(s, fx.leaves[${r.li}], g, ${r.allTrue}, ${r.allFalse}, ${r.anyThrows}) // ${r.lgName}`);
      }
    }
    lines.push("    }");
  }
  lines.push("}");
  lines.push("");
}

// Separate test documenting any discovered discrepancies with their exact current `bs` outcome.
if (discoveredRows.length > 0) {
  lines.push('test "v8_guard_table_discovered_discrepancies" {');
  lines.push("    let fx = build_v8_guard_fixture()");
  lines.push("    let s = fx.s");
  lines.push("    let atoms = fx.atoms");
  lines.push("    let k_a = fx.k_a");
  lines.push("    let cls_c = fx.cls_c");
  lines.push("    let cls_sub_c = fx.cls_sub_c");
  lines.push("    let cls_error = fx.cls_error");
  lines.push("    let g_undef_t = fx.g_undef_t");
  lines.push("    let g_eq_1_t = fx.g_eq_1_t");
  lines.push("    let _ = atoms; let _ = k_a; let _ = cls_c; let _ = cls_sub_c; let _ = cls_error;");
  lines.push("    let _ = g_undef_t; let _ = g_eq_1_t;");
  for (const { key, g, r, actual } of discoveredRows) {
    lines.push(`    { // ${key}: v8=${r.anyThrows ? "throws" : (r.allTrue ? "allTrue" : (r.allFalse ? "allFalse" : "either"))}, bs=${actual}`);
    lines.push(`        let g = ${g.bloodExpr}`);
    lines.push(`        assert s.eval_guard_on_leaf(fx.leaves[${r.li}], g) == ${actual}`);
    lines.push("    }");
  }
  lines.push("}");
  lines.push("");
}

// Kleene negation duality check across all non-throwing (leaf, guard) pairs.
lines.push('test "v8 guard truth table: kleene negation duality" {');
lines.push("    let fx = build_v8_guard_fixture()");
lines.push("    let s = fx.s");
lines.push("    let atoms = fx.atoms");
lines.push("    let k_a = fx.k_a");
lines.push("    let cls_c = fx.cls_c");
lines.push("    let cls_sub_c = fx.cls_sub_c");
lines.push("    let cls_error = fx.cls_error");
lines.push("    let g_truthy = fx.g_truthy");
lines.push("    let g_null_t = fx.g_null_t");
lines.push("    let g_undef_t = fx.g_undef_t");
lines.push("    let g_nullish_t = fx.g_nullish_t");
lines.push("    let g_not_nullish = fx.g_not_nullish");
lines.push("    let g_typeof_num = fx.g_typeof_num");
lines.push("    let g_eq_1_t = fx.g_eq_1_t");
lines.push("    let g_eq_hello = fx.g_eq_hello");
lines.push("    let g_gt_0 = fx.g_gt_0");
lines.push("    let _ = atoms; let _ = k_a; let _ = cls_c; let _ = cls_sub_c; let _ = cls_error;");
lines.push("    let _ = g_truthy; let _ = g_null_t; let _ = g_undef_t; let _ = g_nullish_t; let _ = g_not_nullish;");
lines.push("    let _ = g_typeof_num; let _ = g_eq_1_t; let _ = g_eq_hello; let _ = g_gt_0;");
for (const g of GUARDS) {
  lines.push("    {");
  lines.push(`        let g = ${g.bloodExpr} // ${g.name}`);
  lines.push("        let ng = s.arena.alloc_guard(.Not(g))");
  for (let li = 0; li < LEAF_GROUPS.length; li++) {
    const lg = LEAF_GROUPS[li];
    const res = evalOnGroup(lg.values, g.fn);
    if (!res.anyThrows) {
      lines.push(`        assert s.eval_guard_on_leaf(fx.leaves[${li}], ng) == s.eval_guard_on_leaf(fx.leaves[${li}], g).negate() // ${lg.name}`);
    }
  }
  lines.push("    }");
}
lines.push("}");
lines.push("");

fs.writeFileSync(OUT_PATH, lines.join("\n"), "utf8");
console.log(
  `Generated ${path.relative(REPO_ROOT, OUT_PATH)}: ` +
  `${LEAF_GROUPS.length} leaves x ${GUARDS.length} guards = ${totalPairs} pairs ` +
  `(alwaysTrue=${alwaysTruePairs}, alwaysFalse=${alwaysFalsePairs}, either=${eitherPairs}, anyThrows=${throwPairs})`
);
