import { validatePort } from "./parse.mjs";

let port = 8080;
try {
  port = validatePort(99999);
} catch (err) {
  port = 8080;
}
if (port !== 8080) process.exit(2);
