import { normalizeHeader } from "./headers.mjs";

const out = normalizeHeader("42");
if (out !== "42") process.exit(2);
