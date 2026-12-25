// @case destructure_null_multi | TypeError
// @case destructure_empty_undef | TypeError
// @case array_destructure_number | TypeError

function destructure_null_multi() {
  const { a, b } = null; // @error: null
  return [a, b];
}

function destructure_empty_undef() {
  const {} = undefined; // @error: undefined
}

function array_destructure_number() {
  const [a] = 123; // @error: iterable
  return a;
}

destructure_null_multi();
destructure_empty_undef();
array_destructure_number();
