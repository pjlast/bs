// @case labeled_break_skips_heap_init | TypeError
// @case switch_early_break_skips_heap_init | TypeError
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

function checkSwitchEarlyBreak(tag, x) {
  const o = {};
  switch (tag) {
    case "a":
      if (x === 1) break;
      o.fn = () => 1;
      break;
    default:
      o.fn = () => 2;
      break;
  }
  return o.fn();
}

function switch_early_break_skips_heap_init() {
  return checkSwitchEarlyBreak("a", 1); // @error: cannot call
}

labeled_break_skips_heap_init();
switch_early_break_skips_heap_init();
