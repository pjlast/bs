const raw = undefined;
const maxVal = Math.max(0, raw ?? 0);
if (Number.isNaN(maxVal)) process.exit(2);
