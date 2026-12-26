class Defaults {
  constructor() {
    /** @readonly */
    this.timeout = 1000;
  }
}

const defaults = new Defaults();
const effectiveTimeout = defaults.timeout + 4000;
if (effectiveTimeout !== 5000) process.exit(2);
