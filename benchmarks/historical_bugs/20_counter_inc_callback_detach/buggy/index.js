"use strict";
class Counter {
  constructor() {
    this.value = 0;
  }
  inc() {
    this.value = this.value + 1;
    return this.value;
  }
}

const counter = new Counter();
const inc = counter.inc;
const n = inc();
if (n !== 1) process.exit(2);
