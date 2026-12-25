const { needObj } = require("./cjs_helper.cjs");

// @case cjs_null_arg | TypeError
function cjs_null_arg() {
  needObj(null); // @error: cannot read property `value` of `null`
}
cjs_null_arg();
