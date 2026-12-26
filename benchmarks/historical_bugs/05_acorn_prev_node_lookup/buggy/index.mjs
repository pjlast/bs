import { getParentNode } from "./ast.mjs";

const parent = getParentNode("Program");
const parentType = parent.type;
if (!parentType) process.exit(2);
