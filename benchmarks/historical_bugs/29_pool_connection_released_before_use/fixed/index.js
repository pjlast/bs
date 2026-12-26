function release(handle) {
  handle.conn = null;
}

const handle = { conn: { query(sql) { return sql; } } };
if (handle.conn !== null) {
  release(handle);
  if (handle.conn !== null) {
    handle.conn.query("SELECT 1");
  }
}
