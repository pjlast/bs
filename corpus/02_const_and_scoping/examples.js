// const bindings across primitives
const PI = 3.14159;
//    ^? 3.14159
const TAG = "v1";
//    ^? string
const ACTIVE = true;
//    ^? boolean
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
//  ^? 1
console.log(typeof x, x);

x = "hello";
let xStr = x;
//  ^? string
console.log(typeof x, x);

x = true;
let xBool = x;
//  ^? boolean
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
//  ^? 7
console.log(typeof uninit, uninit);

// var declaration, hoisting, and re-declaration
console.log(typeof hoistedVar, hoistedVar);
var hoistedVar = 10;
let h1 = hoistedVar;
//  ^? 10
console.log(typeof hoistedVar, hoistedVar);

var hoistedVar = 20;
let h2 = hoistedVar;
//  ^? 20
console.log(typeof hoistedVar, hoistedVar);

// Nested lexical block scoping and shadowing
let outer = 100;
{
  let outer = "inner";
  let innerRead = outer;
  //  ^? string
  console.log(typeof outer, outer);
}
let outerRead = outer;
//  ^? 100
console.log(typeof outer, outer);
