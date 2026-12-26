function closeConn(conn) {
  conn.socket = null;
}

const conn = { socket: { write(msg) { return msg; } } };
if (conn.socket !== null) {
  closeConn(conn);
  if (conn.socket !== null) {
    conn.socket.write("ping");
  }
}
