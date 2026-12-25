// 1. Unique local strong update
const o = { v: 1 };
o.v = "now-string";
const cur = o.v;
//    ^? string: "now-string"
console.log("strong:", cur);

// 2. Container escape -> weak update
const item = { v: 1 };
const list = [item];
list[0].v = "aliased";
const aliasedVal = item.v;
//    ^? number(1) | string("aliased")
console.log("weak-container:", aliasedVal);

// 3. Closure escape -> weak update & deferred forward-attached singleton properties
const ns = {};
ns.run = () => ns.config.port;
ns.config = { port: 8080 };
const p = ns.run();
//    ^? number: 8080
console.log("deferred:", p);

// 4. Single-object property guard narrowing
function runMaybe(flag) {
  const holder = { cb: flag ? (() => 42) : null };
  if (holder.cb !== null) {
    const r = holder.cb();
    //    ^? number: 42
    return r;
  }
  return 0;
}
const narrowed1 = runMaybe(true);
//    ^? number(0) | number(42)
const narrowed2 = runMaybe(false);
//    ^? number: 0
console.log("narrow:", narrowed1, narrowed2);

// 5. Conditional heap property writes across if / if-else
const condObj = {};
if (Math.random() >= 0) {
  condObj.fn = () => 99;
}
const maybeFn = condObj.fn;
//    ^? undefined | (() => number(99))
const condRes = condObj.fn ? condObj.fn() : 0;
//    ^? number: 0
console.log("cond-write:", condRes);

function maybeAttach(flag) {
  const box = {};
  if (flag) {
    box.cb = () => "ran";
  }
  return box.cb ? box.cb() : "skipped";
}
const attachT = maybeAttach(true);
//    ^? string: "skipped"
const attachF = maybeAttach(false);
//    ^? string: "skipped"
console.log("cond-poly:", attachT, attachF);

// 6. Factory return object dynamic-property isolation
function makeItem(n) {
  return { id: n };
}
const itemA = makeItem(1);
itemA.extra = "only-a";
const extraA = itemA.extra;
//    ^? string: "only-a"
const itemB = makeItem(2);
const extraB = itemB.extra;
//    ^? undefined
console.log("factory-iso:", extraA, extraB);
