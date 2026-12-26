class Packet {
  constructor(size) {
    this.size = size;
  }
}

const p = Packet(16);
if (!p) process.exit(2);
