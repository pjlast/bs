// Concept 31: ES2024 built-ins and explicit dynamic boundaries (`JSON.parse`).

// Math & Number
const floored = Math.floor(4.7);
//    ^? number
const maxVal = Math.max(3, 9);
//    ^? number (maxVal >= 9)
const isFin = Number.isFinite(42);
//    ^? boolean
const parsedInt = Number.parseInt("42", 10);
//    ^? number

// String.prototype
const trimmed = "  hello  ".trim();
//    ^? string
const parts = "a,b,c".split(",");
const replaced = "foo-bar-foo".replaceAll("foo", "baz");
//    ^? string
const padded = "7".padStart(3, "0");
//    ^? string
const wellFormed = "ok".toWellFormed();
//    ^? string

// RegExp
const re = /^[a-z]+$/;
const matched = re.test("abc");
//    ^? boolean
const execRes = re.exec("abc");

// Date
const d = new Date("2024-01-01T00:00:00.000Z");
const year = d.getUTCFullYear();
//    ^? number

// URL & URLSearchParams
const url = new URL("https://example.com/search?q=bs&lang=js");
const params = new URLSearchParams(url.search);
const host = url.hostname;
//    ^? string
const qParam = params.get("q");

// TextEncoder & TextDecoder
const enc = new TextEncoder();
const dec = new TextDecoder();
const encoded = enc.encode("hi");
const decoded = dec.decode(encoded);
//    ^? string

// Typed arrays & DataView
const u8 = new Uint8Array([1, 2, 3, 4]);
const sub = u8.subarray(1, 3);
const f32 = new Float32Array([1.5, 2.5]);
const dv = new DataView(u8.buffer);
const firstByte = dv.getUint8(0);
//    ^? number

// structuredClone preserves types polymorphically
const original = { a: 1 };
const cloned = structuredClone(original);

// JSON.stringify & JSON.parse (explicit dynamic boundary + SyntaxError catch)
const serialized = JSON.stringify({ x: 1 });
//    ^? string
let parsedOk = false;
try {
  const data = JSON.parse(serialized);
  //    ^? dynamic
  parsedOk = data.x === 1;
} catch (e) {
  if (e instanceof SyntaxError) {
    parsedOk = false;
  }
}

console.log("math:", floored, maxVal, isFin, parsedInt);
console.log("str:", trimmed, parts.length, replaced, padded, wellFormed);
console.log("regex:", matched, execRes ? execRes[0] : "none");
console.log("date:", year);
console.log("url:", host, qParam);
console.log("utf8:", encoded.length, decoded);
console.log("typed:", sub.length, f32.length, firstByte);
console.log("clone:", cloned.a);
console.log("json:", serialized, parsedOk);
