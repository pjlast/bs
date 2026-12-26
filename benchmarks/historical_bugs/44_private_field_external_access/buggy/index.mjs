import { Token } from "./token.mjs";

const tok = new Token("abc");
const leaked = tok._secret;
if (!leaked) process.exit(2);
