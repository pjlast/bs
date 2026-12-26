import { HttpTransport } from "./base.mjs";

const t = new HttpTransport();
if (t.send("hello") !== "http:hello") process.exit(2);
