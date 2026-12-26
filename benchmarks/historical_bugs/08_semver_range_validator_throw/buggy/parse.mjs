export function validatePort(port) {
  if (port < 1 || port > 65535) {
    throw new RangeError("port out of range");
  }
  return port;
}
