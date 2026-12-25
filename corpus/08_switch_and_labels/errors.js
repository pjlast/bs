// @case labeled_break_skips_heap_init | TypeError
function checkLabeled(x) {
  const o = {};
  block: {
    if (x === 1) break block;
    o.fn = () => 1;
  }
  return o.fn();
}

function labeled_break_skips_heap_init() {
  return checkLabeled(1); // @error: cannot call
}

labeled_break_skips_heap_init();
