const { joinDocs } = require("./doc.cjs");

const out = joinDocs(["a", "b"], ", ");
if (out !== "a, b") process.exit(2);
