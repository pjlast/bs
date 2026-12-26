export class Logger {
  constructor(prefix) {
    this.prefix = prefix;
  }
  log(msg) {
    return this.prefix + ":" + msg;
  }
}
