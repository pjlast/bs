// Direct self-recursion.
function factorial(n) {
  if (n <= 1) return 1;
  return n * factorial(n - 1);
}
const fact5 = factorial(5);
//    ^? number

function fib(n) {
  if (n <= 1) return n;
  return fib(n - 1) + fib(n - 2);
}
const fib6 = fib(6);
//    ^? number

// Mutual recursion.
function isEven(n) {
  if (n === 0) return true;
  return isOdd(n - 1);
}
function isOdd(n) {
  if (n === 0) return false;
  return isEven(n - 1);
}
const e4 = isEven(4);
//    ^? boolean
const o4 = isOdd(4);
//    ^? boolean
const e3 = isEven(3);
//    ^? boolean

// Untyped higher-order Y-combinator (cycle termination test).
const Y = (f) => ((x) => x(x))((x) => f((y) => x(x)(y)));
const yFact = Y((rec) => (n) => (n <= 1 ? 1 : n * rec(n - 1)));
const yFact5 = yFact(5);

console.log("factorial(5):", fact5);
console.log("fib(6):", fib6);
console.log("isEven(4):", e4);
console.log("isOdd(4):", o4);
console.log("isEven(3):", e3);
console.log("yFact(5):", yFact5);
