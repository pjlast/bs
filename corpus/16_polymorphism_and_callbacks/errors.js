// @case poly_bad_callee | TypeError
function poly_bad_callee() {
  function invoke(fn, arg) {
    return fn(arg);
  }
  invoke((n) => n + 1, 5);
  invoke(42, 5);
//^^^^^^^^^^^^^ @error: cannot call
}
poly_bad_callee();

// @case poly_bigint_mix | TypeError
function poly_bigint_mix() {
  function add(x, y) {
    return x + y;
  }
  add(1n, 2);
//^^^^^^^^^^ @error: bigint
}
poly_bigint_mix();
