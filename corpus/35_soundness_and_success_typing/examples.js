// 1. Open `unknown` parameter with `param || {}` fallback destructuring (0 Tier-1 errors)
function readOption(providedConfig) {
  const cfg = providedConfig || {};
  const { mode } = cfg;
  return mode;
}

// 2. Opaque `dynamic` boundary (`JSON.parse`)
const parsed = JSON.parse('{"ok":true}');
//    ^? dynamic

// 3. Dynamic Monotonicity: union receiver where one branch succeeds -> 0 hard errors
function maybeRun(target) {
  return target.run();
}
const monResult = maybeRun({ run: () => 42 });
//    ^? number: 42

// 4. Dynamic computed property access produces 0 false Tier-1 errors
function getByKey(obj, key) {
  return obj[key];
}

// 5. Tier-2 warning: discarded pure calls
"  hi  ".trim(); // @warn: pure
[1, 2].map((x) => x * 2); // @warn: pure

// 6. Tier-2 warning: mutating an array while iterating it
const nums = [1, 2];
for (const x of nums) {
  if (x === 1) {
    nums.push(3); // @warn: mutating
  }
}

// 7. Tier-2 warning: unreachable catch block on provably infallible try body
function infallibleTry() {
  try {
    return 1 + 2;
  } catch (e) { // @warn: unreachable
    return 0;
  }
}

// 8. Tier-2 warning: contradictory branch guards & post-return dead code (`unreachable_code`)
function unreachableBranches(untyped, numVal) {
  if (untyped > 5) {
    if (untyped < 5) { // @warn: stateful `valueOf`
      return -1;
    }
  }
  if (typeof numVal === "number" && numVal > 5) {
    if (numVal < 5) { // @warn: condition is always false
      return -2;
    }
  }
  return 1;
}

// 9. Tier-2 warning: potential throw (`may throw`)
function maybeFail(flag) {
  // @throws: RangeError
  if (flag) {
    throw new RangeError("bad flag");
  }
  return "ok";
}

function caller(f) {
  return maybeFail(f);
}

maybeFail(Math.random() < 0); // @warn: may throw

console.log(
  readOption({ mode: "fast" }),
  parsed.ok,
  monResult,
  getByKey({ a: 9 }, "a"),
  nums.length,
  infallibleTry(),
  caller(false),
);
