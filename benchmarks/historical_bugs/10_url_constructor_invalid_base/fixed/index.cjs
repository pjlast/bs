const { parseEndpoint } = require("./url_util.cjs");

const u = parseEndpoint("not a valid url");
if (u !== null) process.exit(2);
