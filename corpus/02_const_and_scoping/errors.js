// @case const_reassign | TypeError
// @case tdz_let_read | ReferenceError
// @case tdz_const_read | ReferenceError

function const_reassign() {
  const c = 1;
  c = 2; // @error: constant
}

function tdz_let_read() {
  const before = later; // @error: initialization
  let later = 10;
  return before + later;
}

function tdz_const_read() {
  const before = cLater; // @error: initialization
  const cLater = 10;
  return before + cLater;
}

const_reassign();
tdz_let_read();
tdz_const_read();
