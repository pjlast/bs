// Concept 10: 3-valued guard algebra over primitive unions (typeof, ===, == null, truthiness, De Morgan, derived bool).
const b1 = Math.random() > 0.5;
const b2 = Math.random() > 0.5;
const b3 = Math.random() > 0.5;

// typeof narrowing on number | string
let val = b1 ? 42 : "hello";
//  ^? number(42) | string("hello")
if (typeof val === "number") {
  const numVal = val;
  //    ^? number: 42
} else {
  const strVal = val;
  //    ^? string: "hello"
}

// typeof across boolean, bigint, symbol, undefined
let bVal = b1 ? true : 1n;
if (typeof bVal === "boolean") {
  const boolVal = bVal;
  //    ^? boolean: true
} else {
  const bigVal = bVal;
  //    ^? bigint
}

let sVal = b1 ? Symbol("a") : undefined;
if (typeof sVal === "symbol") {
  const symVal = sVal;
  //    ^? symbol
} else {
  const undefVal = sVal;
  //    ^? undefined
}

// typeof null === "object" quirk: null must NOT be excluded by typeof === "object"
let maybeObjNull = b1 ? null : "text";
if (typeof maybeObjNull === "object") {
  const nullFromObj = maybeObjNull;
  //    ^? null
} else {
  const strFromObj = maybeObjNull;
  //    ^? string: "text"
}

// Strict === null / !== null
let maybeNull = b1 ? 10 : null;
if (maybeNull !== null) {
  const nonNullNum = maybeNull;
  //    ^? number: 10
} else {
  const isNull = maybeNull;
  //    ^? null
}

// Loose == null / != null narrows BOTH null and undefined simultaneously
let nullish = b1 ? 99 : (b2 ? null : undefined);
if (nullish != null) {
  const presentVal = nullish;
  //    ^? number: 99
} else {
  const absentVal = nullish;
  //    ^? null | undefined
}

// Strict literal equality narrowing
let code = b1 ? 200 : (b2 ? 404 : 500);
if (code === 200) {
  const okCode = code;
  //    ^? number: 200
} else {
  const errCode = code;
  //    ^? number(404) | number(500)
}

// Truthiness narrowing: 0 stays in the falsy arm
let numFlag = b1 ? 0 : 5;
if (numFlag) {
  const truthyNum = numFlag;
  //    ^? number: 5
} else {
  const falsyNum = numFlag;
  //    ^? number: 0
}

// Truthiness narrowing with NaN
let maybeNan = b1 ? NaN : 7;
if (maybeNan) {
  const validNum = maybeNan;
  //    ^? number: 7
} else {
  const nanArm = maybeNan;
  //    ^? number: NaN
}

// Loose == does NOT unsoundly exclude "1" when comparing against 1
let looseVal = b1 ? 1 : "1";
let looseMatched = false;
if (looseVal == 1) {
  looseMatched = true;
}

// De Morgan negation: !(x === null || x === undefined)
let dm = b1 ? "ok" : (b2 ? null : undefined);
if (!(dm === null || dm === undefined)) {
  const dmNarrow = dm;
  //    ^? string: "ok"
}

// Compound && guard
let both = b1 ? 42 : (b2 ? "hi" : null);
if (both !== null && typeof both === "number") {
  const bothNarrow = both;
  //    ^? number: 42
}

// Derived local boolean variable
const isNum = typeof val === "number";
if (isNum) {
  const derivedNum = val;
  //    ^? number: 42
}

const isPresent = b3 ? maybeNull : null;
const ok = isPresent !== null;
if (ok) {
  const derivedNonNull = isPresent;
  //    ^? number: 10
}

// Interval, inequality, affine/multiplicative scaling, and non-empty string constraints
const x = Math.random() * 20;
if (x > 5) {
  const gtFive = x;
  //    ^? number (gtFive > 5)
  const shifted = x + 1;
  //    ^? number (shifted >= 6)
  const scaled = x * 2;
  //    ^? number (scaled > 10)
  const flipped = -x;
  //    ^? number (flipped < -5)
}
if (x >= 0 && x < 10 && x !== 4) {
  const bounded = x;
  //    ^? number (bounded >= 0, bounded < 10, bounded !== 4)
}
const dynStr = String(x);
if (dynStr) {
  const nonEmpty = dynStr;
  //    ^? string (nonEmpty !== "")
}

console.log("val type ok:", typeof val === "number" || typeof val === "string");
console.log("typeof null:", typeof null);
console.log("nullish ok:", nullish === 99 || nullish === null || nullish === undefined);
console.log("code ok:", code === 200 || code === 404 || code === 500);
console.log("looseMatched type:", typeof looseMatched);
