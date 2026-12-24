let a = 1;
//  ^? 1
let negZero = -0;
let floatVal = 3.14;
//  ^? 3.14
let inf = Infinity;
//  ^? Infinity
let nanVal = NaN;
//  ^? NaN
let big = 1n;
//  ^? bigint
let emptyStr = "";
//  ^? string
let greeting = "hello";
//  ^? string
let t = true;
//  ^? boolean
let f = false;
//  ^? boolean
let u = undefined;
//  ^? undefined
let n = null;
//  ^? null
let sym = Symbol("tag");
//  ^? symbol

console.log(typeof a, a);
console.log(typeof negZero, negZero);
console.log(typeof floatVal, floatVal);
console.log(typeof inf, inf);
console.log(typeof nanVal, nanVal);
console.log(typeof big, big);
console.log(typeof emptyStr, emptyStr);
console.log(typeof greeting, greeting);
console.log(typeof t, t);
console.log(typeof f, f);
console.log(typeof u, u);
console.log(typeof n, n);
console.log(typeof sym, sym);
