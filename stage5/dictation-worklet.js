"use strict";
class OdinPcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.count = 0;
    this.offset = 0;
    this.chunk = new ArrayBuffer(4096);
    this.buffer = new DataView(this.chunk);
    this.done = false;
    this.weight = 0;
    this.sum = 0;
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
      // Resample from the audio device's native graph rate rather than requiring
      // the browser to open the device into a forced 16 kHz AudioContext.
      let remaining = 16000;
      while (remaining > 0) {
        const take = Math.min(remaining, sampleRate - this.weight);
        this.weight += take;
        this.sum += x * take;
        remaining -= take;
        if (this.weight >= sampleRate) {
          const sample = this.sum / sampleRate;
          this.weight = 0;
          this.sum = 0;
          this.buffer.setInt16(this.offset++ * 2, Math.round((sample < 0 ? 32768 : 32767) * sample), true);
          if (this.offset === 2048) this.flush();
          if (++this.count === 240000) { this.finish(); return false; }
        }
      }
    }
    return true;
  }
}
registerProcessor("odin-pcm-capture", OdinPcmCapture);
