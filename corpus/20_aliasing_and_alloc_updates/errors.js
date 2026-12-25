// @case write_null_invalidates_prop_narrow | TypeError
// @case call_null_prop | TypeError
// @case closure_missing_deep_prop | TypeError

function write_null_invalidates_prop_narrow() {
  const obj = { x: { foo: 1 } };
  if (obj.x !== null) {
    obj.x = null;
    return obj.x.foo; // @error: null
  }
  return 0;
}

function call_null_prop() {
  const box = { fn: null };
  return box.fn(); // @error: null
}

function closure_missing_deep_prop() {
  const o = {};
  const sub = () => o.missing.deep; // @error: undefined
  return sub();
}

write_null_invalidates_prop_narrow();
call_null_prop();
closure_missing_deep_prop();
