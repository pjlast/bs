import { readAlias } from "./cli.mjs";

const flag = readAlias({ alias: null });
if (!flag) process.exit(2);
