import { Logger } from "./logger.mjs";

const logger = new Logger("app");
const line = logger.log("started");
if (line !== "app:started") process.exit(2);
