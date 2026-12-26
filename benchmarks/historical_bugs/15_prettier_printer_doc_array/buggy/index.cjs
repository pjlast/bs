const { joinDocs } = require("./doc.cjs");

const out = joinDocs(123, ", ");
if (!out) process.exit(2);
