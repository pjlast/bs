// @case structured_clone_preserves_null_crash | TypeError
function structured_clone_preserves_null_crash() {
  const c = structuredClone(null);
  return c.foo; // @error: null
}

structured_clone_preserves_null_crash();
