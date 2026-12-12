"use strict";
(() => {
  const mic = document.getElementById("dictateLocal");
  const draft = document.getElementById("message");
  const note = document.getElementById("dictationStatus");
  const builtin = mic.onclick;
  const maximum = 480000;
  let active;
  function phase(s, next, text) {
    s.phase = next;
    const busy = next !== "off";
    mic.setAttribute("aria-pressed", String(busy));
    const name = next === "listening" ? "Stop dictation" : busy ? "Cancel dictation" : "Dictate locally";
    mic.setAttribute("aria-label", name);
    mic.title = name;
    note.textContent = text;
  }
  function release(s) {
    clearTimeout(s.timer);
    s.stream?.getTracks().forEach(track => track.stop());
    s.node?.disconnect();
    if (s.context && s.context.state !== "closed") s.context.close().catch(() => {});
  }
  function finish(s, message = "") {
    if (s !== active) return;
    active = undefined;
    s.controller.abort();
    release(s);
    s.chunks.length = 0;
    phase(s, "off", message);
  }
  async function transcribe(s) {
    if (s !== active || s.phase === "decoding") return;
    release(s);
    if (s.bytes < 3200) { finish(s, "That recording was too short."); return; }
    if (!s.heard) { finish(s, "No mic signal detected. Check the microphone selected in your browser."); return; }
    phase(s, "decoding", "Transcribing on this device…");
    const pcm = new Uint8Array(s.bytes);
    let pos = 0;
    for (const part of s.chunks) { pcm.set(new Uint8Array(part), pos); pos += part.byteLength; }
    s.chunks.length = 0;
    try {
      const response = await fetch("/api/dictation", {
        method: "POST", signal: s.controller.signal,
        headers: {"Content-Type":"application/octet-stream","X-Odin-Request":"chat"}, body: pcm,
      });
      const data = await response.json();
      if (s !== active) return;
      if (!response.ok) { finish(s, data.error || "Local dictation is unavailable."); return; }
      const transcript = typeof data.transcript === "string" ? data.transcript.trim() : "";
      if (!transcript) { finish(s, "No speech detected."); return; }
      const value = [draft.value.trimEnd(), transcript].filter(Boolean).join(" ");
      if (value.length > draft.maxLength) { finish(s, "The transcript won’t fit in the draft."); return; }
      draft.value = value;
      draft.dispatchEvent(new Event("input", {bubbles:true}));
      finish(s, "Added to draft. Review before sending.");
      draft.focus();
    } catch {
      if (s === active) finish(s, "Local transcription couldn’t finish.");
    } finally { pcm.fill(0); }
  }
  function stop(s) {
    if (s.phase !== "listening") { finish(s, "Dictation canceled."); return; }
    phase(s, "flushing", "Finishing recording…");
    clearTimeout(s.timer);
    s.node.port.postMessage("finish");
    s.timer = setTimeout(() => { if (active === s) finish(s, "Recording couldn’t finish."); }, 1000);
  }
  mic.onclick = async () => {
    if (active) { stop(active); return; }
    // The in-browser fallback has its own Stop toggle; don't strand an active recording.
    if (mic.getAttribute("aria-pressed") === "true") { builtin?.(); return; }
    const s = {phase:"checking", controller:new AbortController(), chunks:[], bytes:0, heard:false};
    active = s;
    phase(s, "checking", "Checking local dictation…");
    try {
      const status = await fetch("/api/dictation", {cache:"no-store", signal:s.controller.signal});
      if (active !== s) return;
      if (!status.ok || !(await status.json()).ready) {
        if (active !== s) return;
        finish(s);
        builtin?.();
        return;
      }
      if (active !== s) return;
      const Audio = window.AudioContext;
      if (!Audio || !window.AudioWorkletNode || !navigator.mediaDevices?.getUserMedia) {
        finish(s, "Microphone capture is unavailable in this browser.");
        return;
      }
      document.getElementById("stopVoice").click();
      phase(s, "permission", "Waiting for microphone permission…");
      const stream = await navigator.mediaDevices.getUserMedia({
        audio:{channelCount:1, echoCancellation:true, noiseSuppression:true},video:false,
      });
      if (active !== s) { stream.getTracks().forEach(track => track.stop()); return; }
      s.stream = stream;
      const context = s.context = new Audio();
      if (!context.audioWorklet || context.sampleRate < 8000 || context.sampleRate > 192000) {
        finish(s, "This browser could not start local audio capture.");
        return;
      }
      await context.audioWorklet.addModule("/dictation-worklet.js");
      if (active !== s) return;
      const node = s.node = new AudioWorkletNode(context, "odin-pcm-capture", {
        numberOfInputs:1, numberOfOutputs:1, outputChannelCount:[1],
      });
      node.port.onmessage = event => {
        if (s !== active) return;
        if (event.data === "done") { transcribe(s); return; }
        const data = event.data;
        if (!(data instanceof ArrayBuffer) || data.byteLength % 2 || s.bytes + data.byteLength > maximum) {
          finish(s, "Recording exceeded the local limit."); return;
        }
        s.bytes += data.byteLength;
        s.chunks.push(data);
        if (!s.heard) {
          const view = new DataView(data);
          let energy = 0;
          for (let i = 0; i < data.byteLength; i += 2) energy += (view.getInt16(i,true) / 32768)**2;
          if (data.byteLength && Math.sqrt(energy / (data.byteLength / 2)) >= .0025) {
            s.heard = true;
            if (s.phase === "listening") note.textContent = "Mic input detected. Click the mic to finish.";
          }
        }
      };
      node.onprocessorerror = () => finish(s, "Microphone capture stopped unexpectedly.");
      context.createMediaStreamSource(stream).connect(node);
      node.connect(context.destination); // worklet never writes input to this silent output
      await context.resume();
      if (active !== s || s.phase === "decoding") return;
      phase(s, "listening", s.heard ? "Mic input detected. Click the mic to finish." : "Listening locally… waiting for mic input.");
      s.timer = setTimeout(() => { if (active === s) stop(s); }, 15500);
    } catch (error) {
      if (s === active) finish(s, ({
        NotAllowedError:"Microphone permission wasn’t granted for this site.",
        NotFoundError:"The browser couldn’t find a microphone.",
        NotReadableError:"The browser couldn’t open the selected microphone.",
        OverconstrainedError:"The selected microphone doesn’t support this capture mode.",
        NotSupportedError:"This browser couldn’t open its audio stream for local capture."
      })[error.name] || "Local dictation couldn’t start.");
    }
  };
  const cancel = () => { if (active) finish(active); };
  window.addEventListener("pagehide", cancel);
  window.addEventListener("odin-session-lock", cancel);
  document.addEventListener("odin-chat-paint", cancel);
  document.getElementById("chatThread").addEventListener("click", event => {
    if (event.target.closest('[data-reply-action="read"]')) cancel();
  }, true);
})();
