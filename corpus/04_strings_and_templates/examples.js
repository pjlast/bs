// Single/double quotes, escapes, and Unicode emoji
let single = 'single';
//  ^? string: "single"
let dbl = "double";
//  ^? string: "double"
let escaped = "a\nb\tc\u0041\x42";
//  ^? string: "a\nb\tcAB"
let emoji = "🚀";
//  ^? string: "🚀"

let helloLen = "hello".length;
//  ^? number
let firstChar = "abc"[0];
let emojiLen = emoji.length;

console.log(single, dbl, escaped, emoji, emojiLen, helloLen, firstChar);

// + string concatenation and primitive-to-string coercion
let joined = "hello " + "world";
//  ^? string
let withNum = "count: " + 5;
//  ^? string
let numFirst = 1 + "2";
//  ^? string
let withBool = "flag: " + true;
//  ^? string
let withNull = "empty: " + null;
//  ^? string
let withUndef = "undef: " + undefined;
//  ^? string
let withBig = "big: " + 99n;
//  ^? string

console.log(joined);
console.log(withNum);
console.log(numFirst);
console.log(withBool);
console.log(withNull);
console.log(withUndef);
console.log(withBig);

// Compound +=
let msg = "a";
msg += 1;
let msgAfter = msg;
//  ^? string
console.log(msg);

// Template literals (expression, multi-line, nested)
let tmplSum = `sum=${1 + 2}`;
//  ^? string: "sum=3"
let multi = `line1
line2`;
//  ^? string: "line1\nline2"
let nested = `outer ${`inner ${42}`}`;
//  ^? string: "outer inner 42"

console.log(tmplSum);
console.log(multi);
console.log(nested);
