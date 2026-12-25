// @case for_of_number_not_iterable | TypeError
// @case for_of_null_not_iterable | TypeError
// @case do_while_break_skips_heap_init | TypeError
// @case do_while_break_skips_let_init | TypeError
// @case for_continue_skips_tail_init | TypeError
function for_of_number_not_iterable() {
  for (const x of 42) { // @error: iterable
    console.log(x);
  }
}

function for_of_null_not_iterable() {
  for (const x of null) { // @error: iterable
    console.log(x);
  }
}

function helperDoHeap(x) {
  const o = {};
  do {
    if (x === 1) break;
    o.fn = () => 1;
  } while (false);
  return o.fn();
}

function do_while_break_skips_heap_init() {
  return helperDoHeap(1); // @error: cannot call
}

function helperDoLet(x) {
  let fn = null;
  do {
    if (x === 1) break;
    fn = () => 42;
  } while (false);
  return fn();
}

function do_while_break_skips_let_init() {
  return helperDoLet(1); // @error: cannot call
}

function for_continue_skips_tail_init() {
  const o = {};
  for (let i = 0; i < 1; i++) {
    if (true) continue;
    o.fn = () => 1;
  }
  return o.fn(); // @error: cannot call
}

for_of_number_not_iterable();
for_of_null_not_iterable();
do_while_break_skips_heap_init();
do_while_break_skips_let_init();
for_continue_skips_tail_init();
