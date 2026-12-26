export class Token {
  constructor(secret) {
    /** @private */
    this._secret = secret;
  }
  getLabel() {
    return "tok:" + this._secret.length;
  }
}
