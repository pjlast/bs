function parseEndpoint(raw) {
  return new URL(raw);
}

module.exports = { parseEndpoint };
