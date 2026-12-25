import { isOdd } from "./cycle_odd.js";

export function isEven(n) {
  if (n === 0) return true;
  return isOdd(n - 1);
}
