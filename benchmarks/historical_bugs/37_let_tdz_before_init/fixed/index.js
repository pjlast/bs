function init() {
  let config = { mode: "dev" };
  const mode = config.mode;
  return mode;
}

if (init() !== "dev") process.exit(2);
