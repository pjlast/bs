import { addMetric } from "./stats.mjs";

const item = { count: 5 };
const sum = addMetric(10, item.count);
if (sum !== 15) process.exit(2);
