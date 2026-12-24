// @case bigint_add_number | TypeError
// @case number_sub_bigint | TypeError
// @case bigint_mul_number | TypeError
// @case unary_plus_bigint | TypeError

function bigint_add_number() {
  return 1n + 1; // @error: bigint
}

function number_sub_bigint() {
  return 10 - 1n; // @error: bigint
}

function bigint_mul_number() {
  return 2n * 3; // @error: bigint
}

function unary_plus_bigint() {
  return +1n; // @error: bigint
}

bigint_add_number();
number_sub_bigint();
bigint_mul_number();
unary_plus_bigint();
