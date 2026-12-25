import double from "./math_lib.js";
import { id, divide, assertDefined, BaseWidget } from "./reexport.js";

// Cross-module polymorphism with call-site isolation
const n = id(42);
//    ^? 42
const s = id("hello");
//    ^? string

// Default export call
const d = double(21);
//    ^? 42

// Cross-module guarded throws pruning (no error, no warning)
const q = divide(10, 2);
//    ^? 5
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
//    ^? string

console.log(n, s, d, q, desc, nm);
