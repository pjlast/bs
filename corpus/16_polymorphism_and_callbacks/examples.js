// Let-polymorphism with strict call-site isolation.
function id(x) {
  return x;
}
const a = id(42);
//    ^? number: 42
const b = id("hi");
//    ^? string: "hi"
const c = id(null);
//    ^? null

// Polymorphic operator function.
function add(x, y) {
  return x + y;
}
const numSum = add(2, 3);
//    ^? number: 5
const strSum = add("a", "b");
//    ^? string

// Higher-order generic combinators.
function applyTo(x, fn) {
  return fn(x);
}
const appliedNum = applyTo(5, (n) => n * 2);
//    ^? number: 10
const appliedStr = applyTo("hi", (s) => s + "!");
//    ^? string

function twice(f, x) {
  return f(f(x));
}
const twiceNum = twice((n) => n + 1, 10);
//    ^? number: 12

function compose(f, g) {
  return (x) => f(g(x));
}
const doubleThenInc = compose((n) => n + 1, (n) => n * 2);
const composed = doubleThenInc(4);
//    ^? number: 9

function pipe(x, f, g) {
  return g(f(x));
}
const piped = pipe(3, (n) => n * 2, (n) => n + 10);
//    ^? number: 16

// Function.prototype.call, .apply, and .bind partial application.
function add3(x, y, z) {
  return x + y + z;
}
const called = add3.call(null, 1, 2, 3);
//    ^? number: 6
const applied = add3.apply(null, [4, 5, 6]);
//    ^? number: 15
const add10 = add3.bind(null, 10);
const bound = add10(20, 5);
//    ^? number: 35

console.log("id:", a, b, c);
console.log("add:", numSum, strSum);
console.log("applyTo:", appliedNum, appliedStr);
console.log("twice:", twiceNum);
console.log("compose:", composed);
console.log("pipe:", piped);
console.log("call:", called);
console.log("apply:", applied);
console.log("bind:", bound);
