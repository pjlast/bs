// ES5 constructor function with prototype method.
function Point(x, y) {
  this.x = x;
  this.y = y;
}
Point.prototype.normSq = function () {
  return this.x * this.x + this.y * this.y;
};

const pt = new Point(3, 4);
const px = pt.x;
//    ^? number: 3
const py = pt.y;
//    ^? number: 4
const norm = pt.normSq();
//    ^? number: 25

// Prototype delegation via `Object.create(proto)`.
const baseProto = {
  kind: "widget",
  describe() {
    return this.kind + ":" + this.id;
  },
};
const widget = Object.create(baseProto);
widget.id = 7;
const desc = widget.describe();
//    ^? string

// Constructor returning an explicit object overrides the new instance.
function Factory(v) {
  return { wrapped: v };
}
const f = new Factory(7);
const fw = f.wrapped;
//    ^? number: 7

// Constructor returning a primitive ignores it and returns `this`.
function IgnorePrim(v) {
  this.value = v;
  return 999;
}
const ip = new IgnorePrim(42);
const ipv = ip.value;
//    ^? number: 42

// `instanceof` check against the constructor.
const isPoint = pt instanceof Point;
//    ^? boolean

// `new.target` distinguishes `new` construction from plain calls.
function TrackTarget() {
  this.usedNew = new.target !== undefined;
}
const t = new TrackTarget();
const usedNew = t.usedNew;
//    ^? boolean

console.log("pt:", px, py, norm);
console.log("desc:", desc);
console.log("fw:", fw);
console.log("ipv:", ipv);
console.log("isPoint:", isPoint);
console.log("usedNew:", usedNew);
