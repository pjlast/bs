import { Token } from "./token.mjs";

const tok = new Token("abc");
const label = tok.getLabel();
if (label !== "tok:3") process.exit(2);
