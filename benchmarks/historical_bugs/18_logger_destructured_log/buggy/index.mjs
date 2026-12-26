import { Logger } from "./logger.mjs";

const logger = new Logger("app");
const { log } = logger;
const line = log("started");
if (!line) process.exit(2);
