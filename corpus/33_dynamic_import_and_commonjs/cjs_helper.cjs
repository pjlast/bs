function make(x) {
  return { ok: x };
}

function needObj(x) {
  return x.value;
}

class Counter {
  constructor(start) {
    this.count = start;
  }
  inc() {
    this.count = this.count + 1;
    return this.count;
  }
}

module.exports = { make, needObj, Counter };
