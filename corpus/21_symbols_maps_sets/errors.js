// @case new_symbol_not_ctor | TypeError
// @case frozen_null_deref | TypeError

function new_symbol_not_ctor() {
  return new Symbol("bad"); // @error: not a constructor
}

function frozen_null_deref() {
  const x = Object.freeze(null);
  return x.foo; // @error: null
}

new_symbol_not_ctor();
frozen_null_deref();
