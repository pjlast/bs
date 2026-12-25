// Object method reading and mutating `this`.
const counter = {
  count: 0,
  inc() {
    this.count += 1;
    return this.count;
  },
};
const c1 = counter.inc();
//    ^? number
const c2 = counter.inc();
//    ^? number

// Classic `const self = this` aliasing for a nested regular function.
const greeter = {
  prefix: "hi",
  makeFormatter() {
    const self = this;
    return function (name) {
      return self.prefix + " " + name;
    };
  },
};
const fmt = greeter.makeFormatter();
const formatted = fmt("ada");
//    ^? string

// Arrow function inside a method lexically captures outer `this`.
const scaler = {
  factor: 10,
  scale(xs) {
    return xs.map((x) => x * this.factor);
  },
};
const scaled = scaler.scale([1, 2, 3]);
const firstScaled = scaled[0];
//    ^? number(10) | number(20) | number(30)

// Explicit receiver binding via `.call`, `.apply`, and `.bind`.
function readTag(suffix) {
  return this.tag + suffix;
}
const called = readTag.call({ tag: "a" }, "!");
//    ^? string

function addWithBase(a, b) {
  return this.base + a + b;
}
const applied = addWithBase.apply({ base: 10 }, [2, 3]);
//    ^? number: 15

const boundAdd = addWithBase.bind({ base: 100 }, 5);
const boundResult = boundAdd(7);
//    ^? number: 112

console.log("c1:", c1);
console.log("c2:", c2);
console.log("formatted:", formatted);
console.log("scaled:", scaled.join(","));
console.log("called:", called);
console.log("applied:", applied);
console.log("boundResult:", boundResult);
