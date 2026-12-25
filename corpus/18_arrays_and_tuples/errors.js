// @case spread_non_iterable | TypeError
// @case read_index_of_undefined | TypeError

function spread_non_iterable() {
  const x = 42;
  return [...x]; // @error: iterable
}

function read_index_of_undefined() {
  const a = undefined;
  return a[0]; // @error: undefined
}

spread_non_iterable();
read_index_of_undefined();
