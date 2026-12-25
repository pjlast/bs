async function run() {
  const mod = await import("./esm_target.mjs");
  const msg = mod.greet("world");
  //    ^? string
  const ver = mod.version;
  //    ^? 2
  console.log(msg, ver);
}

run();
