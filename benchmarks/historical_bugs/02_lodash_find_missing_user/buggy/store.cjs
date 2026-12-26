function getUserById(id) {
  if (id === 1) {
    return { id: 1, email: "Admin@Example.com" };
  }
  return undefined;
}

module.exports = { getUserById };
