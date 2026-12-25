// Exact numeric literal folding
let sum = 1 + 2;
//  ^? number: 3
let diff = 10 - 3;
//  ^? number: 7
let f = 6;
let prod = f * 7;
//  ^? number: 42
let quot = 15 / 2;
//  ^? number: 7.5
let rem = 17 % 5;
//  ^? number: 2
let pow = 2 ** 10;
//  ^? number: 1024

console.log(sum, diff, prod, quot, rem, pow);

// Unary + and -
let neg = -42;
//  ^? number: -42
let parsedNum = +"123";
//  ^? number: 123
let badParsed = +"hello";
//  ^? number: NaN
let posTrue = +true;
//  ^? number: 1
let posFalse = +false;
//  ^? number: 0
let posNull = +null;
//  ^? number: 0
let negTrue = -true;
//  ^? number: -1

console.log(neg, parsedNum, badParsed, posTrue, posFalse, posNull, negTrue);

// IEEE-754 special arithmetic
let posInf = 1 / 0;
//  ^? number: Infinity
let negInf = -1 / 0;
//  ^? number: -Infinity
let zeroOverZero = 0 / 0;
//  ^? number: NaN
let remZero = 10 % 0;
//  ^? number: NaN
let nanPowZero = NaN ** 0;
//  ^? number: 1
let onePowInf = 1 ** Infinity;
//  ^? number: NaN

console.log(posInf, negInf, zeroOverZero, remZero, nanPowZero, onePowInf);

// Numeric coercions in -, *, /
let subTrue = 10 - true;
//  ^? number: 9
let subNull = 10 - null;
//  ^? number: 10
let subUndef = 10 - undefined;
//  ^? number: NaN
let mulStr = "6" * "7";
//  ^? number: 42
let divStr = "10" / 2;
//  ^? number: 5
let divBadStr = "hello" / 2;
//  ^? number: NaN
let subEmpty = "" - 1;
//  ^? number: -1

console.log(subTrue, subNull, subUndef, mulStr, divStr, divBadStr, subEmpty);

// Compound assignments and ++/--
let acc = 10;
acc += 5;
acc -= 3;
acc *= 2;
let counter = 0;
counter++;
++counter;

console.log(acc, counter);

// BigInt arithmetic
let bSum = 10n + 20n;
//  ^? bigint
let bDiff = 50n - 8n;
//  ^? bigint
let bProd = 6n * 7n;
//  ^? bigint
let bQuot = 10n / 3n;
//  ^? bigint
let bRem = 10n % 3n;
//  ^? bigint
let bPow = 2n ** 64n;
//  ^? bigint
let bNeg = -5n;
let bn = 1n;
bn++;
let bnAfter = bn;
//  ^? bigint

console.log(bSum, bDiff, bProd, bQuot, bRem, bPow, bNeg, bn);
