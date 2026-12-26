export function findRoute(path) {
  if (path === "/health") {
    return { path: "/health", handler: "ok" };
  }
  return null;
}
