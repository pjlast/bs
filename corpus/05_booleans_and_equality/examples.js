// Logical ! and !! across all falsy values
let notFalse = !false;
//  ^? boolean: true
let notZero = !0;
//  ^? boolean: true
let notNegZero = !-0;
//  ^? boolean: true
let notZeroBig = !0n;
//  ^? boolean
let notEmptyStr = !"";
//  ^? boolean: true
let notNull = !null;
//  ^? boolean: true
let notUndef = !undefined;
//  ^? boolean: true
let notNaN = !NaN;
//  ^? boolean: true

let boolFalse = !!false;
//  ^? boolean: false
let boolZero = !!0;
//  ^? boolean: false
let boolNegZero = !!-0;
//  ^? boolean: false
let boolZeroBig = !!0n;
//  ^? boolean
let boolEmptyStr = !!"";
//  ^? boolean: false
let boolNull = !!null;
//  ^? boolean: false
let boolUndef = !!undefined;
//  ^? boolean: false
let boolNaN = !!NaN;
//  ^? boolean: false

// Logical ! and !! across truthy values
let notOne = !1;
//  ^? boolean: false
let notStrZero = !"0";
//  ^? boolean: false
let notStrFalse = !"false";
//  ^? boolean: false
let notInf = !Infinity;
//  ^? boolean: false
let notNegOneBig = !-1n;
//  ^? boolean
let notSym = !Symbol("x");
//  ^? boolean: false

let boolOne = !!1;
//  ^? boolean: true
let boolStrZero = !!"0";
//  ^? boolean: true
let boolStrFalse = !!"false";
//  ^? boolean: true
let boolInf = !!Infinity;
//  ^? boolean: true
let boolNegOneBig = !!-1n;
//  ^? boolean
let boolSym = !!Symbol("x");
//  ^? boolean: true

// Strict equality === and !==
let eqOne = 1 === 1;
//  ^? boolean: true
let eqOneStr = 1 === "1";
//  ^? boolean: false
let eqSignedZero = -0 === 0;
//  ^? boolean: true
let eqNaN = NaN === NaN;
//  ^? boolean: false
let neqNaN = NaN !== NaN;
//  ^? boolean: true
let eqNullUndef = null === undefined;
//  ^? boolean: false
let eqBigNum = 1n === 1;
//  ^? boolean: false
let eqBigBig = 1n === 1n;
//  ^? boolean

// Loose equality == and !=
let looseNullUndef = null == undefined;
//  ^? boolean: true
let looseNullZero = null == 0;
//  ^? boolean: false
let looseUndefZero = undefined == 0;
//  ^? boolean: false
let looseStrNum = "1" == 1;
//  ^? boolean: true
let looseZeroFalse = 0 == false;
//  ^? boolean: true
let looseEmptyZero = "" == 0;
//  ^? boolean: true
let looseBigNum = 1n == 1;
//  ^? boolean
let looseNaN = NaN == NaN;
//  ^? boolean: false
let looseNeq = "1" != 1;
//  ^? boolean: false

// Relational comparisons <, <=, >, >=
let ltNum = 1 < 2;
//  ^? boolean: true
let lteNum = 2 <= 2;
//  ^? boolean: true
let gtNum = 3 > 1;
//  ^? boolean: true
let gteNum = 2 >= 3;
//  ^? boolean: false
let ltStr = "abc" < "abd";
//  ^? boolean: true
let ltNaN = NaN < 1;
//  ^? boolean: false
let gteNaN = NaN >= 1;
//  ^? boolean: false
let ltBigNum = 1n < 2;
//  ^? boolean

// Value-preserving short-circuit logical operators &&, ||, ??
let a = 0 || 42;
//  ^? number: 42
let b = 0 ?? 42;
//  ^? number: 0
let c = null ?? 99;
//  ^? number: 99
let d = undefined ?? "def";
//  ^? string: "def"
let e = 1 && 7;
//  ^? number: 7
let f = 0 && 7;
//  ^? number: 0
let chainedNullish = null ?? undefined ?? 123;
//  ^? number: 123
let chainedAnd = 1 && 2 && 3;
//  ^? number: 3

// Logical assignment operators ??=, ||=, &&=
let x = null;
x ??= 10;
let y = 0;
y ||= 5;
let z = 1;
z &&= 2;

console.log(notFalse, notZero, notNegZero, notZeroBig, notEmptyStr, notNull, notUndef, notNaN);
console.log(boolFalse, boolZero, boolNegZero, boolZeroBig, boolEmptyStr, boolNull, boolUndef, boolNaN);
console.log(notOne, notStrZero, notStrFalse, notInf, notNegOneBig, notSym);
console.log(boolOne, boolStrZero, boolStrFalse, boolInf, boolNegOneBig, boolSym);
console.log(eqOne, eqOneStr, eqSignedZero, eqNaN, neqNaN, eqNullUndef, eqBigNum, eqBigBig);
console.log(looseNullUndef, looseNullZero, looseUndefZero, looseStrNum, looseZeroFalse, looseEmptyZero, looseBigNum, looseNaN, looseNeq);
console.log(ltNum, lteNum, gtNum, gteNum, ltStr, ltNaN, gteNaN, ltBigNum);
console.log(a, b, c, d, e, f, chainedNullish, chainedAnd);
console.log(x, y, z);
