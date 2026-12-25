/**
 * @typedef {Object} User
 * @property {string} name
 * @property {number} age
 */

// 1. @returns mismatch and missing return statement
/**
 * @param {number} x
 * @returns {number}
 */
function wrongReturn(x) {
  return String(x); // @error: JSDoc `@returns {number}` contract violation
}

/**
 * @param {number} x
 * @returns {number}
 */
function missingReturn(x) { // @error: has no `return` statement
  if (x > 5) {
    x = x * 2;
  }
}

// 2. @type & @readonly contract violations
/** @type {string} */
const badCount = 42; // @error: JSDoc `@type {string}`

/**
 * @readonly
 * @type {number}
 */
let maxLimit = 10;
function mutateReadonly() {
  maxLimit = 20; // @error: `@readonly`
}

// 3. @implements & @private class contract violations
/**
 * @typedef {Object} Serializable
 * @property {() => string} serialize
 */
/** @implements {Serializable} */
class BrokenRecord { // @error: does not satisfy JSDoc `@implements
  serialize() {
    return 404;
  }
}

class Vault {
  /** @private */
  token = "secret";
}
function leakToken() {
  const v = new Vault();
  return v.token; // @error: `@private`
}

// 4. @param contract violation (static error in bs + runtime TypeError in V8)
/**
 * @param {User} user
 * @returns {string}
 */
function upperName(user) {
  return user.name.toUpperCase();
}

// @case bad_jsdoc_arg | TypeError
function bad_jsdoc_arg() {
  upperName(null); // @error: JSDoc `@param` `user` contract violation
}
bad_jsdoc_arg();
