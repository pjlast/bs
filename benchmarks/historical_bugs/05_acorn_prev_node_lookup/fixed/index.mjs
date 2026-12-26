import { getParentNode } from "./ast.mjs";

const parent = getParentNode("Program");
const parentType = parent !== null ? parent.type : "Root";
if (parentType !== "Root") process.exit(2);
