import { normalizeHeader } from "./headers.mjs";

const out = normalizeHeader(42);
if (out.length === 0) process.exit(2);
