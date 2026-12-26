// Custom iterable object implementing `[Symbol.iterator]`.
const range = {
  from: 1,
  to: 3,
  [Symbol.iterator]() {
    let cur = this.from;
    const end = this.to;
    return {
      next() {
        if (cur <= end) {
          const val = cur;
          cur += 1;
          return { value: val, done: false };
        }
        return { value: undefined, done: true };
      },
    };
  },
};
const rangeArr = [...range];
const rangeFirst = rangeArr[0];
//    ^? number

// Basic generator function with `yield` and early `return`.
function* countUp() {
  yield 10;
  yield 20;
  return 99;
}
const it = countUp();
const step1 = it.next();
const s1Value = step1.value;
//    ^? number(10) | number(20) | number(99)
const s1Done = step1.done;
//    ^? boolean
const step2 = it.next();
const s2Value = step2.value;
//    ^? number(10) | number(20) | number(99)
const step3 = it.next();
const s3Value = step3.value;
//    ^? number(10) | number(20) | number(99)
const s3Done = step3.done;
//    ^? boolean

// `yield*` delegation to arrays and other generators.
function* inner() {
  yield "a";
  yield "b";
}
function* combined() {
  yield* [1, 2];
  yield* inner();
}
const spreadVals = [...combined()];
const spreadLen = spreadVals.length;
//    ^? number (spreadLen >= 0)

// Consuming a generator with `for..of`.
function* nums() {
  yield 3;
  yield 4;
  yield 5;
}
let total = 0;
for (const v of nums()) {
  total += v;
}
const sum = total;
//    ^? number

console.log("range:", rangeArr.join(","));
console.log("step1:", s1Value, s1Done);
console.log("step2:", s2Value);
console.log("step3:", s3Done);
console.log("combined:", spreadVals.join(","));
console.log("sum:", sum);
