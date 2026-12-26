class Packet {
  constructor(size) {
    this.size = size;
  }
}

const p = new Packet(16);
if (p.size !== 16) process.exit(2);
