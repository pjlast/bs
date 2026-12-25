// @case closed_empty_destruct | TypeError
function closed_empty_destruct() {
  const closed = {};
  const { a } = closed;
  return a.b; // @error: cannot read property `b` of `undefined`
}
closed_empty_destruct();

// @case number_to_upper | TypeError
function number_to_upper() {
  return (42).toUpperCase(); // @error: property `toUpperCase` does not exist on `42`
}
number_to_upper();

// @case in_primitive | TypeError
function in_primitive() {
  return "k" in false; // @error: cannot use `in` operator on `boolean`
}
in_primitive();
