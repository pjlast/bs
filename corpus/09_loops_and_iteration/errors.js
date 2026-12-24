// @case for_of_number_not_iterable | TypeError
function for_of_number_not_iterable() {
  for (const x of 42) { // @error: iterable
    console.log(x);
  }
}

// @case for_of_null_not_iterable | TypeError
function for_of_null_not_iterable() {
  for (const x of null) { // @error: iterable
    console.log(x);
  }
}

for_of_number_not_iterable();
for_of_null_not_iterable();
