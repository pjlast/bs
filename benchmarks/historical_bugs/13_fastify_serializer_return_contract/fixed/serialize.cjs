/**
 * @param {number} code
 * @returns {string}
 */
function formatStatus(code) {
  if (code === 200) {
    return "ok";
  }
  return "unknown";
}

module.exports = { formatStatus };
