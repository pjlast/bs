// Concept 11: optional chaining (?. / ?.[]), short-circuiting, ?? vs ||, and ??= / ||= / &&=.
const flag = Math.random() > 0.5;

// Optional property read on string | null
let s = flag ? "hello" : null;
const maybeLen = s?.length;
const maybeLenVal = maybeLen;
//    ^? number | undefined

// Direct optional read on null and undefined
const fromNull = (null)?.anything;
const fromNullVal = fromNull;
//    ^? undefined

const fromUndef = (undefined)?.anything;
const fromUndefVal = fromUndef;
//    ^? undefined

// Short-circuiting: index expression is NOT evaluated when base is null
let side = 0;
let n = null;
const skipped = n?.[side = 1];
const skippedVal = skipped;
//    ^? undefined
const sideAfter = side;
//    ^? number: 0

// Nullish coalescing fallback turns number | undefined into number
const safeLen = s?.length ?? 0;
const safeLenVal = safeLen;
//    ^? number

// ?? preserves 0 and "", whereas || treats them as falsy
const zeroNullish = 0 ?? 42;
const zeroNullishVal = zeroNullish;
//    ^? number: 0

const zeroOr = 0 || 42;
const zeroOrVal = zeroOr;
//    ^? number: 42

const emptyNullish = "" ?? "fallback";
const emptyOr = "" || "fallback";

// Logical assignment operators
let a = flag ? null : 10;
a ??= 20;
const aAfter = a;
//    ^? number(10) | number(20)

let b = flag ? 0 : 5;
b ||= 99;
const bAfter = b;
//    ^? number(5) | number(99)

let c = flag ? 0 : 5;
c &&= 1;
const cAfter = c;
//    ^? number(0) | number(1)

console.log("fromNull:", fromNull);
console.log("fromUndef:", fromUndef);
console.log("side after short-circuit:", side);
console.log("zeroNullish:", zeroNullish);
console.log("zeroOr:", zeroOr);
console.log("emptyNullish:", emptyNullish);
console.log("emptyOr:", emptyOr);
console.log("safeLen is number:", typeof safeLen === "number");
console.log("a ok:", a === 10 || a === 20);
console.log("b ok:", b === 5 || b === 99);
console.log("c ok:", c === 0 || c === 1);
