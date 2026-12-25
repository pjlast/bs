// 32-bit signed integer bitwise ops on number
let bitAnd = 0b1100 & 0b1010;
//  ^? number: 8
let bitOr = 0b1100 | 0b1010;
//  ^? number: 14
let bitXor = 0b1100 ^ 0b1010;
//  ^? number: 6
let bitNot = ~0;
//  ^? number: -1
let shl = 1 << 10;
//  ^? number: 1024
let shr = -8 >> 1;
//  ^? number: -4
let ushr = -1 >>> 0;
//  ^? number: 4294967295
let trunc = 3.9 | 0;
//  ^? number: 3

// Arbitrary-precision BigInt bitwise ops
let bigAnd = 0xffn & 0x0fn;
//  ^? bigint
let bigShl = 1n << 100n;
//  ^? bigint
let bigNot = ~0n;
//  ^? bigint
let bigXor = 5n ^ 3n;
//  ^? bigint
let bigOr = 4n | 1n;
//  ^? bigint
let bigShr = -8n >> 1n;
//  ^? bigint

// Compound bitwise assignments on number
let n = 0b1111;
n &= 0b1010;
n |= 0b0100;
n ^= 0b0011;
n <<= 2;
n >>= 1;
n >>>= 0;

// Compound bitwise assignments on bigint
let b = 0xffn;
b &= 0x3fn;
b |= 0x40n;
b ^= 0x0fn;
b <<= 4n;
b >>= 2n;

console.log(bitAnd, bitOr, bitXor, bitNot, shl, shr, ushr, trunc);
console.log(bigAnd, bigShl, bigNot, bigXor, bigOr, bigShr);
console.log(n);
console.log(b);
