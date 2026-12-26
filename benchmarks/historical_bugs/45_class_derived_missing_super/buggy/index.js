class BaseError {
  constructor(msg) {
    this.msg = msg;
  }
}

class HttpError extends BaseError {
  constructor(code, msg) {
    this.code = code;
    super(msg);
  }
}

const err = new HttpError(404, "missing");
if (err.code !== 404) process.exit(2);
