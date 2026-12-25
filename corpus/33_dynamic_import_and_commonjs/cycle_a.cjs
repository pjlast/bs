exports.isEvenCjs = function isEvenCjs(n) {
  if (n === 0) return true;
  return b.isOddCjs(n - 1);
};

const b = require("./cycle_b.cjs");
