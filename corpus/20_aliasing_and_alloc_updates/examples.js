// 1. Unique local strong update
const o = { v: 1 };
o.v = "now-string";
const cur = o.v;
//    ^? string
console.log("strong:", cur);

// 2. Container escape -> weak update
const item = { v: 1 };
const list = [item];
list[0].v = "aliased";
const aliasedVal = item.v;
//    ^? 1 | string
console.log("weak-container:", aliasedVal);

// 3. Closure escape -> weak update & deferred forward-attached singleton properties
const ns = {};
ns.run = () => ns.config.port;
ns.config = { port: 8080 };
const p = ns.run();
//    ^? 8080
console.log("deferred:", p);

// 4. Single-object property guard narrowing
function runMaybe(flag) {
  const holder = { cb: flag ? (() => 42) : null };
  if (holder.cb !== null) {
    const r = holder.cb();
    //    ^? 42
    return r;
  }
  return 0;
}
const narrowed1 = runMaybe(true);
//    ^? 0 | 42
const narrowed2 = runMaybe(false);
//    ^? 0
console.log("narrow:", narrowed1, narrowed2);
