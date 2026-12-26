function findHeader(tag) {
  if (tag === "h1") {
    return { textContent: "Welcome" };
  }
  return null;
}

const header = findHeader("h2");
const title = header !== null ? header.textContent : "Untitled";
if (title !== "Untitled") process.exit(2);
