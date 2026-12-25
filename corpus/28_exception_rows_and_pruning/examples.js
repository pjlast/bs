// Concept 28: guarded exception rows, call-site guard pruning,
// multi-parameter DNF guards, and plain-JS implicit assertion contracts.

function divide(a, b) {
  // @throws: RangeError
  if (b === 0) {
    throw new RangeError("div by zero");
  }
  return a / b;
}

// Concrete safe call: guard `b === 0` is AlwaysFalse, exception row pruned to `never`!
const q = divide(10, 2);
//    ^? number: 5
//    @no-error

// Multi-parameter DNF disjunctive guard
function sliceAt(s, idx) {
  // @throws: TypeError
  if (typeof s !== "string" || idx < 0) {
    throw new TypeError("bad");
  }
  return s[idx];
}

const ch = sliceAt("abc", 1);
//    ^? string
//    @no-error

// Plain-JS implicit assertion contract
function assertNonNull(x) {
  if (x == null) {
    throw new TypeError("missing");
  }
}

function maybeGreeting(flag) {
  return flag ? "hello" : null;
}
const maybeStr = maybeGreeting(Math.random() >= 0);
assertNonNull(maybeStr);
const guaranteedStr = maybeStr;
//    ^? string: "hello"
//    @no-error

// Infinite-domain numeric guard pruning
function safePositiveRatio(x) {
  if (typeof x === "number" && x > 0) {
    return divide(10, x);
  }
  return 0;
}

function safeNonZeroRatio(x) {
  if (typeof x === "number" && x !== 0) {
    return divide(10, x);
  }
  return 0;
}

const posRatio = safePositiveRatio(4);
//    ^? number: 2.5
//    @no-error
const nzRatio = safeNonZeroRatio(-2);
//    ^? number: -5
//    @no-error

// Infinite-domain runtime `number` values (`Number(...)`), branch joins, property places, and affine `x + 1`
const dynFive = Number("5");
const dynRatio = safePositiveRatio(dynFive);
//    ^? number
//    @no-error
const joinedDiv = dynFive > 0 ? dynFive : 1;
const joinedRatio = divide(10, joinedDiv);
//    ^? number
//    @no-error
const cfg = { divisor: Number("2") };
const propRatio = cfg.divisor > 0 ? divide(10, cfg.divisor) : 0;
//    ^? number
//    @no-error
const nonNeg = Number("4");
const shiftedRatio = nonNeg >= 0 ? divide(10, nonNeg + 1) : 0;
//    ^? number
//    @no-error

console.log("q:", q);
console.log("ch:", ch);
console.log("len:", guaranteedStr.length);
console.log("posRatio:", posRatio);
console.log("nzRatio:", nzRatio);
console.log("infinite:", dynRatio, joinedRatio, propRatio, shiftedRatio);
