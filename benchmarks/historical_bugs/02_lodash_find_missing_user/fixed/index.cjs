const { getUserById } = require("./store.cjs");

const user = getUserById(99);
const normalized = user ? user.email.toLowerCase() : "";
if (normalized !== "") process.exit(2);
