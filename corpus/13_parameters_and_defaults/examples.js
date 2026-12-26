// Missing arguments default to `undefined`.
function takeTwo(a, b) {
  return b;
}
const missing = takeTwo(1);
//    ^? undefined
const provided = takeTwo(1, "second");
//    ^? string: "second"

// Extra arguments are silently ignored at runtime.
function firstOnly(a) {
  return a;
}
const extra = firstOnly(7, "ignored", true);
//    ^? number: 7

// Default parameter initializers trigger on omitted or `undefined`,
// but NOT on `null`.
function greet(name = "world") {
  return "hi " + name;
}
const g0 = greet();
//    ^? string
const g1 = greet(undefined);
//    ^? string
const g2 = greet("js");
//    ^? string

function withDef(v = 10) {
  return v;
}
const dOmitted = withDef();
//    ^? number: 10
const dUndef = withDef(undefined);
//    ^? number: 10
const dNull = withDef(null);
//    ^? null
const dNum = withDef(5);
//    ^? number: 5

// Default expressions can reference earlier parameters.
function pairSum(a, b = a * 2) {
  return a + b;
}
const psDefault = pairSum(3);
//    ^? number: 9
const psBoth = pairSum(3, 4);
//    ^? number: 7

// Rest parameters collect trailing arguments into an array.
function countArgs(first, ...rest) {
  return rest.length;
}
const rc0 = countArgs("only");
//    ^? number (rc0 >= 0)
const rc2 = countArgs("a", "b", "c");
//    ^? number (rc2 >= 0)

console.log("missing:", missing);
console.log("provided:", provided);
console.log("extra:", extra);
console.log("greet():", g0);
console.log("greet(undefined):", g1);
console.log("greet(js):", g2);
console.log("withDef():", dOmitted);
console.log("withDef(undefined):", dUndef);
console.log("withDef(null):", dNull);
console.log("withDef(5):", dNum);
console.log("pairSum(3):", psDefault);
console.log("pairSum(3, 4):", psBoth);
console.log("countArgs(only):", rc0);
console.log("countArgs(a,b,c):", rc2);
