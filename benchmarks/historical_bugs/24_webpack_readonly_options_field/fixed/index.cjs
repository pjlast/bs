const { CompilerOptions } = require("./config.cjs");

const cfg = new CompilerOptions("development");
if (cfg.mode !== "development") process.exit(2);
