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
//    ^? 5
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
//    ^? string
//    @no-error

console.log("q:", q);
console.log("ch:", ch);
console.log("len:", guaranteedStr.length);
