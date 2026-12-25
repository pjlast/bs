exports.isOddCjs = function isOddCjs(n) {
  if (n === 0) return false;
  return a.isEvenCjs(n - 1);
};

const a = require("./cycle_a.cjs");
