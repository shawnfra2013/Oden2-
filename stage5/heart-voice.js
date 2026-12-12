"use strict";
(() => {
  const get = (id) => document.getElementById(id);
  const status = get("localToolsStatus");
  const player = new Audio();
  let request, url;
  let generation = 0;
  function stop() {
    generation++;
    request?.abort();
    request = undefined;
    player.pause();
    player.removeAttribute("src");
    player.load();
    if (url) URL.revokeObjectURL(url);
    url = undefined;
  }
  get("stopVoice").addEventListener("click", stop);
  get("readLocal").addEventListener("click", stop, true);
  get("dictateLocal").addEventListener("click", stop, true);
  window.addEventListener("pagehide", stop);
  window.addEventListener("odin-session-lock", stop);
  player.addEventListener("ended", () => {
    stop();
    status.textContent = "Heart playback finished.";
  });
  get("heartRead").addEventListener("click", async () => {
    stop();
    window.speechSynthesis?.cancel();
    const reply = get("answer").textContent.trim();
    if (!reply) {
      status.textContent = "Send a question first.";
      return;
    }
    const points = Array.from(reply.replace(/\s+/g, " "));
    const excerpt = points.slice(0, 496).join("");
    const clipped = points.length > 496;
    const id = generation;
    request = new AbortController();
    status.textContent = "Preparing Heart locally…";
    try {
      const response = await fetch("/api/read-aloud", {
        method: "POST",
        headers: {"Content-Type": "application/json", "X-Odin-Request": "chat"},
        body: JSON.stringify({text: clipped ? excerpt.trimEnd() + "…" : excerpt}),
        signal: request.signal,
      });
      if (id !== generation) return;
      if (!response.ok) {
        const problem = await response.json().catch(() => ({}));
        if (id === generation) status.textContent = problem.error || "Heart is unavailable.";
        return;
      }
      if (response.headers.get("Content-Type") !== "audio/wav") throw new Error("bad audio");
      const audio = await response.blob();
      if (id !== generation) return;
      url = URL.createObjectURL(audio);
      player.src = url;
      await player.play();
      if (id === generation) status.textContent = clipped ?
        "Playing the first part of the reply with Heart." : "Playing Heart locally.";
    } catch {
      if (id === generation) {
        stop();
        status.textContent = "Heart didn’t play. You can retry or choose the browser voice.";
      }
    }
  });
})();
