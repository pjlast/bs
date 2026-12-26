export function getParentNode(kind) {
  if (kind === "Identifier") {
    return { type: "VariableDeclarator" };
  }
  return null;
}
