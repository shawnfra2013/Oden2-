"use strict";
(() => {
  const get = id => document.getElementById(id);
  const player = new Audio();
  const mic = get("dictateLocal");
  const draft = get("message");
  const dictationNotice = get("dictationStatus");
  let active, request, url, recording;
  let generation = 0;
  function stopVoice(message = "") {
    generation++;
    request?.abort();
    request = undefined;
    player.pause();
    player.removeAttribute("src");
    player.load();
    if (url) URL.revokeObjectURL(url);
    url = undefined;
    if (active) {
      active.button.textContent = "Read aloud";
      active.button.setAttribute("aria-pressed", "false");
      active.button.setAttribute("aria-label", "Read response with Heart");
      active.status.textContent = message;
      active = undefined;
    }
  }
  function stopDictation(message = "", keepResult = false) {
    if (!recording) return;
    const state = recording;
    if (keepResult && state.listening) {
      try {
        dictationNotice.textContent = "Finishing dictation…";
        state.engine.stop();
        return;
      } catch {}
    }
    recording = undefined;
    if (state.engine) {
      state.engine.onresult = state.engine.onerror = state.engine.onend = null;
      try { state.engine.abort(); } catch {}
    }
    setMic(false);
    dictationNotice.textContent = message;
  }
  function setMic(on) {
    mic.setAttribute("aria-pressed", String(on));
    mic.setAttribute("aria-label", on ? "Stop dictation" : "Dictate locally");
    mic.title = on ? "Stop dictation" : "Dictate locally";
  }
  function waitForVoice(signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) { reject(new DOMException("Stopped", "AbortError")); return; }
      const abort = () => { clearTimeout(timer); reject(new DOMException("Stopped", "AbortError")); };
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", abort);
        resolve();
      }, 1900);
      signal.addEventListener("abort", abort, {once:true});
    });
  }
  async function requestHeart(text, signal, onBusy) {
    const begin = performance.now();
    while (true) {
      const response = await fetch("/api/read-aloud", {
        method: "POST",
        headers: {"Content-Type": "application/json", "X-Odin-Request": "chat"},
        body: JSON.stringify({text}), signal,
      });
      if (response.ok) return response;
      const problem = await response.json().catch(() => ({}));
      if (response.status !== 409 || problem.code !== "heart_busy") {
        throw new Error(problem.error || "Heart is unavailable.");
      }
      if (performance.now() - begin >= 38000) throw new Error("Heart is still busy. Try again in a moment.");
      onBusy();
      await waitForVoice(signal);
    }
  }
  function clear() {
    stopVoice();
    stopDictation();
    get("latestReplyActions").querySelector(".reply-status").textContent = "";
  }
  get("stopVoice").addEventListener("click", () => stopVoice("Playback stopped."));
  get("readLocal").addEventListener("click", () => { stopVoice(); stopDictation(); }, true);
  ["pagehide", "odin-session-lock"].forEach(event => window.addEventListener(event, clear));
  document.addEventListener("odin-chat-paint", clear);

  function splitReply(reply) {
    const all = Array.from(reply.replace(/\s+/g, " "));
    let rest = all.slice(0, 496).join("").trim();
    const chunks = [];
    while (rest) {
      const limit = chunks.length === 0 ? 48 : 60;
      const points = Array.from(rest);
      if (points.length <= limit) { chunks.push(rest); break; }
      const part = points.slice(0, limit).join("");
      const strong = Math.max(...Array.from(part.matchAll(/[.!?;:]\s/g), m => m.index + 1), 0);
      const word = part.lastIndexOf(" ");
      const cut = strong >= 18 ? strong : word >= 18 ? word : part.length;
      chunks.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trimStart();
    }
    if (all.length > 496) chunks[chunks.length - 1] += "…";
    return {chunks, clipped: all.length > 496};
  }
  function playClip(src, signal, onPlaying) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) { reject(new DOMException("Stopped", "AbortError")); return; }
      const tidy = () => {
        player.removeEventListener("ended", ended);
        player.removeEventListener("error", failed);
        signal.removeEventListener("abort", abort);
      };
      const ended = () => { tidy(); resolve(); };
      const failed = () => { tidy(); reject(new Error("Heart audio didn’t play.")); };
      const abort = () => { tidy(); reject(new DOMException("Stopped", "AbortError")); };
      player.addEventListener("ended", ended, {once:true});
      player.addEventListener("error", failed, {once:true});
      signal.addEventListener("abort", abort, {once:true});
      player.src = src;
      player.play().then(onPlaying, failed);
    });
  }


  get("chatThread").addEventListener("click", async event => {
    const button = event.target.closest("button[data-reply-action]");
    if (!button) return;
    const row = button.closest(".reply-actions");
    const reply = row.previousElementSibling?.textContent.trim();
    const status = row.querySelector(".reply-status");
    if (!reply) return;
    if (button.dataset.replyAction === "copy") {
      try {
        await navigator.clipboard.writeText(reply);
        status.textContent = "Copied.";
      } catch { status.textContent = "Couldn’t copy. You can select the text instead."; }
      return;
    }
    if (active?.button === button) {
      stopVoice("Playback stopped.");
      return;
    }
    stopVoice();
    stopDictation();
    window.speechSynthesis?.cancel();
    const {chunks, clipped} = splitReply(reply);
    const id = generation;
    active = {button, status};
    button.textContent = "Stop";
    button.setAttribute("aria-pressed", "true");
    button.setAttribute("aria-label", "Stop reading response");
    request = new AbortController();
    const signal = request.signal;
    status.textContent = "Preparing the first part with Heart…";
    const prepare = (part, initial) => requestHeart(part, signal, () => {
      if (initial && id === generation) status.textContent = "Finishing earlier audio. This reply will play next…";
    }).then(async res => {
      if (res.headers.get("Content-Type") !== "audio/wav") throw new Error("Heart returned unusable audio.");
      return {audio: await res.blob()};
    }).catch(error => ({error}));
    try {
      let next = prepare(chunks[0], true);
      for (let i = 0; i < chunks.length; i++) {
        const result = await next;
        if (id !== generation) return;
        if (result.error) throw result.error;
        if (i + 1 < chunks.length) next = prepare(chunks[i + 1], false);
        if (url) URL.revokeObjectURL(url);
        url = URL.createObjectURL(result.audio);
        await playClip(url, signal, () => {
          if (id === generation) status.textContent = clipped ?
            "Playing Heart locally (first 496 characters)." : "Playing Heart locally.";
        });
        if (id !== generation) return;
        if (i + 1 < chunks.length) status.textContent = "Preparing the next part…";
      }
      if (id === generation) stopVoice("Playback finished.");
    } catch (error) {
      if (id === generation) stopVoice(error.message || "Heart didn’t play. Retry or choose the browser voice.");
    }
  });

  // Override the shared page tools' legacy mic handler only in the Workstation.
  mic.onclick = async () => {
    if (recording) { stopDictation("Dictation stopped.", true); return; }
    const Engine = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Engine || typeof Engine.available !== "function" || !("processLocally" in Engine.prototype)) {
      dictationNotice.textContent = "This browser doesn’t support verified offline dictation.";
      return;
    }
    stopVoice();
    window.speechSynthesis?.cancel();
    const state = {engine: null, listening: false};
    recording = state;
    setMic(true);
    dictationNotice.textContent = "Checking offline dictation…";
    try {
      const engine = new Engine();
      state.engine = engine;
      engine.lang = navigator.language || "en-US";
      engine.processLocally = true;
      engine.continuous = false;
      engine.interimResults = false;
      const availability = await Engine.available({langs: [engine.lang], processLocally: true});
      if (recording !== state) return;
      if (availability !== "available") {
        stopDictation("An offline speech pack for this language isn’t available.");
        return;
      }
      engine.onresult = event => {
        if (recording !== state) return;
        const transcript = event.results[event.resultIndex || 0]?.[0]?.transcript?.trim();
        if (!transcript) { stopDictation("No speech detected."); return; }
        const value = [draft.value.trimEnd(), transcript].filter(Boolean).join(" ");
        if (value.length > draft.maxLength) { stopDictation("The transcript won’t fit in the draft."); return; }
        draft.value = value;
        draft.dispatchEvent(new Event("input", {bubbles: true}));
        stopDictation("Added to draft. Review before sending.");
        draft.focus();
      };
      engine.onerror = event => {
        if (recording !== state) return;
        stopDictation(event.error === "not-allowed" ? "Microphone permission wasn’t granted." :
          event.error === "no-speech" ? "No speech detected." : "Offline dictation is unavailable.");
      };
      engine.onend = () => {
        if (recording === state) stopDictation("Dictation ended without a transcript.");
      };
      engine.start();
      state.listening = true;
      dictationNotice.textContent = "Listening on this device…";
    } catch {
      if (recording === state) stopDictation("Offline dictation couldn’t start.");
    }
  };
})();
