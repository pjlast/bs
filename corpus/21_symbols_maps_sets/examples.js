// Symbols, global registry, well-known symbols, symbol-keyed properties
const sym = Symbol("desc");
//    ^? symbol
const shared1 = Symbol.for("shared");
const shared2 = Symbol.for("shared");
const keyName = Symbol.keyFor(shared1);
const iterSym = Symbol.iterator;
const symObj = { [sym]: 123, visible: "yes" };
console.log("sym:", typeof sym, shared1 === shared2, keyName, typeof iterSym, symObj[sym]);

// Map
const map = new Map();
map.set("a", 1);
map.set("b", 2);
const mapHasA = map.has("a");
//    ^? boolean
const mapSize = map.size;
//    ^? number (mapSize >= 0)
const mapVal = map.get("a");
const mapPairs = [];
for (const [k, v] of map) {
  mapPairs.push(`${k}=${v}`);
}
const mapDel = map.delete("b");
//    ^? boolean
console.log("map:", mapHasA, mapSize, mapVal, mapPairs.join(","), mapDel, map.size);

// Set
const set = new Set([1, 2, 2, 3]);
set.add(4);
const setHas2 = set.has(2);
//    ^? boolean
const setSize = set.size;
//    ^? number (setSize >= 0)
const setArr = [...set];
console.log("set:", setHas2, setSize, setArr.join(","));

// WeakMap & WeakSet
const keyObj = { id: 1 };
const wm = new WeakMap();
wm.set(keyObj, "meta");
const ws = new WeakSet();
ws.add(keyObj);
console.log("weak:", wm.has(keyObj), wm.get(keyObj), ws.has(keyObj));

// Object static helpers
const src = { x: 1, y: 2 };
const keys = Object.keys(src);
const values = Object.values(src);
const entries = Object.entries(src);
const rebuilt = Object.fromEntries(entries);
const assigned = Object.assign({}, src, { z: 3 });
const frozen = Object.freeze({ a: 10, b: "ok" });
const frozenA = frozen.a;
//    ^? number: 10
console.log("obj:", keys.join(","), values.join(","), entries.length, rebuilt.x, assigned.z, frozenA);

// Object.groupBy & Map.groupBy
const items = [
  { kind: "a", n: 1 },
  { kind: "b", n: 2 },
  { kind: "a", n: 3 },
];
const objGrouped = Object.groupBy(items, (it) => it.kind);
const mapGrouped = Map.groupBy(items, (it) => it.kind);
console.log("group:", objGrouped.a.length, mapGrouped.get("b").length);
