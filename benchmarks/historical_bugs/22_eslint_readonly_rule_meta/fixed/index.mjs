import { meta } from "./meta.mjs";

const copy = { type: "suggestion", base: meta.type };
if (copy.base !== "problem") process.exit(2);
