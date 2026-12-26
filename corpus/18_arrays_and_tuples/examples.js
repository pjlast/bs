// Fixed tuple literals and exact indexed reads
const pair = [10, "ok"];
const first = pair[0];
//    ^? number: 10
const second = pair[1];
//    ^? string: "ok"
const oob = pair[5];
//    ^? undefined
const pairLen = pair.length;
//    ^? number (pairLen >= 0)
console.log("tuple:", first, second, oob, pairLen);

// Mutable arrays and .push() growth
const nums = [];
nums.push(1);
nums.push(2);
nums.push(3);
console.log("nums:", nums.length, nums[0], nums[2]);

// Heterogeneous array
const mixed = [1, "two", true];
console.log("mixed:", mixed[0], mixed[1], mixed[2]);

// Array spread
const combined = [...nums, ...[4, 5]];
console.log("spread:", combined.length, combined[4]);

// Core Array.prototype methods
const doubled = nums.map((n) => n * 2);
//    ^? (number(2) | number(4) | number(6))[]
const evens = doubled.filter((n) => n > 2);
//    ^? (number(2) | number(4) | number(6))[]
const sum = nums.reduce((acc, n) => acc + n, 0);
//    ^? number
const found = nums.find((n) => n === 2);
//    ^? number(1) | number(2) | number(3) | undefined
const hasTwo = nums.includes(2);
//    ^? boolean
const someBig = nums.some((n) => n > 2);
//    ^? boolean
const allPos = nums.every((n) => n > 0);
//    ^? boolean
const idx = nums.indexOf(2);
//    ^? number (idx >= -1)
const last = nums.at(-1);
//    ^? number(1) | number(2) | number(3) | undefined
const sliced = nums.slice(1, 3);
//    ^? (number(1) | number(2) | number(3))[]
const joined = nums.join("-");
//    ^? string
const nested = [1, [2, 3]];
const flattened = nested.flat();
//    ^? (number(1) | number(2) | number(3))[]
const flatMapped = [1, 2, 3].flatMap((n) => n > 1 ? [n * 10] : []);
//    ^? (number(20) | number(30))[]
const sumOneArg = [1, 2, 3].reduce((a, b) => a + b);
//    ^? number
const revDigits = [1, 2, 3].reduceRight((acc, n) => acc + String(n), "");
//    ^? string
console.log("methods:", doubled.join(","), evens.join(","), sum, found, hasTwo, someBig, allPos, idx, last, sliced.join(","), joined, flattened.join(","));
console.log("combinators:", flatMapped.join(","), sumOneArg, revDigits);

// Mutating pop/shift/unshift/splice
const queue = [10, 20, 30];
const poppedVal = queue.pop();
//    ^? number(10) | number(20) | number(30) | undefined
const shiftedVal = queue.shift();
//    ^? number(10) | number(20) | number(30) | undefined
const unshiftLen = queue.unshift(5, 6);
//    ^? number
const removed = queue.splice(1, 1, 99);
//    ^? number[]
console.log("mutate:", poppedVal, shiftedVal, unshiftLen, removed.join(","), queue.join(","));

// ES2023/ES2024 copy-by-change methods & concat
const baseArr = [3, 1, 2];
const sortedCopy = baseArr.toSorted((a, b) => a - b);
//    ^? (number(1) | number(2) | number(3))[]
const reversedCopy = baseArr.toReversed();
//    ^? (number(1) | number(2) | number(3))[]
const splicedCopy = baseArr.toSpliced(1, 1, 9);
//    ^? (number(1) | number(2) | number(3) | number(9))[]
const replacedCopy = baseArr.with(0, 8);
//    ^? (number(1) | number(2) | number(3) | number(8))[]
const foundLast = baseArr.findLast((n) => n < 3);
//    ^? number(1) | number(2) | number(3) | undefined
const concatenated = baseArr.concat([4, 5]);
//    ^? (number(1) | number(2) | number(3))[]
console.log("copy:", sortedCopy.join(","), reversedCopy.join(","), splicedCopy.join(","), replacedCopy.join(","), foundLast, concatenated.join(","), baseArr.join(","));

// .GetProp parameter array combinators
function mapAndPop(bag) {
  const mapped = bag.items.map((x) => x + 1);
  const popped = mapped.pop();
  return { mapped, popped };
}
const mpRes = mapAndPop({ items: [10, 20] });
const mpMapped = mpRes.mapped;
//    ^? (number(11) | number(21))[]
const mpPopped = mpRes.popped;
//    ^? number(11) | number(21) | undefined
console.log("getprop:", mpMapped.join(","), mpPopped);

// Closure-captured array unshift/shift stack
const stack = [];
function pushFrame(v) {
  stack.unshift(v);
}
function popFrame() {
  return stack.shift();
}
pushFrame({ id: 7 });
const frame = popFrame();
//    ^? undefined | { id: number(7) }
const frameId = frame ? frame.id : -1;
//    ^? number(-1) | number(7)
console.log("stack:", frameId);

// Array.isArray narrowing
function headOrSelf(val) {
  if (Array.isArray(val)) {
    return val.length;
  }
  return val;
}
const arrRes = headOrSelf([10, 20, 30]);
//    ^? number (arrRes >= 0)
const numRes = headOrSelf(99);
//    ^? number: 99
console.log("isArray:", arrRes, numRes);

// for..of over values
let total = 0;
for (const item of nums) {
  total += item;
}
console.log("for-of:", total);

// for..in over keys
let keys = "";
for (const k in pair) {
  keys += k;
}
console.log("for-in:", keys);
