async function run() {
  const mod = await import("./esm_target.mjs");
  const msg = mod.greet("world");
  //    ^? string
  const ver = mod.version;
  //    ^? number: 2
  console.log(msg, ver);
}

run();
