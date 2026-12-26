import { validatePort } from "./parse.mjs";

const port = validatePort(99999);
if (port <= 0) process.exit(2);
