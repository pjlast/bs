/** @abstract */
export class Transport {
  send(data) {
    return data;
  }
}

export class HttpTransport extends Transport {
  send(data) {
    return "http:" + data;
  }
}
