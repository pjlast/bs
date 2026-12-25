// Object destructuring and renaming
const { x, y: renamed } = { x: 1, y: "two" };
const rx = x;
//    ^? 1
const ry = renamed;
//    ^? string
console.log("obj:", rx, ry);

// Default values: undefined triggers default, null does NOT
const { a = 10, b = 20 } = { a: undefined, b: null };
const da = a;
//    ^? 10
const db = b;
//    ^? null
console.log("defaults:", da, db);

// Nested object and array destructuring
const data = {
  user: { id: 7, name: "ada" },
  tags: ["core", "js"],
};
const {
  user: { id },
  tags: [primary],
} = data;
const nid = id;
//    ^? 7
const ntag = primary;
//    ^? string
console.log("nested:", nid, ntag);

// Array destructuring with elisions and rest
const nums = [10, 20, 30, 40];
const [, second] = nums;
const [head, ...tail] = nums;
const sVal = second;
//    ^? 20
const hVal = head;
//    ^? 10
console.log("elide-rest:", sVal, hVal, tail.join(","));

// Variable swap
let p = 1;
let q = 2;
[p, q] = [q, p];
console.log("swap:", p, q);

// Parameter destructuring with defaults
function area({ w = 1, h = 1 } = {}) {
  return w * h;
}
const a1 = area({ w: 3, h: 4 });
//    ^? 12
const a2 = area({ w: 5 });
//    ^? 5
const a3 = area();
//    ^? 1
console.log("area:", a1, a2, a3);
