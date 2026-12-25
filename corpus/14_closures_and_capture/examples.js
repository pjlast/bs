// Lexical capture and outer variable mutation.
let x = 1;
//  ^? number: 1
console.log(typeof x, x);

function mutate() {
  x = "hello";
}

// Declaring `mutate` has NOT executed it yet — `x` is still `1`!
const xBefore = x;
//    ^? number: 1

mutate();
const xAfter = x;
//    ^? string: "hello"
console.log(typeof x, x);

// Arrow function mutating an outer binding.
const reset = () => {
  x = 99;
};
reset();
const xReset = x;
//    ^? number: 99
console.log("after reset:", x);

// Conditional outer mutation.
function maybeMutate(flag) {
  if (flag) {
    x = true;
  }
}
maybeMutate(false);
maybeMutate(true);
console.log("after maybeMutate:", typeof x, x);

// Factory closure capturing a parameter.
function makeAdder(base) {
  return (delta) => base + delta;
}
const add10 = makeAdder(10);
const sum = add10(5);
//    ^? number: 15
console.log("makeAdder(10)(5):", sum);

// Stateful counter closure.
function makeCounter(start) {
  let n = start;
  return () => {
    n = n + 1;
    return n;
  };
}
const next = makeCounter(0);
const n1 = next();
//    ^? number
const n2 = next();
//    ^? number
console.log("counter:", n1, n2);

// Dead code after unconditional return inside a closure does not pollute its return type.
function cleanReturn() {
  return 7;
  return "unreachable"; // @warn: unreachable code
}
const cr = cleanReturn();
//    ^? number: 7
console.log("cleanReturn:", cr);

// Block-scoped `let` per-iteration capture vs function-scoped `var`.
let lf0;
let lf1;
let lf2;
for (let i = 0; i < 3; i++) {
  if (i === 0) lf0 = () => i;
  if (i === 1) lf1 = () => i;
  if (i === 2) lf2 = () => i;
}
console.log("let loop:", lf0(), lf1(), lf2());

let vf0;
let vf1;
let vf2;
for (var j = 0; j < 3; j++) {
  if (j === 0) vf0 = () => j;
  if (j === 1) vf1 = () => j;
  if (j === 2) vf2 = () => j;
}
console.log("var loop:", vf0(), vf1(), vf2());
