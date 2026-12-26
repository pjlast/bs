function teardown(state) {
  state.client = null;
  return Promise.resolve();
}

async function run() {
  const state = { client: { send(v) { return v; } } };
  if (state.client !== null) {
    await teardown(state);
    if (state.client !== null) {
      state.client.send("ok");
    }
  }
}

run();
