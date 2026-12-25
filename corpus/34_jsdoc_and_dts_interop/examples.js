import { distance } from "./types.js";

/**
 * @typedef {Object} User
 * @property {string} name
 * @property {number} age
 */

/**
 * @callback UserFormatter
 * @param {User} user
 * @returns {string}
 */

/** @enum {number} */
const Role = {
  GUEST: 1,
  ADMIN: 2,
};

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
 * @template {{ length: number }} T
 * @param {T} value
 * @returns {T}
 */
function passSized(value) {
  return value;
}

/**
 * @param {User} user
 * @param {UserFormatter} fmt
 * @returns {string}
 */
function runFormatter(user, fmt) {
  return fmt(user);
}

/** @type {number} */
const count = 3;
//    ^? number: 3

const raw = JSON.parse("7");
const casted = /** @type {number} */ (raw);
//    ^? number

const label = runFormatter({ name: "Ada", age: 36 }, formatUser);
//    ^? string

const echoed = passSized("hi");
//    ^? string: "hi"

const adminCode = Role.ADMIN;
//    ^? number: 2

const dist = distance({ x: 0, y: 0 }, { x: 3, y: 4 });
//    ^? number

console.log(count, casted, label, echoed, adminCode, dist);
