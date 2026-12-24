// Logical ! and !! across all falsy values
let notFalse = !false;
//  ^? boolean
let notZero = !0;
//  ^? boolean
let notNegZero = !-0;
//  ^? boolean
let notZeroBig = !0n;
//  ^? boolean
let notEmptyStr = !"";
//  ^? boolean
let notNull = !null;
//  ^? boolean
let notUndef = !undefined;
//  ^? boolean
let notNaN = !NaN;
//  ^? boolean

let boolFalse = !!false;
//  ^? boolean
let boolZero = !!0;
//  ^? boolean
let boolNegZero = !!-0;
//  ^? boolean
let boolZeroBig = !!0n;
//  ^? boolean
let boolEmptyStr = !!"";
//  ^? boolean
let boolNull = !!null;
//  ^? boolean
let boolUndef = !!undefined;
//  ^? boolean
let boolNaN = !!NaN;
//  ^? boolean

// Logical ! and !! across truthy values
let notOne = !1;
//  ^? boolean
let notStrZero = !"0";
//  ^? boolean
let notStrFalse = !"false";
//  ^? boolean
let notInf = !Infinity;
//  ^? boolean
let notNegOneBig = !-1n;
//  ^? boolean
let notSym = !Symbol("x");
//  ^? boolean

let boolOne = !!1;
//  ^? boolean
let boolStrZero = !!"0";
//  ^? boolean
let boolStrFalse = !!"false";
//  ^? boolean
let boolInf = !!Infinity;
//  ^? boolean
let boolNegOneBig = !!-1n;
//  ^? boolean
let boolSym = !!Symbol("x");
//  ^? boolean

// Strict equality === and !==
let eqOne = 1 === 1;
//  ^? boolean
let eqOneStr = 1 === "1";
//  ^? boolean
let eqSignedZero = -0 === 0;
//  ^? boolean
let eqNaN = NaN === NaN;
//  ^? boolean
let neqNaN = NaN !== NaN;
//  ^? boolean
let eqNullUndef = null === undefined;
//  ^? boolean
let eqBigNum = 1n === 1;
//  ^? boolean
let eqBigBig = 1n === 1n;
//  ^? boolean

// Loose equality == and !=
let looseNullUndef = null == undefined;
//  ^? boolean
let looseNullZero = null == 0;
//  ^? boolean
let looseUndefZero = undefined == 0;
//  ^? boolean
let looseStrNum = "1" == 1;
//  ^? boolean
let looseZeroFalse = 0 == false;
//  ^? boolean
let looseEmptyZero = "" == 0;
//  ^? boolean
let looseBigNum = 1n == 1;
//  ^? boolean
let looseNaN = NaN == NaN;
//  ^? boolean
let looseNeq = "1" != 1;
//  ^? boolean

// Relational comparisons <, <=, >, >=
let ltNum = 1 < 2;
//  ^? boolean
let lteNum = 2 <= 2;
//  ^? boolean
let gtNum = 3 > 1;
//  ^? boolean
let gteNum = 2 >= 3;
//  ^? boolean
let ltStr = "abc" < "abd";
//  ^? boolean
let ltNaN = NaN < 1;
//  ^? boolean
let gteNaN = NaN >= 1;
//  ^? boolean
let ltBigNum = 1n < 2;
//  ^? boolean

// Value-preserving short-circuit logical operators &&, ||, ??
let a = 0 || 42;
//  ^? 42
let b = 0 ?? 42;
//  ^? 0
let c = null ?? 99;
//  ^? 99
let d = undefined ?? "def";
//  ^? string
let e = 1 && 7;
//  ^? 7
let f = 0 && 7;
//  ^? 0
let chainedNullish = null ?? undefined ?? 123;
//  ^? 123
let chainedAnd = 1 && 2 && 3;
//  ^? 3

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
