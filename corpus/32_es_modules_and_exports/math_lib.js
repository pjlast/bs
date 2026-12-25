export function identity(x) {
  return x;
}

export function divide(a, b) {
  if (b === 0) throw new RangeError("div by zero");
  return a / b;
}

export function assertDefined(x) {
  if (x == null) throw new Error("missing");
}

export class BaseWidget {
  constructor(label) {
    this.label = label;
  }
  tag() {
    return this.label;
  }
}

export class StrictBox {
  constructor(x) {
    this.v = x.len;
  }
}

export function makeFactory(gl) {
  return {
    run() {
      return gl.createBuffer();
    },
  };
}

export default function double(n) {
  return n * 2;
}
