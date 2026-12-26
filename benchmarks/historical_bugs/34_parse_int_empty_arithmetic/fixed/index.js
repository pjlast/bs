/**
 * @param {number} n
 * @returns {number}
 */
function nextIndex(n) {
  return n + 1;
}

const idx = nextIndex(0);
if (idx !== 1) process.exit(2);
