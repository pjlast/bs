// Hoisted function declaration — called before its syntactic definition.
const hoisted = double(5);
//    ^? number: 10

function double(n) {
  return n * 2;
}

// Function expression.
const square = function (n) {
  return n * n;
};
const sq = square(4);
//    ^? number: 16

// Expression-body and block-body arrow functions.
const addOne = (n) => n + 1;
const inc = addOne(9);
//    ^? number: 10

const greet = (name) => {
  return "hello " + name;
};
const msg = greet("bs");
//    ^? string

// Implicit `undefined` return when a function falls off the end.
function noop() {}
const r = noop();
//    ^? undefined

// Early-return narrowing and conditional return types.
function classify(n) {
  if (n === 0) return "zero";
  return 1;
}
const c0 = classify(0);
//    ^? string: "zero"
const c1 = classify(7);
//    ^? number: 1

// Dead code after an unconditional return does not pollute the return type.
function exact() {
  return 42;
  return "dead";
}
const e = exact();
//    ^? number: 42

console.log("hoisted:", hoisted);
console.log("sq:", sq);
console.log("inc:", inc);
console.log("msg:", msg);
console.log("noop:", r);
console.log("classify(0):", c0);
console.log("classify(7):", c1);
console.log("exact:", e);
