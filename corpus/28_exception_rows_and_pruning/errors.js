function divide(a, b) {
  if (b === 0) {
    throw new RangeError("div by zero");
  }
  return a / b;
}

function assertNonNull(x) {
  if (x == null) {
    throw new TypeError("missing");
  }
}

// @case guaranteed_divide_by_zero | RangeError
function guaranteed_divide_by_zero() {
  return divide(10, 0);
}

guaranteed_divide_by_zero(); // @error: RangeError

// @case guaranteed_assert_violation | TypeError
function guaranteed_assert_violation() {
  assertNonNull(null);
}

guaranteed_assert_violation(); // @error: TypeError

// @case transitive_uncaught_throw | RangeError
function compute(x) {
  return divide(100, x);
}

function transitive_uncaught_throw() {
  return compute(0);
}

transitive_uncaught_throw(); // @error: RangeError
