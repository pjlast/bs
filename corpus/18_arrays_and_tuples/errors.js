// @case spread_non_iterable | TypeError
// @case read_index_of_undefined | TypeError
// @case push_on_null | TypeError
// @case pop_on_undefined | TypeError

function spread_non_iterable() {
  const x = 42;
  return [...x]; // @error: iterable
}

function read_index_of_undefined() {
  const a = undefined;
  return a[0]; // @error: undefined
}

function push_on_null() {
  const a = null;
  return a.push(1); // @error: null
}

function pop_on_undefined() {
  const b = undefined;
  return b.pop(); // @error: undefined
}

spread_non_iterable();
read_index_of_undefined();
push_on_null();
pop_on_undefined();
