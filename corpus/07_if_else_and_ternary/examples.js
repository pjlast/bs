// Concept 07: if / else, else if, ternary ?:, split initialization, dead branches.
const unknownBool = Math.random() > 0.5;
const unknownBool2 = Math.random() > 0.5;

// Basic if / else with literal union join
let chosen = 0;
if (unknownBool) {
  chosen = 1;
} else {
  chosen = 2;
}
const chosenAfter = chosen;
//    ^? 1 | 2

// else if chain
let grade = "F";
if (unknownBool) {
  grade = "A";
} else if (unknownBool2) {
  grade = "B";
} else {
  grade = "C";
}
const gradeAfter = grade;
//    ^? string

// Split initialization: initial `undefined` must NOT survive exhaustive assignment
let split;
const splitBefore = split;
//    ^? undefined
if (unknownBool) {
  split = 10;
} else {
  split = 20;
}
const splitAfter = split;
//    ^? 10 | 20

// Single-arm conditional reassignment keeps the prior value
let single = 1;
if (unknownBool) {
  single = 99;
}
const singleAfter = single;
//    ^? 1 | 99

// Dead-branch arithmetic pruning: condition is provably AlwaysFalse
let x = 1;
let y = x * 10;
//  ^? 10
if (y < 10) {
  // unreachable dead code: must be pruned!
  y = 5;
}
const yAfter = y;
//    ^? 10

// Dead-branch crash suppression: unreachable call must not error
if (y < 10) {
  (123)();
  // @no-error
}

// Ternary with unknown condition
const pick = unknownBool ? 7 : 8;
const pickVal = pick;
//    ^? 7 | 8

// Ternary with provably true condition prunes the dead branch
const alwaysTrue = (10 > 3) ? 100 : "unreachable";
const alwaysTrueVal = alwaysTrue;
//    ^? 100

console.log("chosen ok:", chosen === 1 || chosen === 2);
console.log("grade ok:", grade === "A" || grade === "B" || grade === "C");
console.log("split ok:", split === 10 || split === 20);
console.log("single ok:", single === 1 || single === 99);
console.log("dead branch y:", y);
console.log("pick ok:", pick === 7 || pick === 8);
console.log("alwaysTrue:", alwaysTrue);
