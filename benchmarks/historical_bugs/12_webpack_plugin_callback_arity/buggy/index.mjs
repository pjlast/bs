import { runHook } from "./hooks.mjs";

const out = runHook({ name: "my-plugin" });
if (!out) process.exit(2);
