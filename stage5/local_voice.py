"""Opt-in, bounded offline Kokoro Heart playback for the local Workstation."""
import io
import os
from pathlib import Path
import stat
import subprocess
import sys
import threading
import wave

MAX_TEXT = 500
MAX_AUDIO = 5_000_000
STARTUP_TIMEOUT_SECONDS = 35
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


def synthesize(text):
    if not _BUSY.acquire(blocking=False):
        raise HeartBusy("Heart is finishing an earlier audio request")
    try:
        interpreter = _configured_path("ODIN_HEART_PYTHON")
        data = _configured_path("ODIN_HEART_MODEL", directory=True)
        result = subprocess.run(
            [str(interpreter), "-I", "-B", str(Path(__file__).resolve()), str(data)],
            input=text.encode("utf-8"), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            cwd=Path(__file__).resolve().parent, timeout=STARTUP_TIMEOUT_SECONDS, check=True,
            env={key: os.environ[key] for key in
                 ("SYSTEMROOT", "WINDIR", "TEMP", "TMP") if key in os.environ},
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        audio = result.stdout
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
    except subprocess.TimeoutExpired:
        raise VoiceUnavailable("Heart timed out while preparing audio. Try again.") from None
    except (OSError, subprocess.SubprocessError):
        raise VoiceUnavailable("Heart could not finish playback preparation") from None
    finally:
        _BUSY.release()


def _worker(root):
    import array
    import sherpa_onnx

    text = validate_text({"text": sys.stdin.buffer.read(MAX_TEXT * 4 + 1).decode("utf-8")})
    kokoro = sherpa_onnx.OfflineTtsKokoroModelConfig(
        model=str(root / "model.int8.onnx"), voices=str(root / "voices.bin"),
        tokens=str(root / "tokens.txt"), data_dir=str(root / "espeak-ng-data"),
        lexicon=str(root / "lexicon-us-en.txt"), lang="en-us",
    )
    model = sherpa_onnx.OfflineTtsModelConfig(kokoro=kokoro, num_threads=2, provider="cpu")
    config = sherpa_onnx.OfflineTtsConfig(model=model, max_num_sentences=1)
    if not config.validate():
        raise RuntimeError("Invalid Kokoro configuration")
    generated = sherpa_onnx.OfflineTts(config).generate(text, sid=SPEAKER, speed=1.0)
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
    sys.stdout.buffer.write(out.getvalue())


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(2)
    _worker(Path(sys.argv[1]))
