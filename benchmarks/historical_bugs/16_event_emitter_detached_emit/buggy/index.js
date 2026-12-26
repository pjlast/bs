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
const emit = bus.emit;
emit("ready");
