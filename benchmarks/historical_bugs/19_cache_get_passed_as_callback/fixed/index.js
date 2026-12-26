"use strict";
class Cache {
  constructor() {
    this.store = { a: 1 };
  }
  get(key) {
    return this.store[key];
  }
}

const cache = new Cache();
const vals = ["a"].map((k) => cache.get(k));
if (vals[0] !== 1) process.exit(2);
