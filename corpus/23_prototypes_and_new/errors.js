// @case new_arrow_not_ctor | TypeError
function new_arrow_not_ctor() {
  const Arrow = () => ({});
  return new Arrow();
//       ^^^^^^^^^^^ @error: not a constructor
}
new_arrow_not_ctor();

// @case new_bigint_not_ctor | TypeError
function new_bigint_not_ctor() {
  return new BigInt(10);
//       ^^^^^^^^^^^^^^ @error: not a constructor
}
new_bigint_not_ctor();

// @case new_number_not_ctor | TypeError
function new_number_not_ctor() {
  const n = 42;
  return new n();
//       ^^^^^^^ @error: constructor
}
new_number_not_ctor();
