"""Offline PCM dictation primitive; no listener and no default activation."""

from __future__ import annotations

import hashlib
import os
from pathlib import Path
import re
import subprocess
import sys
import threading

SAMPLE_RATE = 16000
MAX_PCM_BYTES = SAMPLE_RATE * 2 * 15
MIN_PCM_BYTES = SAMPLE_RATE * 2 // 10
TIMEOUT_SECONDS = 12
MAX_TEXT_BYTES = 4096
MODEL_REVISION = "d42f2d9f7ca24806fb667456a18a9f1b60f70d16"
MODEL_SHA256 = (
    ("encoder-epoch-99-avg-1.int8.onnx", "3810755ce7c3ab26b42a8bcf39d191308fa27fb0f53358823ba46141d03b7eb3"),
    ("decoder-epoch-99-avg-1.onnx", "45a7f940ecfb53d89fa270ad11b88b961e53a317203eb24b1c8e95ed208b0f30"),
    ("joiner-epoch-99-avg-1.int8.onnx", "e085d73b593cf9b0707f370dbd656d58327d3fe36d80d849202ef81df02cb01e"),
)
_BUSY = threading.Lock()


class DictationError(RuntimeError):
    """A safe fixed error code; never contains paths, user audio or child diagnostics."""


def _validate_pcm(pcm: bytes) -> None:
    if type(pcm) is not bytes or not MIN_PCM_BYTES <= len(pcm) <= MAX_PCM_BYTES or len(pcm) % 2:
        raise DictationError("invalid_pcm")


def transcribe_pcm16(
    pcm: bytes, *, python_executable: Path, model_dir: Path, tokens_sha256: str
) -> str:
    """Decode mono signed PCM16-LE at 16kHz; keyword arguments must be operator config."""
    _validate_pcm(pcm)
    if (not python_executable.is_absolute() or not model_dir.is_absolute()
            or (os.name == "nt" and any(
                not re.fullmatch(r"[a-zA-Z]:", p.drive) for p in (python_executable, model_dir)
            ))
            or not re.fullmatch(r"[a-f0-9]{64}", tokens_sha256)):
        raise DictationError("invalid_configuration")
    if not _BUSY.acquire(blocking=False):
        raise DictationError("busy")
    try:
        # Windows needs SystemRoot to launch correctly. Do not forward inherited secrets,
        # Python search settings or proxy variables to the configured isolated runtime.
        env = {k: os.environ[k] for k in ("SYSTEMROOT", "WINDIR") if k in os.environ}
        try:
            result = subprocess.run(
                [str(python_executable), "-I", "-B", str(Path(__file__).resolve()),
                 "--decode", str(model_dir), tokens_sha256],
                input=pcm, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                cwd=python_executable.parent, env=env, timeout=TIMEOUT_SECONDS, check=False,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except subprocess.TimeoutExpired:
            raise DictationError("timeout") from None
        except OSError:
            raise DictationError("unavailable") from None
        if result.returncode != 0 or len(result.stdout) > MAX_TEXT_BYTES:
            raise DictationError("decode_failed")
        try:
            return result.stdout.decode("utf-8", errors="strict")
        except UnicodeError:
            raise DictationError("decode_failed") from None
    finally:
        _BUSY.release()


def _verified_model_files(root: Path, token_hash: str) -> list[str]:
    resolved_root = root.resolve(strict=True)
    files = []
    for name, expected in (*MODEL_SHA256, ("tokens.txt", token_hash)):
        path = root / name
        if (path.resolve(strict=True).parent != resolved_root or path.is_symlink()
                or not path.is_file() or path.stat().st_size > 50_000_000):
            raise DictationError("invalid_model")
        with path.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
                raise DictationError("invalid_model")
        files.append(str(path))
    return files


def _decode(pcm: bytes, model_dir: Path, token_hash: str) -> str:
    _validate_pcm(pcm)
    if not any(pcm):
        return ""
    encoder, decoder, joiner, tokens = _verified_model_files(model_dir, token_hash)

    import numpy as np
    import sherpa_onnx

    recognizer = sherpa_onnx.OnlineRecognizer.from_transducer(
        tokens=tokens, encoder=encoder, decoder=decoder, joiner=joiner,
        num_threads=2, sample_rate=SAMPLE_RATE, feature_dim=80,
        decoding_method="greedy_search", provider="cpu", enable_endpoint_detection=False,
    )
    stream = recognizer.create_stream()
    samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
    stream.accept_waveform(SAMPLE_RATE, samples)
    stream.accept_waveform(SAMPLE_RATE, np.zeros(SAMPLE_RATE * 3 // 10, dtype=np.float32))
    stream.input_finished()
    while recognizer.is_ready(stream):
        recognizer.decode_stream(stream)
    return " ".join(recognizer.get_result(stream).split())


def _worker() -> int:
    if len(sys.argv) != 4 or sys.argv[1] != "--decode":
        return 2
    try:
        pcm = sys.stdin.buffer.read(MAX_PCM_BYTES + 1)
        result = _decode(pcm, Path(sys.argv[2]), sys.argv[3]).encode("utf-8")
        if len(result) > MAX_TEXT_BYTES:
            return 1
        sys.stdout.buffer.write(result)
        return 0
    except Exception:
        # stderr/output must never include request content or private paths.
        return 1


if __name__ == "__main__":
    raise SystemExit(_worker())
