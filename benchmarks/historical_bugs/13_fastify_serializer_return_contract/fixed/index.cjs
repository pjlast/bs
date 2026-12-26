const { formatStatus } = require("./serialize.cjs");

const text = formatStatus(503).toUpperCase();
if (text !== "UNKNOWN") process.exit(2);
