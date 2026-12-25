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
