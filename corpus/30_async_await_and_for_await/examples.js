// Concept 30: async function, nested Promise unwrapping, await,
// try/catch over rejections, async function*, and for await...of.

async function answer() {
  return 42;
}

const answerPromise = answer();
//    ^? Promise<number(42)>

// Nested Promise unwrapping: Promise<Promise<number>> -> Promise<number>
async function nested() {
  return Promise.resolve(Promise.resolve(7));
}

const nestedPromise = nested();
//    ^? Promise<number(7)>

// Throwing inside an async function rejects the returned Promise
async function maybeFail(flag) {
  if (flag) {
    throw new RangeError("async failure");
  }
  return 99;
}

async function handleRejection(flag) {
  try {
    const val = await maybeFail(flag);
    return val;
  } catch (e) {
    if (e instanceof RangeError) {
      return -1;
    }
    throw e;
  }
}

// Async generator & for await...of
async function* countAsync() {
  yield 10;
  yield 20;
  yield 30;
}

(async () => {
  const a = await answer();
  //    ^? number: 42
  const n = await nested();
  //    ^? number: 7
  const ok = await handleRejection(false);
  //    ^? number(-1) | number(99)
  const recovered = await handleRejection(true);
  //    ^? number: -1

  let sum = 0;
  for await (const item of countAsync()) {
    sum += item;
  }

  console.log("a:", a);
  console.log("n:", n);
  console.log("ok:", ok);
  console.log("recovered:", recovered);
  console.log("sum:", sum);
})();
