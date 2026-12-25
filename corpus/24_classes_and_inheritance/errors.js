// @case class_called_without_new | TypeError
function class_called_without_new() {
  class C {}
  return C();
//       ^^^ @error: new
}
class_called_without_new();

// @case super_ctor_null_arg | TypeError
function super_ctor_null_arg() {
  class Base {
    constructor(x) {
      this.foo = x.foo;
    }
  }
  class Derived extends Base {
    constructor(x) {
      super(x);
    }
  }
  return new Derived(null);
//                   ^^^^ @error: null
}
super_ctor_null_arg();

// @case class_method_bad_arg | TypeError
function class_method_bad_arg() {
  const n = 42;
  return n.missing();
//       ^^^^^^^^^^^ @error: cannot call
}
class_method_bad_arg();

// @case class_extends_tdz | ReferenceError
function class_extends_tdz() {
  class BadSub extends LaterBase {} // @error: initialization
  class LaterBase {}
  return BadSub;
}
class_extends_tdz();

// @case static_field_tdz | ReferenceError
function static_field_tdz() {
  class BadStatic {
    static x = LATER_CONST; // @error: initialization
  }
  const LATER_CONST = 1;
  return BadStatic;
}
static_field_tdz();

// @case computed_key_tdz | ReferenceError
function computed_key_tdz() {
  class BadKey {
    [LATER_KEY] = 1; // @error: initialization
  }
  const LATER_KEY = "k";
  return BadKey;
}
computed_key_tdz();
