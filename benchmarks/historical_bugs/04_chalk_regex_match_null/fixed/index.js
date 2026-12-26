function parseTag(input) {
  if (input === "[bold]") {
    return ["[bold]", "bold"];
  }
  return null;
}

const parts = parseTag("plain");
const tag = parts ? parts[1] : "none";
if (tag !== "none") process.exit(2);
