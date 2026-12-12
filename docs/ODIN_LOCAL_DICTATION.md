# Offline Windows dictation backend candidate

Source-only, disabled by absence of a caller. It does not register an endpoint, deploy,
install, download, enable voice, or touch Heart or app services. It transcribes speech;
it is not reply read-aloud. There is no browser speech API or cloud fallback here.

## Configuration and call contract

Call `transcribe_pcm16(pcm, python_executable=Path(...), model_dir=Path(...),
tokens_sha256=...)` using absolute paths on trusted **local** disks and an
operator-pinned lowercase SHA-256 of the verified publisher tokens file. Configure
the interpreter/model directory outside the app's editable or served workspace;
do not use network drives, attacker-writable directories, or request parameters for
these values. The interpreter and the source file are trusted code, not a privilege
boundary. No administrator rights are needed. Target the isolated Python 3.13
runtime with sherpa-onnx 1.13.6 and NumPy; verify that exact runtime before enabling.

The bytes must be raw mono signed little-endian PCM16 at 16 kHz, 0.1–15 seconds
(3,200–480,000 bytes), even-sized, not WAV. Shape is checked; rate/channel count
cannot be inferred from raw samples. The trusted capture code must downmix/resample.
The fixed isolated child receives bytes over stdin, not files or command arguments.
Audio and decoded text remain in memory; this module writes no files, sends no
network traffic, logs no transcripts, and does not persist or submit results.
One active decode per app process, no queue, 12-second child timeout, maximum
4 KiB UTF-8 reply. Digital silence returns an empty string. Errors are fixed codes.
The recognizer is loaded per invocation, deliberately avoiding an always-on worker;
measure cold and repeat latency before considering a persistent worker.

## Pinned English CPU model

[Apache-2.0 publisher repository and commit](https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-en-20M-2023-02-17/tree/d42f2d9f7ca24806fb667456a18a9f1b60f70d16)
and [upstream int8 profile](https://k2-fsa.github.io/sherpa/onnx/pretrained_models/online-transducer/zipformer-transducer-models.html#csukuangfj-sherpa-onnx-streaming-zipformer-en-20m-2023-02-17-english).
Use the four files at that commit. Published weights SHA-256 values are constants
in the module. The publisher does not list a SHA-256 for the plain-text tokens:
verify against the pinned revision and record its local digest deliberately.
No automatic download or unverified model substitution.

## Release gates before a UI integration can be enabled

- Same-origin authenticated loopback POST only; reuse session/CSRF policy, check
  exact Origin and Host, no CORS, no credentials or paths in request, fixed raw PCM
  content type and explicit size checks before buffering. Keep existing loopback
  binding and reject remote/foreign-origin requests. Do not serve the model files.
- On explicit press/release only, use in-memory mic capture, display listening /
  transcribing / permission errors, stop mic tracks on every exit, and use Cancel
  to discard an operation. Return an editable composer draft; no auto-send,
  logging, persistence or cloud fallback; no background mic.
- Gate exact SHA with source CI and separately prove a public publisher test WAV
  (resample to mono 16 kHz if needed) via the isolated Windows executable and the
  pinned weights, plus one real Edge microphone test with model host offline.
  Record cold and repeat release-to-text timing, tests for rejection and no cloud
  traffic, mic stop on cancel/error, and existing text/Heart regressions.
  Passing fixture-only CI does not prove package import, actual recognition,
  browser/Windows microphone behavior, or production installation.

## Workstation capture integration

The feature is activated by trusted local launch configuration using `ODIN_DICTATION_PYTHON`, `ODIN_DICTATION_MODEL`, and `ODIN_DICTATION_TOKENS_SHA256`. The mic opens only after an explicit click, stops and discards on cancel, and limits its own audio worklet to fifteen seconds. Returned text is a draft, not a chat request. If the local runtime is not configured, only the browser’s separately verified offline path is offered. Never use cloud speech as an automatic fallback. Test the local authenticated API, capture/stop and a real Windows mic separately.
