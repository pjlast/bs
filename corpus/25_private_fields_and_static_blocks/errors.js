// @case uninit_null_private_field_deref | TypeError
function uninit_null_private_field_deref() {
  class Vault {
    #data = null;
    read() {
      return this.#data.value; // @error: null
    }
  }
  return new Vault().read();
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

// @case static_block_tdz | ReferenceError
function static_block_tdz() {
  class BadBlock {
    static {
      const v = BLOCK_LATER; // @error: initialization
    }
  }
  const BLOCK_LATER = 1;
  return BadBlock;
}
static_block_tdz();
