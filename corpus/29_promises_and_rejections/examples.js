// Concept 29: Promise.resolve, new Promise, .then, .catch, .finally,
// Promise.all, rejection rows, and floating promise warnings.

const resolved = Promise.resolve(42);
//    ^? Promise<number(42)>

const incremented = resolved.then(v => v + 1);
//    ^? Promise<number(43)>

const constructed = new Promise((resolve, reject) => {
  resolve(10);
});

const mayReject = new Promise((resolve, reject) => {
  if (Math.random() >= 0) {
    resolve(100);
  } else {
    reject(new RangeError("failed"));
  }
});

// 1-arg .then forwards rejection row
const forwarded = mayReject.then(v => v + 1);

// .catch clears rejection row to never
const recovered = forwarded.catch(err => -1);

// .finally preserves fulfillment value and rejection row
let finalized = false;
const withFinally = recovered.finally(() => {
  finalized = true;
});

// Promise.all combines promises
const all = Promise.all([Promise.resolve(1), Promise.resolve("a")]);

// Assigned rejecting/chained Promises do NOT emit floating_promise warnings
function handledAssignedReject(flag) {
  let p;
  if (flag) {
    p = Promise.reject(new RangeError("bad"));
  } else {
    p = Promise.resolve(7);
  }
  return p.catch(() => 0);
}
const assignedRecovered = handledAssignedReject(true);
//    @no-error

// Unhandled floating rejecting Promise inside an uncalled helper so Node exits 0
function floatingDemo() {
  Promise.reject(new RangeError("unhandled"));
  // @warn: floating Promise
}

Promise.all([resolved, incremented, constructed, withFinally, all, assignedRecovered]).then(results => {
  console.log("resolved:", results[0]);
  console.log("incremented:", results[1]);
  console.log("constructed:", results[2]);
  console.log("withFinally:", results[3]);
  console.log("finalized:", finalized);
  console.log("all len:", results[4].length);
  console.log("assignedRecovered:", results[5]);
});
