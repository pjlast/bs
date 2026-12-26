function clearBox(box) {
  box.item = null;
}

const box = { item: { name: "alpha" } };
if (box.item !== null) {
  clearBox(box);
  const name = box.item.name;
  if (!name) process.exit(2);
}
