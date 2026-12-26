import { findRoute } from "./router.mjs";

const match = findRoute("/missing");
const name = match ? match.handler : "not_found";
if (name !== "not_found") process.exit(2);
