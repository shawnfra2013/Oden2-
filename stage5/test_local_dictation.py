"""Offline unit fixtures and one real isolated child smoke (no model or network)."""

import hashlib
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import local_dictation as d

PCM = b"\x01\x00" * (d.MIN_PCM_BYTES // 2)
CFG = dict(python_executable=Path(sys.executable), model_dir=Path.cwd(), tokens_sha256="a" * 64)


class LocalDictationTests(unittest.TestCase):
    def test_rejects_wrong_type_size_and_alignment_before_child(self):
        with patch.object(d.subprocess, "run") as run:
            for audio in (b"", bytes(d.MAX_PCM_BYTES + 2), PCM + b"x", bytearray(PCM)):
                with self.subTest(audio_type=type(audio), length=len(audio)):
                    with self.assertRaisesRegex(d.DictationError, "^invalid_pcm$"):
                        d.transcribe_pcm16(audio, **CFG)
            run.assert_not_called()

    def test_child_protocol_and_environment(self):
        good = subprocess.CompletedProcess([], 0, b"test transcript")
        with patch.dict(os.environ, {"SECRET_KEY": "redacted", "HTTPS_PROXY": "redacted"}):
            with patch.object(d.subprocess, "run", return_value=good) as run:
                self.assertEqual(d.transcribe_pcm16(PCM, **CFG), "test transcript")
        args, kwargs = run.call_args
        self.assertEqual(args[0][1:3], ["-I", "-B"])
        self.assertEqual(kwargs["input"], PCM)
        self.assertNotIn("SECRET_KEY", kwargs["env"])
        self.assertNotIn("HTTPS_PROXY", kwargs["env"])
        self.assertEqual(kwargs["timeout"], d.TIMEOUT_SECONDS)

    def test_child_errors_and_lock_recovery(self):
        for outcome, code in (
            (subprocess.TimeoutExpired([], 1), "timeout"),
            (OSError("private path"), "unavailable"),
            (subprocess.CompletedProcess([], 1, b""), "decode_failed"),
            (subprocess.CompletedProcess([], 0, b"\xff"), "decode_failed"),
            (subprocess.CompletedProcess([], 0, bytes(d.MAX_TEXT_BYTES + 1)), "decode_failed"),
        ):
            effect = isinstance(outcome, Exception)
            with self.subTest(code=code), patch.object(
                d.subprocess, "run", side_effect=outcome if effect else None, return_value=outcome
            ):
                with self.assertRaisesRegex(d.DictationError, "^" + code + "$"):
                    d.transcribe_pcm16(PCM, **CFG)
                self.assertFalse(d._BUSY.locked())

    def test_bad_config_and_concurrency_fail_closed(self):
        with patch.object(d.subprocess, "run") as run:
            with self.assertRaisesRegex(d.DictationError, "^invalid_configuration$"):
                d.transcribe_pcm16(PCM, **(CFG | {"model_dir": Path("relative")}))
            with d._BUSY, self.assertRaisesRegex(d.DictationError, "^busy$"):
                d.transcribe_pcm16(PCM, **CFG)
            run.assert_not_called()

    def test_verifies_all_four_model_files(self):
        fixture = b"fake model"
        digest = hashlib.sha256(fixture).hexdigest()
        names = tuple(name for name, _ in d.MODEL_SHA256) + ("tokens.txt",)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name in names:
                (root / name).write_bytes(fixture)
            with patch.object(d, "MODEL_SHA256", tuple((n, digest) for n in names[:-1])):
                self.assertEqual(d._verified_model_files(root, digest), [str(root / n) for n in names])
                (root / "tokens.txt").write_bytes(b"changed")
                with self.assertRaisesRegex(d.DictationError, "^invalid_model$"):
                    d._verified_model_files(root, digest)

    def test_real_child_handles_digital_silence_without_model_or_side_effect(self):
        self.assertEqual(d.transcribe_pcm16(bytes(d.MIN_PCM_BYTES), **CFG), "")


if __name__ == "__main__":
    unittest.main()
