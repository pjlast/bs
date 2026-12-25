// @case uncaught_custom_error | Error
class AppError extends Error {}

function uncaught_custom_error() {
  throw new AppError("boom");
}

uncaught_custom_error(); // @error: AppError

// @case rethrown_unhandled_variant | TypeError
function throwByKind(kind) {
  if (kind === "type") {
    throw new TypeError("wrong type");
  }
  if (kind === "range") {
    throw new RangeError("wrong range");
  }
  return 1;
}

function handleRangeOnly(kind) {
  try {
    return throwByKind(kind);
  } catch (e) {
    if (e instanceof RangeError) {
      return 0;
    }
    throw e;
  }
}

function rethrown_unhandled_variant() {
  return handleRangeOnly("type");
}

rethrown_unhandled_variant(); // @error: TypeError

// @case uncaught_try_finally_without_catch | Error
function boomThroughFinally() {
  let cleaned = false;
  try {
    throw new Error("boom-finally");
  } finally {
    cleaned = true;
  }
}

function uncaught_try_finally_without_catch() {
  return boomThroughFinally();
}

uncaught_try_finally_without_catch(); // @error: Error

// @case finally_clobbers_let_on_break | TypeError
function finally_clobbers_let_on_break() {
  let fn = () => 1;
  block: {
    try {
      break block;
    } finally {
      fn = null;
    }
  }
  return fn(); // @error: cannot call
}

finally_clobbers_let_on_break();

// @case finally_clobbers_heap_on_break | TypeError
function finally_clobbers_heap_on_break() {
  const o = { fn: () => 1 };
  block: {
    try {
      break block;
    } finally {
      o.fn = null;
    }
  }
  return o.fn(); // @error: cannot call
}

finally_clobbers_heap_on_break();
