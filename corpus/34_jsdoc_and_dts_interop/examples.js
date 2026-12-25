import { distance } from "./types.js";

/**
 * @typedef {Object} User
 * @property {string} name
 * @property {number} age
 */

/**
 * Formats a user record for display.
 *
 * @param {User} user - User record to format
 * @returns {string}
 */
function formatUser(user) {
  //                ^? { age: number, name: string }
  return `${user.name} (${user.age})`;
}

/**
 * @template T
 * @param {T} value
 * @returns {T}
 */
function pass(value) {
  return value;
}

/**
 * Stale JSDoc return annotation must not break callers reading actual fields.
 * @returns {{ a: number }}
 */
function makeActual() {
  return { b: 42 };
}

/** @type {number} */
const count = 3;
//    ^? number: 3

const raw = JSON.parse("7");
const casted = /** @type {number} */ (raw);
//    ^? number

const label = formatUser({ name: "Ada", age: 36 });
//    ^? string

const echoed = pass("hi");
//    ^? string: "hi"

const actualB = makeActual().b;
//    ^? number: 42

const dist = distance({ x: 0, y: 0 }, { x: 3, y: 4 });
//    ^? number

console.log(count, casted, label, echoed, actualB, dist);
