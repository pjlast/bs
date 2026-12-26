function parseEndpoint(raw) {
  try {
    return new URL(raw);
  } catch (err) {
    return null;
  }
}

module.exports = { parseEndpoint };
