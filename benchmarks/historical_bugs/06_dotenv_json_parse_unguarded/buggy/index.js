function loadConfig(raw) {
  return JSON.parse(raw);
}

const cfg = loadConfig("{invalid");
if (!cfg) process.exit(2);
