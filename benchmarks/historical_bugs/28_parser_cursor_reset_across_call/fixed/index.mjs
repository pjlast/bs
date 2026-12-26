import { resetContext } from "./cursor.mjs";

const ctx = { current: { value: "token" } };
if (ctx.current !== null) {
  resetContext(ctx);
  const v = ctx.current !== null ? ctx.current.value : "";
  if (v !== "") process.exit(2);
}
