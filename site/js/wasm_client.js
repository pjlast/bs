// Zero-dependency browser & Node WebAssembly client for `pkg/wasm` (`bs.wasm`).
//
// Manages Blood's freestanding C-ABI slice exports:
//   - `blood_alloc(size: i32, align: i32) -> i32`
//   - `blood_free(ptr: i32, size: i32) -> void`
//   - `bs_wasm_version(out_ptr: i32, out_len: i32) -> i32`
//   - `bs_wasm_analyze(in_ptr: i32, in_len: i32, out_ptr: i32, out_len: i32) -> i32`
//
// Re-creates `Uint8Array(memory.buffer, ...)` views after every Wasm call because
// `memory.grow` detaches prior `ArrayBuffer` views.

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class BsWasmClient {
  constructor(instance) {
    this.instance = instance;
    this.exports = instance.exports;
    if (typeof this.exports.__wasm_call_ctors === "function") {
      this.exports.__wasm_call_ctors();
    }
    this.outCap = 262144; // 256 KiB persistent output buffer (grows on demand)
    this.outPtr = this.exports.blood_alloc(this.outCap, 1);
    this.version = this.readVersion();
  }

  static async load(wasmUrlOrBytes) {
    let instance;
    if (
      wasmUrlOrBytes instanceof Uint8Array ||
      wasmUrlOrBytes instanceof ArrayBuffer
    ) {
      const res = await WebAssembly.instantiate(wasmUrlOrBytes, {});
      instance = res.instance;
    } else {
      const resp = await fetch(wasmUrlOrBytes);
      if (!resp.ok) {
        throw new Error(`Failed to fetch ${wasmUrlOrBytes}: HTTP ${resp.status}`);
      }
      if (typeof WebAssembly.instantiateStreaming === "function") {
        try {
          const cloned = resp.clone();
          const res = await WebAssembly.instantiateStreaming(resp, {});
          instance = res.instance;
        } catch (_streamingErr) {
          const buf = await resp.arrayBuffer().catch(() => null);
          if (!buf) {
            const retry = await fetch(wasmUrlOrBytes);
            const retryBuf = await retry.arrayBuffer();
            const res = await WebAssembly.instantiate(retryBuf, {});
            instance = res.instance;
          } else {
            const res = await WebAssembly.instantiate(buf, {});
            instance = res.instance;
          }
        }
      } else {
        const buf = await resp.arrayBuffer();
        const res = await WebAssembly.instantiate(buf, {});
        instance = res.instance;
      }
    }
    return new BsWasmClient(instance);
  }

  readVersion() {
    const cap = 128;
    const ptr = this.exports.blood_alloc(cap, 1);
    try {
      const need = this.exports.bs_wasm_version(ptr, cap) >>> 0;
      const len = Math.min(need, cap);
      return decoder.decode(new Uint8Array(this.exports.memory.buffer, ptr, len));
    } finally {
      this.exports.blood_free(ptr, cap);
    }
  }

  ensureOutCapacity(minBytes) {
    if (minBytes <= this.outCap) return;
    this.exports.blood_free(this.outPtr, this.outCap);
    let nextCap = this.outCap;
    while (nextCap < minBytes) {
      nextCap *= 2;
    }
    this.outCap = nextCap;
    this.outPtr = this.exports.blood_alloc(this.outCap, 1);
  }

  analyze(request) {
    const jsonIn = JSON.stringify(request);
    const inBytes = encoder.encode(jsonIn);
    const inLen = Math.max(1, inBytes.length);
    const inPtr = this.exports.blood_alloc(inLen, 1);
    new Uint8Array(this.exports.memory.buffer, inPtr, inBytes.length).set(inBytes);

    const t0 = performance.now();
    let jsonOut = "";
    try {
      let need =
        this.exports.bs_wasm_analyze(
          inPtr,
          inBytes.length,
          this.outPtr,
          this.outCap
        ) >>> 0;
      if (need > this.outCap) {
        this.ensureOutCapacity(need);
        need =
          this.exports.bs_wasm_analyze(
            inPtr,
            inBytes.length,
            this.outPtr,
            this.outCap
          ) >>> 0;
      }
      jsonOut = decoder.decode(
        new Uint8Array(this.exports.memory.buffer, this.outPtr, need)
      );
    } finally {
      this.exports.blood_free(inPtr, inLen);
    }
    const elapsedMs = performance.now() - t0;
    const response = JSON.parse(jsonOut);
    return { response, elapsedMs };
  }
}
