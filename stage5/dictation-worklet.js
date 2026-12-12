"use strict";
class OdinPcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.count = 0;
    this.offset = 0;
    this.chunk = new ArrayBuffer(4096);
    this.buffer = new DataView(this.chunk);
    this.done = false;
    this.port.onmessage = event => {
      if (event.data === "finish") this.finish();
    };
  }
  flush() {
    if (!this.offset) return;
    const raw = this.chunk.slice(0, this.offset * 2);
    this.port.postMessage(raw, [raw]);
    this.offset = 0;
  }
  finish() {
    if (this.done) return;
    this.done = true;
    this.flush();
    this.port.postMessage("done");
  }
  process(inputs) {
    if (this.done) return false;
    const channels = inputs[0];
    if (!channels?.length) return true;
    for (let i = 0; i < channels[0].length; i++) {
      let x = 0;
      for (const channel of channels) x += channel[i] || 0;
      x = Math.max(-1, Math.min(1, x / channels.length));
      this.buffer.setInt16(this.offset++ * 2, Math.round((x < 0 ? 32768 : 32767) * x), true);
      if (this.offset === 2048) this.flush();
      if (++this.count === 240000) { this.finish(); return false; }
    }
    return true;
  }
}
registerProcessor("odin-pcm-capture", OdinPcmCapture);
