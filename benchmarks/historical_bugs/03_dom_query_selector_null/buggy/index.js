function findHeader(tag) {
  if (tag === "h1") {
    return { textContent: "Welcome" };
  }
  return null;
}

const header = findHeader("h2");
const title = header.textContent;
if (title.length === 0) process.exit(2);
