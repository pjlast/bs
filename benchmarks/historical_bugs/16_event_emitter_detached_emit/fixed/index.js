"use strict";
class Bus {
  constructor() {
    this.handlers = [];
  }
  emit(event) {
    this.handlers.push(event);
  }
}

const bus = new Bus();
bus.emit("ready");
if (bus.handlers.length !== 1) process.exit(2);
