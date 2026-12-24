// @case guaranteed_branch_throw | RangeError
function guaranteed_branch_throw() {
  let x = 1;
  if (x === 1) {
    throw new RangeError("x shouldn't be 1");
  }
}

guaranteed_branch_throw(); // @error: RangeError
