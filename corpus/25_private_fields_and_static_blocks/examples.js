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
  #info = { state: 0 };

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

  attachClose(code) {
    this.#info.closeInfo = { code };
  }

  readClose() {
    return this.#info.closeInfo ? this.#info.closeInfo.code : -1;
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
//    @no-error
a.rotate("beta");
const desc2 = a.describe();
//    @no-error
const beforeInit = a.readCache();
//    @no-error
a.init();
const afterInit = a.readCache();
//    @no-error
const isAcct = Account.hasSecret(a);
//    ^? boolean
const notAcct = Account.hasSecret({});
//    ^? boolean
const total = Account.instanceCount();
//    @no-error
const closeBefore = a.readClose();
//    @no-error
a.attachClose(1000);
const closeAfter = a.readClose();
//    @no-error

console.log("step1:", step1);
console.log("desc1:", desc1);
console.log("desc2:", desc2);
console.log("beforeInit:", beforeInit);
console.log("afterInit:", afterInit);
console.log("isAcct:", isAcct);
console.log("notAcct:", notAcct);
console.log("total:", total);
console.log("closeBefore:", closeBefore);
console.log("closeAfter:", closeAfter);
