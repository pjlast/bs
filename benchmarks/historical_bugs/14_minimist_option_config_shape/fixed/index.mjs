import { readAlias } from "./cli.mjs";

const flag = readAlias({ alias: null });
if (flag !== "v") process.exit(2);
