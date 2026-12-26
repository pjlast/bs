import { findRoute } from "./router.mjs";

const match = findRoute("/missing");
const name = match.handler;
if (name !== "ok") process.exit(2);
