// Fixed tuple literals and exact indexed reads
const pair = [10, "ok"];
const first = pair[0];
//    ^? 10
const second = pair[1];
//    ^? string
const oob = pair[5];
//    ^? undefined
const pairLen = pair.length;
//    ^? number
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
const evens = doubled.filter((n) => n > 2);
const sum = nums.reduce((acc, n) => acc + n, 0);
//    ^? number
const found = nums.find((n) => n === 2);
const hasTwo = nums.includes(2);
//    ^? boolean
const someBig = nums.some((n) => n > 2);
//    ^? boolean
const allPos = nums.every((n) => n > 0);
//    ^? boolean
const idx = nums.indexOf(2);
//    ^? number
const last = nums.at(-1);
const sliced = nums.slice(1, 3);
const joined = nums.join("-");
//    ^? string
const nested = [1, [2, 3]];
const flattened = nested.flat();
console.log("methods:", doubled.join(","), evens.join(","), sum, found, hasTwo, someBig, allPos, idx, last, sliced.join(","), joined, flattened.join(","));

// Array.isArray narrowing
function headOrSelf(val) {
  if (Array.isArray(val)) {
    return val.length;
  }
  return val;
}
const arrRes = headOrSelf([10, 20, 30]);
//    ^? number
const numRes = headOrSelf(99);
//    ^? 99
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
