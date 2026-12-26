const covered = 0;
const total = 0;
const ratio = total === 0 ? 1 : covered / total;
if (Number.isNaN(ratio) || ratio !== 1) process.exit(2);
