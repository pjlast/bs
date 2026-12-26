class BaseError {
  constructor(msg) {
    this.msg = msg;
  }
}

class HttpError extends BaseError {
  constructor(code, msg) {
    super(msg);
    this.code = code;
  }
}

const err = new HttpError(404, "missing");
if (err.code !== 404) process.exit(2);
