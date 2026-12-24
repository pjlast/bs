// @case call_number | TypeError
function call_number() {
  const n = 42;
  n();
//^^^ @error: cannot call
}
call_number();

// @case call_null | TypeError
function call_null() {
  const z = null;
  z();
//^^^ @error: cannot call
}
call_null();

// @case call_undefined_return | TypeError
function call_undefined_return() {
  function noop() {}
  noop()();
//^^^^^^^^ @error: cannot call
}
call_undefined_return();
