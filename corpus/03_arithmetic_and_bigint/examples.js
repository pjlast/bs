// Exact numeric literal folding
let sum = 1 + 2;
//  ^? 3
let diff = 10 - 3;
//  ^? 7
let f = 6;
let prod = f * 7;
//  ^? 42
let quot = 15 / 2;
//  ^? 7.5
let rem = 17 % 5;
//  ^? 2
let pow = 2 ** 10;
//  ^? 1024

console.log(sum, diff, prod, quot, rem, pow);

// Unary + and -
let neg = -42;
//  ^? -42
let parsedNum = +"123";
//  ^? 123
let badParsed = +"hello";
//  ^? NaN
let posTrue = +true;
//  ^? 1
let posFalse = +false;
//  ^? 0
let posNull = +null;
//  ^? 0
let negTrue = -true;
//  ^? -1

console.log(neg, parsedNum, badParsed, posTrue, posFalse, posNull, negTrue);

// IEEE-754 special arithmetic
let posInf = 1 / 0;
//  ^? Infinity
let negInf = -1 / 0;
//  ^? -Infinity
let zeroOverZero = 0 / 0;
//  ^? NaN
let remZero = 10 % 0;
//  ^? NaN
let nanPowZero = NaN ** 0;
//  ^? 1
let onePowInf = 1 ** Infinity;
//  ^? NaN

console.log(posInf, negInf, zeroOverZero, remZero, nanPowZero, onePowInf);

// Numeric coercions in -, *, /
let subTrue = 10 - true;
//  ^? 9
let subNull = 10 - null;
//  ^? 10
let subUndef = 10 - undefined;
//  ^? NaN
let mulStr = "6" * "7";
//  ^? 42
let divStr = "10" / 2;
//  ^? 5
let divBadStr = "hello" / 2;
//  ^? NaN
let subEmpty = "" - 1;
//  ^? -1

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
