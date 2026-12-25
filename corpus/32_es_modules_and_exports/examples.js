import double from "./math_lib.js";
import { id, divide, assertDefined, BaseWidget } from "./reexport.js";
import { isEven } from "./cycle_even.js";
import { isOdd } from "./cycle_odd.js";

// Cross-module polymorphism with call-site isolation
const n = id(42);
//    ^? number: 42
const s = id("hello");
//    ^? string: "hello"

// Default export call
const d = double(21);
//    ^? number: 42

// Cross-module guarded throws pruning (no error, no warning)
const q = divide(10, 2);
//    ^? number: 5
//    @no-error

// Cross-module class inheritance + super()
class FancyWidget extends BaseWidget {
  constructor(label, size) {
    super(label);
    this.size = size;
  }
  describe() {
    return `${this.tag()}:${this.size}`;
  }
}

const w = new FancyWidget("panel", 3);
const desc = w.describe();
//    ^? string

// Cross-module implicit assertion narrowing
function readName(maybe) {
  assertDefined(maybe);
  return maybe.name;
}
const nm = readName({ name: "bs" });
//    ^? string: "bs"

// Cyclic ESM module pair (SCC fixed-point inference)
const ev = isEven(4);
//    ^? boolean | unknown
const od = isOdd(5);
//    ^? boolean | unknown

console.log(n, s, d, q, desc, nm, ev, od);
