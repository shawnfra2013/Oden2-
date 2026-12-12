"""Opt-in, bounded offline Kokoro Heart playback for the local Workstation."""
import atexit
import io
import os
import queue
from pathlib import Path
import stat
import struct
import subprocess
import sys
import threading
import wave

MAX_TEXT = 500
MAX_AUDIO = 5_000_000
STARTUP_TIMEOUT_SECONDS = 35
IDLE_SECONDS = 45
MAX_INPUT_BYTES = MAX_TEXT * 4
SPEAKER = 3  # af_heart in the pinned Kokoro v1.0 package, not v1.1.
_BUSY = threading.Lock()


class VoiceUnavailable(RuntimeError):
    """The local voice is disabled, busy or failed."""


class HeartBusy(VoiceUnavailable):
    """An earlier request is still preparing audio."""


def validate_text(data):
    if not isinstance(data, dict) or set(data) != {"text"}:
        raise ValueError("Expected only reply text")
    text = data["text"]
    if not isinstance(text, str):
        raise ValueError("Expected reply text")
    text = " ".join(text.split())
    if not 0 < len(text) <= MAX_TEXT or any(ord(ch) < 32 for ch in text):
        raise ValueError("Reply text must be 1–500 characters")
    text.encode("utf-8")
    return text


def _configured_path(key, *, directory=False):
    setting = os.environ.get(key)
    if not setting:
        raise VoiceUnavailable("Heart is not installed")
    path = Path(setting)
    if not path.is_absolute() or (os.name == "nt" and str(path).startswith("\\\\")):
        raise VoiceUnavailable("Heart is not configured correctly")
    try:
        result = path.lstat()
    except OSError:
        raise VoiceUnavailable("Heart is not installed") from None
    if (getattr(result, "st_file_attributes", 0) & 0x400
            or not (stat.S_ISDIR if directory else stat.S_ISREG)(result.st_mode)):
        raise VoiceUnavailable("Heart is not configured correctly")
    return path


class _Worker:
    def __init__(self, interpreter, model_dir):
        self.args = (interpreter, model_dir)
        self.responses = queue.Queue(maxsize=2)
        self.process = subprocess.Popen(
            [str(interpreter), "-I", "-B", str(Path(__file__).resolve()), "--serve", str(model_dir)],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            cwd=Path(__file__).resolve().parent,
            env={key: os.environ[key] for key in
                 ("SYSTEMROOT", "WINDIR", "TEMP", "TMP") if key in os.environ},
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        threading.Thread(target=self._read, name="odin-heart-frames", daemon=True).start()

    def _read(self):
        try:
            pipe = self.process.stdout
            while True:
                header = pipe.read(4)
                if len(header) != 4:
                    break
                length = struct.unpack("!I", header)[0]
                if not 44 < length <= MAX_AUDIO:
                    break
                payload = pipe.read(length)
                if len(payload) != length:
                    break
                self.responses.put_nowait(payload)
        except (OSError, ValueError, queue.Full):
            pass
        finally:
            try:
                self.responses.put_nowait(None)
            except queue.Full:
                pass

    def request(self, text):
        data = text.encode("utf-8")
        if not 0 < len(data) <= MAX_INPUT_BYTES or self.process.poll() is not None:
            raise VoiceUnavailable("Heart could not finish playback preparation")
        self.process.stdin.write(struct.pack("!I", len(data)) + data)
        self.process.stdin.flush()
        try:
            result = self.responses.get(timeout=STARTUP_TIMEOUT_SECONDS)
        except queue.Empty:
            raise VoiceUnavailable("Heart timed out while preparing audio. Try again.") from None
        if result is None:
            raise VoiceUnavailable("Heart could not finish playback preparation")
        return result

    def close(self):
        p = self.process
        try:
            if p.poll() is None:
                p.kill()
            p.wait(timeout=2)
        except (OSError, subprocess.TimeoutExpired):
            pass
        for stream in (p.stdin, p.stdout):
            try:
                if stream:
                    stream.close()
            except OSError:
                pass


_voice = None
_idle = None
_epoch = 0


def _discard():
    global _voice
    worker, _voice = _voice, None
    if worker:
        worker.close()


def _expire(epoch):
    if not _BUSY.acquire(blocking=False):
        return
    try:
        if epoch == _epoch:
            _discard()
    finally:
        _BUSY.release()


@atexit.register
def _at_exit():
    if _idle is not None:
        _idle.cancel()
    _discard()


def _verify_wav(audio):
    if not 44 < len(audio) <= MAX_AUDIO:
        raise VoiceUnavailable("Heart did not produce playable audio")
    try:
        with wave.open(io.BytesIO(audio)) as wav:
            if (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) != (1, 2, 24000):
                raise ValueError("Unexpected audio format")
            if not wav.getnframes() or len(wav.readframes(wav.getnframes())) != 2 * wav.getnframes():
                raise ValueError("Truncated audio")
    except (wave.Error, EOFError, ValueError):
        raise VoiceUnavailable("Heart did not produce playable audio") from None
    return audio


def synthesize(text):
    global _voice, _idle, _epoch
    if not _BUSY.acquire(blocking=False):
        raise HeartBusy("Heart is finishing an earlier audio request")
    try:
        _epoch += 1
        if _idle is not None:
            _idle.cancel()
            _idle = None
        interpreter = _configured_path("ODIN_HEART_PYTHON")
        data = _configured_path("ODIN_HEART_MODEL", directory=True)
        if _voice is None or _voice.args != (interpreter, data) or _voice.process.poll() is not None:
            _discard()
            _voice = _Worker(interpreter, data)
        return _verify_wav(_voice.request(text))
    except VoiceUnavailable:
        _discard()
        raise
    except (OSError, subprocess.SubprocessError):
        _discard()
        raise VoiceUnavailable("Heart could not finish playback preparation") from None
    finally:
        if _voice is not None:
            _idle = threading.Timer(IDLE_SECONDS, _expire, args=(_epoch,))
            _idle.daemon = True
            _idle.start()
        _BUSY.release()


def _load_tts(root):
    import sherpa_onnx
    kokoro = sherpa_onnx.OfflineTtsKokoroModelConfig(
        model=str(root / "model.int8.onnx"), voices=str(root / "voices.bin"),
        tokens=str(root / "tokens.txt"), data_dir=str(root / "espeak-ng-data"),
        lexicon=str(root / "lexicon-us-en.txt"), lang="en-us",
    )
    model = sherpa_onnx.OfflineTtsModelConfig(kokoro=kokoro, num_threads=2, provider="cpu")
    config = sherpa_onnx.OfflineTtsConfig(model=model, max_num_sentences=1)
    if not config.validate():
        raise RuntimeError("Invalid Kokoro configuration")
    return sherpa_onnx.OfflineTts(config)


def _wave_bytes(tts, text):
    import array

    generated = tts.generate(text, sid=SPEAKER, speed=1.0)
    if generated.sample_rate != 24000 or not 0 < len(generated.samples) <= (MAX_AUDIO - 44) // 2:
        raise RuntimeError("Invalid Kokoro result")
    pcm = array.array("h", (max(-32768, min(32767, round(value * 32767)))
                            for value in generated.samples))
    if sys.byteorder != "little":
        pcm.byteswap()
    out = io.BytesIO()
    with wave.open(out, "wb") as wav:
        wav.setparams((1, 2, 24000, 0, "NONE", "not compressed"))
        wav.writeframes(pcm.tobytes())
    return out.getvalue()


def _serve(root, inputs, outputs):
    tts = _load_tts(root)
    while True:
        header = inputs.read(4)
        if not header:
            return
        if len(header) != 4:
            raise ValueError("Invalid frame header")
        size = struct.unpack("!I", header)[0]
        if not 0 < size <= MAX_INPUT_BYTES:
            raise ValueError("Invalid input size")
        raw = inputs.read(size)
        if len(raw) != size:
            raise ValueError("Truncated input frame")
        text = validate_text({"text": raw.decode("utf-8")})
        audio = _wave_bytes(tts, text)
        outputs.write(struct.pack("!I", len(audio)))
        outputs.write(audio)
        outputs.flush()


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--serve":
        _serve(Path(sys.argv[2]), sys.stdin.buffer, sys.stdout.buffer)
    elif len(sys.argv) == 2:
        text = validate_text({"text": sys.stdin.buffer.read(MAX_INPUT_BYTES + 1).decode("utf-8")})
        sys.stdout.buffer.write(_wave_bytes(_load_tts(Path(sys.argv[1])), text))
    else:
        raise SystemExit(2)
