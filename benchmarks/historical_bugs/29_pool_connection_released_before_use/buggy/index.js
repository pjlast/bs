function release(handle) {
  handle.conn = null;
}

const handle = { conn: { query(sql) { return sql; } } };
if (handle.conn !== null) {
  release(handle);
  handle.conn.query("SELECT 1");
}
