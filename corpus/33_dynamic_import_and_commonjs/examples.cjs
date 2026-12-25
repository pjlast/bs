const helper = require("./cjs_helper.cjs");

const a = helper.make(1).ok;
//    ^? 1
const b = helper.make("ok").ok;
//    ^? string

const c = new helper.Counter(10);
const next = c.inc();
//    ^? number

const val = helper.needObj({ value: "yes" });
//    ^? string

console.log(a, b, next, val);
