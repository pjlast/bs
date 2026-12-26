/** @enum {number} */
const HttpStatus = {
  OK: 200,
  NOT_FOUND: 404,
};

const code = HttpStatus.OK;
if (code !== 200) process.exit(2);
