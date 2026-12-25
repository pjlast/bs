// Concept 27: throw, built-in & custom Error subclasses, try/catch/finally,
// instanceof catch narrowing & re-throw subtraction, optional catch binding,
// and unreachable catch warnings.

class AppError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "AppError";
    this.code = code;
  }
}

// Built-in Error subclasses
function makeBuiltinError(kind) {
  if (kind === "type") return new TypeError("bad type");
  if (kind === "range") return new RangeError("out of range");
  if (kind === "syntax") return new SyntaxError("bad syntax");
  if (kind === "ref") return new ReferenceError("missing ref");
  if (kind === "uri") return new URIError("bad uri");
  return new Error("generic");
}

const rangeErr = makeBuiltinError("range");
const isRange = rangeErr instanceof RangeError;
//    ^? boolean
const isBaseError = rangeErr instanceof Error;
//    ^? boolean

// Throwing and catching a custom Error subclass
function loadConfig(valid) {
  if (!valid) {
    throw new AppError("invalid config", 400);
  }
  return "ok";
}

let configStatus = "";
try {
  configStatus = loadConfig(false);
} catch (e) {
  if (e instanceof AppError) {
    configStatus = e.name + ":" + e.code;
  } else {
    configStatus = "other";
  }
}

// try / catch (e) with instanceof narrowing & re-throw subtraction
function risky(kind) {
  if (kind === "range") {
    throw new RangeError("bad range");
  }
  if (kind === "type") {
    throw new TypeError("bad type");
  }
  return 42;
}

function recoverRangeOnly(kind) {
  try {
    return risky(kind);
  } catch (e) {
    if (e instanceof RangeError) {
      return -1;
    } else {
      throw e;
    }
  }
}

const recovered = recoverRangeOnly("range");
//    ^? number: -1
//    @no-error

// Optional catch binding (ES2019)
let fallbackHit = false;
try {
  throw new SyntaxError("unexpected token");
} catch {
  fallbackHit = true;
}

// try / finally cleanup & flow-sensitive state
let closed = false;
function withCleanup(fail) {
  let result = 0;
  try {
    if (fail) {
      throw new URIError("malformed");
    }
    result = 7;
  } catch (e) {
    if (e instanceof URIError) {
      result = -7;
    }
  } finally {
    closed = true;
  }
  return result;
}

const cleaned = withCleanup(true);
//    ^? number: -7
const closedAfter = closed;
//    ^? boolean: true

// Provably infallible try body triggers unreachable_catch warning
let safeSum = 0;
try {
  const x = 1 + 2;
  safeSum = x;
} catch (e) {
  // @warn: unreachable
  safeSum = -1;
}
const safeSumAfter = safeSum;
//    ^? number: 3

// try ... finally where finally abruptly returns, rescuing the pending throw
function rescuedByFinally() {
  try {
    throw new Error("suppressed");
  } finally {
    return 42;
  }
}
const rescuedVal = rescuedByFinally();
//    ^? number: 42
//    @no-error

// finally runs during `break` out of an enclosing labeled block, initializing state before exit
function finallyInitsOnBreak() {
  const o = {};
  block: {
    try {
      break block;
    } finally {
      o.fn = () => 64;
    }
  }
  return o.fn();
}
const finallyBreakVal = finallyInitsOnBreak();
//    ^? number: 64
//    @no-error

console.log("range is RangeError:", isRange);
console.log("range is Error:", isBaseError);
console.log("configStatus:", configStatus);
console.log("recovered:", recovered);
console.log("fallbackHit:", fallbackHit);
console.log("cleaned:", cleaned);
console.log("closed:", closedAfter);
console.log("safeSum:", safeSumAfter);
console.log("rescuedVal:", rescuedVal);
console.log("finallyBreakVal:", finallyBreakVal);
