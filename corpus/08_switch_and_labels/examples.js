// Concept 08: switch strict === matching, fallthrough, default, break, labeled blocks.
const unknownBool = Math.random() > 0.5;

// Strict === matching: string "1" does NOT match numeric case 1
let raw = "1";
let strictMatch = "unmatched";
switch (raw) {
  case 1:
    strictMatch = "number one";
    break;
  case "1":
    strictMatch = "string one";
    break;
  default:
    strictMatch = "other";
    break;
}
const strictMatchAfter = strictMatch;
//    ^? string: "string one"

// Fallthrough cases grouped together
let day = 2;
let kind = "unknown";
switch (day) {
  case 1:
  case 2:
  case 3:
    kind = "early";
    break;
  case 4:
  case 5:
    kind = "late";
    break;
  default:
    kind = "weekend";
    break;
}
const kindAfter = kind;
//    ^? string: "early"

// Flow-sensitive split assignment across switch arms
let code = unknownBool ? 200 : 404;
let label;
switch (code) {
  case 200:
    label = 1;
    break;
  case 404:
    label = 2;
    break;
  default:
    label = 3;
    break;
}
const labelAfter = label;
//    ^? number(1) | number(2) | number(3)

// Labeled block with early break
let exited = 0;
outer: {
  exited = 1;
  break outer;
  exited = 2;
}
const exitedAfter = exited;
//    ^? number: 1

// Guarded labeled block break where call-site argument proves initialization runs
function safeLabeledInit(x) {
  const o = {};
  block: {
    if (x === 1) break block;
    o.fn = () => 10;
  }
  return o.fn();
}
const safeLabeled = safeLabeledInit(2);
//    ^? number: 10
//    @no-error

// Switch with default + guarded early break inside a case
function checkSwitchEarlyBreak(tag, x) {
  const o = {};
  switch (tag) {
    case "a":
      if (x === 1) break;
      o.fn = () => 11;
      break;
    default:
      o.fn = () => 22;
      break;
  }
  return o.fn();
}
const switchEarlyA2 = checkSwitchEarlyBreak("a", 2);
//    ^? number: 11
//    @no-error
const switchEarlyB1 = checkSwitchEarlyBreak("b", 1);
//    ^? number: 22
//    @no-error

console.log("strictMatch:", strictMatch);
console.log("kind:", kind);
console.log("label ok:", label === 1 || label === 2 || label === 3);
console.log("exited:", exited);
console.log("safeLabeled:", safeLabeled);
console.log("switchEarlyA2:", switchEarlyA2);
console.log("switchEarlyB1:", switchEarlyB1);
