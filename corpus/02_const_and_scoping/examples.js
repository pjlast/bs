// const bindings across primitives
const PI = 3.14159;
//    ^? number: 3.14159
const TAG = "v1";
//    ^? string: "v1"
const ACTIVE = true;
//    ^? boolean: true
const BIG = 99n;
//    ^? bigint
const NOTHING = null;
//    ^? null

console.log(typeof PI, PI);
console.log(typeof TAG, TAG);
console.log(typeof ACTIVE, ACTIVE);
console.log(typeof BIG, BIG);
console.log(typeof NOTHING, NOTHING);

// Flow-sensitive let reassignment across primitive types
let x = 1;
let xNum = x;
//  ^? number: 1
console.log(typeof x, x);

x = "hello";
let xStr = x;
//  ^? string: "hello"
console.log(typeof x, x);

x = true;
let xBool = x;
//  ^? boolean: true
console.log(typeof x, x);

x = null;
let xNull = x;
//  ^? null
console.log(typeof x, x);

x = 42n;
let xBig = x;
//  ^? bigint
console.log(typeof x, x);

// Uninitialized let
let uninit;
let uninitBefore = uninit;
//  ^? undefined
console.log(typeof uninit, uninit);

uninit = 7;
let uninitAfter = uninit;
//  ^? number: 7
console.log(typeof uninit, uninit);

// var declaration, hoisting, and re-declaration
console.log(typeof hoistedVar, hoistedVar);
var hoistedVar = 10;
let h1 = hoistedVar;
//  ^? number: 10
console.log(typeof hoistedVar, hoistedVar);

var hoistedVar = 20;
let h2 = hoistedVar;
//  ^? number: 20
console.log(typeof hoistedVar, hoistedVar);

// Nested lexical block scoping and shadowing
let outer = 100;
{
  let outer = "inner";
  let innerRead = outer;
  //  ^? string: "inner"
  console.log(typeof outer, outer);
}
let outerRead = outer;
//  ^? number: 100
console.log(typeof outer, outer);
