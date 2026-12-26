function loadConfig(raw) {
  try {
    return JSON.parse(raw);
  } catch (err) {
    return {};
  }
}

const cfg = loadConfig("{invalid");
if (typeof cfg !== "object" || cfg === null) process.exit(2);
