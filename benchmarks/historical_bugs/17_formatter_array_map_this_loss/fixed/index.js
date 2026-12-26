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
const out = ["a", "b"].map((item) => formatter.format(item));
if (out[0] !== "> a") process.exit(2);
