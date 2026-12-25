// Basic object literal
const point = { x: 1, y: "hi" };
const px = point.x;
//    ^? number: 1
const py = point.y;
//    ^? string: "hi"
console.log("point:", px, py);

// Shorthand properties
const a = 42;
const b = true;
const shortObj = { a, b };
const sa = shortObj.a;
//    ^? number: 42
const sb = shortObj.b;
//    ^? boolean: true
console.log("short:", sa, sb);

// String and numeric keys
const keyed = { "k-1": 10, 0: "zero" };
const kStr = keyed["k-1"];
//    ^? number: 10
const kNum = keyed[0];
//    ^? string: "zero"
console.log("keyed:", kStr, kNum);

// Computed property key (opens object)
const dyn = { ["k" + 1]: 10, fixed: 2 };
const dynFixed = dyn.fixed;
//    ^? number: 2
console.log("computed:", dyn.k1, dynFixed);

// Object spread
const base = { x: 1, y: 2 };
const ext = { ...base, z: true };
const extX = ext.x;
//    ^? number: 1
const extZ = ext.z;
//    ^? boolean: true
console.log("spread:", extX, ext.y, extZ);

// Stepwise local builder strong updates
const box = {};
box.width = 10;
box.height = 20;
const snap = box;
//    ^? { height: number(20), width: number(10) }
console.log("box:", snap.width, snap.height);

// Reading a missing property on a closed object yields undefined without crashing
const empty = {};
const m = empty.missing;
//    ^? undefined
console.log("missing:", m);

// "in" narrowing
function readTag(unknownObj) {
  if ("tag" in unknownObj) {
    return unknownObj.tag;
  }
  return "none";
}
const tagA = readTag({ tag: "alpha" });
//    ^? string: "alpha"
const tagB = readTag({ other: 1 });
//    ^? string: "none"
console.log("in:", tagA, tagB);

// Optional chaining on objects
function getAge(user) {
  return user?.profile?.age;
}
const age1 = getAge({ profile: { age: 30 } });
//    ^? number(30) | undefined
const age2 = getAge(null);
//    ^? undefined
console.log("age:", age1, age2);

// Correlated lookup-table dispatch
const handlers = {
  inc: (n) => n + 1,
  neg: (n) => -n,
};
function dispatch(msg) {
  return handlers[msg.kind](msg.val);
}
const d1 = dispatch({ kind: "inc", val: 5 });
//    ^? number: 6
const d2 = dispatch({ kind: "neg", val: 5 });
//    ^? number: -5
console.log("dispatch:", d1, d2);
