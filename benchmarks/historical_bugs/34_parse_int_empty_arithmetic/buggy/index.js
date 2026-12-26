/**
 * @param {number} n
 * @returns {number}
 */
function nextIndex(n) {
  return n + 1;
}

const idx = nextIndex(undefined);
if (Number.isNaN(idx)) process.exit(2);
