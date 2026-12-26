import { runHook } from "./hooks.mjs";

const out = runHook(() => "my-plugin");
if (out !== "my-plugin") process.exit(2);
