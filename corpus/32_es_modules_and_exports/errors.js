import { divide, StrictBox, makeFactory } from "./math_lib.js";

// @case div_zero | RangeError
function div_zero() {
  divide(10, 0);
}
div_zero(); // @error: RangeError

// @case strict_null | TypeError
function strict_null() {
  new StrictBox(null); // @error: cannot read property `len` of `null`
}
strict_null();

// @case factory_null | TypeError
function factory_null() {
  const s = new makeFactory(null); // @error: cannot read property `createBuffer` of `null`
  s.run();
}
factory_null();
