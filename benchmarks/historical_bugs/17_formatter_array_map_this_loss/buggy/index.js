"use strict";
class Formatter {
  constructor(prefix) {
    this.prefix = prefix;
  }
  format(item) {
    return this.prefix + item;
  }
}

const formatter = new Formatter("> ");
const out = ["a", "b"].map(formatter.format);
if (out.length !== 2) process.exit(2);
