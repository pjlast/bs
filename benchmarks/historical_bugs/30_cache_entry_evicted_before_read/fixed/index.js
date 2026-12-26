function clearBox(box) {
  box.item = null;
}

const box = { item: { name: "alpha" } };
if (box.item !== null) {
  clearBox(box);
  const name = box.item !== null ? box.item.name : "evicted";
  if (name !== "evicted") process.exit(2);
}
