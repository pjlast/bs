// Concept 09: while, do...while, for, break, continue, labeled loops, for..of on strings.

// while loop
let i = 0;
while (i < 3) {
  i = i + 1;
}
const iAfter = i;
//    ^? number(0) | number(1) | number(2) | number(3)

// do...while executes at least once even when condition is false
let ran = 0;
do {
  ran = 1;
} while (false);
const ranAfter = ran;
//    ^? number: 1

// for loop with continue and break
let sum = 0;
for (let k = 0; k < 5; k++) {
  if (k === 2) {
    continue;
  }
  if (k === 4) {
    break;
  }
  sum = sum + k;
}
const sumAfter = sum;
//    ^? number

// Labeled nested loop break
let outerCount = 0;
outerLoop: for (let r = 0; r < 3; r++) {
  for (let c = 0; c < 3; c++) {
    outerCount = outerCount + 1;
    if (r === 1 && c === 0) {
      break outerLoop;
    }
  }
}
const outerCountAfter = outerCount;
//    ^? number

// for...of over a string primitive (from Concept 04)
let collected = "";
for (const ch of "hi") {
  const curCh = ch;
  //    ^? string
  collected = collected + ch;
}
const collectedAfter = collected;
//    ^? string

// Guarded single-pass do...while(false) where call-site argument proves write executes
function safeDoWhileInit(x) {
  const o = {};
  do {
    if (x === 1) break;
    o.fn = () => 77;
  } while (false);
  return o.fn();
}
const safeDoInit = safeDoWhileInit(2);
//    ^? number: 77
//    @no-error

// Non-literal `do...while(once)`, guarded `for` continue, and outer labeled break
function checkDoWhileVarFalse(x) {
  const once = false;
  let fn = null;
  do {
    if (x === 1) break;
    fn = () => 42;
  } while (once);
  return fn();
}
const safeDoVarFalse = checkDoWhileVarFalse(2);
//    ^? number: 42
//    @no-error

function checkForContinueParam(x) {
  const o = {};
  for (let idx = 0; idx < 1; idx++) {
    if (x === 1) continue;
    o.fn = () => 88;
  }
  return o.fn();
}
const safeForCont = checkForContinueParam(2);
//    ^? number: 88
//    @no-error

function checkOuterLabelBreak(x) {
  const o = {};
  outer: {
    for (let idx = 0; idx < 1; idx++) {
      if (x === 1) break outer;
    }
    o.fn = () => 99;
  }
  return o.fn();
}
const safeOuterBreak = checkOuterLabelBreak(2);
//    ^? number: 99
//    @no-error

console.log("while i:", i);
console.log("do-while ran:", ran);
console.log("for sum:", sum);
console.log("outerCount:", outerCount);
console.log("collected:", collected);
console.log("safeDoInit:", safeDoInit);
console.log("safeDoVarFalse:", safeDoVarFalse);
console.log("safeForCont:", safeForCont);
console.log("safeOuterBreak:", safeOuterBreak);
