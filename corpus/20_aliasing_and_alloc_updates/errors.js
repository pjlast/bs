// @case write_null_invalidates_prop_narrow | TypeError
// @case call_null_prop | TypeError
// @case closure_missing_deep_prop | TypeError
// @case conditional_uninitialized_method_call | TypeError
// @case else_branch_missing_method_call | TypeError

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

function conditional_uninitialized_method_call() {
  const o = {};
  if (false) {
    o.fn = () => 1;
  }
  return o.fn(); // @error: undefined
}

function else_branch_missing_method_call() {
  const o = {};
  if (Math.random() < 0) {
    o.fn = () => 1;
  } else {
    return o.fn(); // @error: undefined
  }
  return 0;
}

write_null_invalidates_prop_narrow();
call_null_prop();
closure_missing_deep_prop();
conditional_uninitialized_method_call();
else_branch_missing_method_call();
