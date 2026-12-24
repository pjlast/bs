// @case non_optional_null_read | TypeError
function non_optional_null_read() {
  const n = null;
  return n.length; // @error: null
}

// @case non_optional_undefined_read | TypeError
function non_optional_undefined_read() {
  const u = undefined;
  return u.length; // @error: undefined
}

non_optional_null_read();
non_optional_undefined_read();
