// @case detached_method_undef_this | TypeError
function detached_method_undef_this() {
  const user = {
    name: "Ada",
    getName() {
      return this.name;
    },
  };
  const detached = user.getName;
  return detached();
//       ^^^^^^^^^^ @error: undefined
}
detached_method_undef_this();

// @case call_with_null_this | TypeError
function call_with_null_this() {
  function readX() {
    return this.x;
  }
  return readX.call(null);
//       ^^^^^^^^^^^^^^^^ @error: null
}
call_with_null_this();
