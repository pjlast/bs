import { addMetric } from "./stats.mjs";

const item = { count: 5 };
const sum = addMetric(10, item.missing);
if (Number.isNaN(sum)) process.exit(2);
