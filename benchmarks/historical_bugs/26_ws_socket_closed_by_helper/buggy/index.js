function closeConn(conn) {
  conn.socket = null;
}

const conn = { socket: { write(msg) { return msg; } } };
if (conn.socket !== null) {
  closeConn(conn);
  conn.socket.write("ping");
}
