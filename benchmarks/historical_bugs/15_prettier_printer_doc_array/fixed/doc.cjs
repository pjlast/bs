/**
 * @param {string[]} parts
 * @param {string} sep
 * @returns {string}
 */
function joinDocs(parts, sep) {
  return parts.join(sep);
}

module.exports = { joinDocs };
