// @case read_prop_of_null | TypeError
// @case write_prop_of_null | TypeError
// @case call_missing_prop_on_closed_obj | TypeError
// @case in_operator_on_primitive | TypeError

function read_prop_of_null() {
  const o = null;
  return o.x; // @error: null
}

function write_prop_of_null() {
  const o = null;
  o.x = 1; // @error: cannot set property
}

function call_missing_prop_on_closed_obj() {
  const o = { a: 1 };
  return o.missing(); // @error: undefined
}

function in_operator_on_primitive() {
  return "a" in 42; // @error: in
}

read_prop_of_null();
write_prop_of_null();
call_missing_prop_on_closed_obj();
in_operator_on_primitive();
