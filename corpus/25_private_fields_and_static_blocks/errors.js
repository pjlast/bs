// @case uninit_null_private_field_deref | TypeError
function uninit_null_private_field_deref() {
  class Vault {
    #data = null;
    read() {
      return this.#data.value;
    }
  }
  return new Vault().read();
//                   ^^^^^^ @error: null
}
uninit_null_private_field_deref();

// @case private_in_primitive | TypeError
function private_in_primitive() {
  class Box {
    #v = 1;
    static has(x) {
      return #v in x;
    }
  }
  return Box.has(42);
//       ^^^^^^^^^^^ @error: in
}
private_in_primitive();
