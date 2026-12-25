// Private fields, private methods, private getters/setters, static private fields,
// `static { ... }` blocks, and `#secret in other` brand checks.
class Account {
  static #instances = 0;
  static #label;

  static {
    Account.#label = "acct";
  }

  #count = 0;
  #secret;
  #cache = null;

  constructor(secret) {
    this.#secret = secret;
    Account.#instances += 1;
  }

  #bump() {
    this.#count += 1;
    return this.#count;
  }

  get #tag() {
    return Account.#label + ":" + this.#secret;
  }

  set #tag(nextSecret) {
    this.#secret = nextSecret;
  }

  step() {
    return this.#bump();
  }

  describe() {
    return this.#tag;
  }

  rotate(nextSecret) {
    this.#tag = nextSecret;
  }

  init() {
    this.#cache = { ok: 1 };
  }

  readCache() {
    if (this.#cache !== null) {
      return this.#cache.ok;
    }
    return 0;
  }

  static hasSecret(other) {
    return #secret in other;
  }

  static instanceCount() {
    return Account.#instances;
  }
}

const a = new Account("alpha");
const step1 = a.step();
//    ^? number
const desc1 = a.describe();
//    ^? string
a.rotate("beta");
const desc2 = a.describe();
//    ^? string
const beforeInit = a.readCache();
//    ^? number
a.init();
const afterInit = a.readCache();
//    ^? number
const isAcct = Account.hasSecret(a);
//    ^? boolean
const notAcct = Account.hasSecret({});
//    ^? boolean
const total = Account.instanceCount();
//    ^? number

console.log("step1:", step1);
console.log("desc1:", desc1);
console.log("desc2:", desc2);
console.log("beforeInit:", beforeInit);
console.log("afterInit:", afterInit);
console.log("isAcct:", isAcct);
console.log("notAcct:", notAcct);
console.log("total:", total);
