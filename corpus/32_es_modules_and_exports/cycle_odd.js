import { isEven } from "./cycle_even.js";

export function isOdd(n) {
  if (n === 0) return false;
  return isEven(n - 1);
}
