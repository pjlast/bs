function parseTag(input) {
  if (input === "[bold]") {
    return ["[bold]", "bold"];
  }
  return null;
}

const parts = parseTag("plain");
const tag = parts[1];
if (!tag) process.exit(2);
