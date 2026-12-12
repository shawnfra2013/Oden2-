# Odin local read-aloud: Kokoro Heart

The Workstation's **Read aloud with Heart** button is separate from the
browser voice and from microphone dictation. It converts up to the first 496
characters of a reply to sound on this computer. Nothing is uploaded; no
provider fallback, subscription, new listener or automatic playback.
**Stop voice** interrupts browser playback or discards a pending response;
a local synthesis already started can finish within its fixed timeout.
Text chat is independent of the voice runner.

On longer answers the Workstation prepares a short first clip and plays it while
at most one next clip is prepared. Stop cancels playback and further browser
requests. The local model is loaded only on demand and reused for 45 seconds
after the last completed synthesis. Idle expiry, timeout, a failed worker, or
application shutdown releases the worker; there is no always-on voice service,
extra port, or stored reply audio. A new request after idle expiry is cold again.

## Runtime

Opt in through the trusted Workstation launch environment only:
`ODIN_HEART_PYTHON` points to the absolute path of the dedicated local Python
interpreter configured with sherpa-onnx **1.13.6**; `ODIN_HEART_MODEL` points
to the verified `kokoro-int8-multi-lang-v1_0` directory. Keep dependencies and
model files outside Git. The [upstream Kokoro reference](https://k2-fsa.github.io/sherpa/onnx/tts/pretrained_models/kokoro.html)
maps speaker 3 to Heart in v1.0; never assume the same mapping for other
versions. The public model archive has SHA-256
`72c347230107ef8a31098ec4d468a605244beef5f1ed00db97efa13518800653`.
Use local, operator-controlled paths. Verify packs before extracting or
executing them; do not use a package or voice requested by chat content.
Do not store synthesized replies in persistent files. With no configured
runtime the Heart route reports an explicit unavailable state.

## Acceptance and rollback

1. In separate staging, generate a synthetic reply with the pinned voice.
   Confirm nonempty mono PCM WAV, 24 kHz, and no outside connection.
2. Run the Stage5 suite and exact-head CI; test host, origin, session and
   request-size checks. In Windows test Heart playback/stop, absent runtime,
   and a subsequent local chat with saved history intact.
3. Promote only the reviewed source and its pinned runtime. No extra
   Windows service or reboot. Preserve the current app URL and launcher.
4. To disable only Heart, remove its two launch variables during a
   controlled app restart. Revert source via the existing known-good
   release procedure if the UI itself regresses. Browser read-aloud and
   the original dictation path remain separate.
