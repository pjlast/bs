// Concept 09: while, do...while, for, break, continue, labeled loops, for..of on strings.

// while loop
let i = 0;
while (i < 3) {
  i = i + 1;
}
const iAfter = i;
//    ^? 0 | 1 | 2 | 3

// do...while executes at least once even when condition is false
let ran = 0;
do {
  ran = 1;
} while (false);
const ranAfter = ran;
//    ^? 1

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

console.log("while i:", i);
console.log("do-while ran:", ran);
console.log("for sum:", sum);
console.log("outerCount:", outerCount);
console.log("collected:", collected);
