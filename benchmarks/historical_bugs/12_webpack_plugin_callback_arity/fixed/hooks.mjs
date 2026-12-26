/**
 * @param {() => string} callback
 * @returns {string}
 */
export function runHook(callback) {
  return callback();
}
