import io
import json
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch
import wave

import local_voice
import test_server


class VoiceRouteTests(unittest.TestCase):
    setUpClass = classmethod(test_server.Stage55Tests.setUpClass.__func__)
    tearDownClass = classmethod(test_server.Stage55Tests.tearDownClass.__func__)
    request = test_server.Stage55Tests.request

    def test_heart_route_guards_and_missing_runner(self):
        headers = {"Origin": "http://127.0.0.1:8765", "Content-Type": "application/json",
                   "X-Odin-Request": "chat"}
        route = "/api/read-aloud"
        valid = json.dumps({"text": "A synthetic reply."})
        with patch.object(local_voice, "synthesize", side_effect=local_voice.VoiceUnavailable("Heart unavailable")) as run:
            for override in ({"Cookie": ""}, {"Origin": "http://other.invalid"},
                             {"Host": "other.invalid"}, {"X-Odin-Request": ""}):
                self.assertEqual(self.request("POST", route, valid, {**headers, **override})[0], 403)
            for invalid in ({}, {"text": "x" * 501}, {"text": "words", "speaker": 2}):
                self.assertEqual(self.request("POST", route, json.dumps(invalid), headers)[0], 400)
            run.assert_not_called()
            self.assertEqual(self.request("GET", route)[0], 404)
            self.assertEqual(self.request("POST", route, valid, headers)[0], 503)
            run.assert_called_once_with("A synthetic reply.")
        with patch.object(local_voice, "synthesize", side_effect=local_voice.HeartBusy("fixture")):
            status, data = self.request("POST", route, valid, headers)
            self.assertEqual(status, 409)
            self.assertEqual(json.loads(data)["code"], "heart_busy")
        with patch.object(local_voice, "synthesize", return_value=b"RIFF audio"):
            self.assertEqual(self.request("POST", route, valid, headers), (200, b"RIFF audio"))


class VoiceRunnerTests(unittest.TestCase):
    def test_missing_runner_and_content_checks(self):
        with patch.dict(local_voice.os.environ, {}, clear=True):
            with self.assertRaisesRegex(local_voice.VoiceUnavailable, "not installed"):
                local_voice.synthesize("a")
        with self.assertRaises(ValueError):
            local_voice.validate_text({"text": "abc\0def"})
        self.assertEqual(local_voice.validate_text({"text": " abc\n def  "}), "abc def")

    def test_timeout_and_no_command_interpolation(self):
        out = io.BytesIO()
        with wave.open(out, "wb") as wav:
            wav.setparams((1, 2, 24000, 0, "NONE", "not compressed"))
            wav.writeframes(b"\x01\x00")
        with patch.object(local_voice, "_configured_path", return_value=Path("/inert")), patch.object(
            local_voice.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, out.getvalue())
        ) as run:
            self.assertEqual(local_voice.synthesize("a & b"), out.getvalue())
            args, options = run.call_args
            self.assertNotIn("a & b", args[0])
            self.assertEqual(options["input"], b"a & b")
            self.assertEqual(options["timeout"], local_voice.STARTUP_TIMEOUT_SECONDS)
            self.assertNotIn("OPENAI_API_KEY", options["env"])
            run.side_effect = subprocess.TimeoutExpired("fixture", 18)
            with self.assertRaisesRegex(local_voice.VoiceUnavailable, "timed out"):
                local_voice.synthesize("a")
            run.side_effect = None
            run.return_value = subprocess.CompletedProcess([], 0, b"x" * 54)
            with self.assertRaises(local_voice.VoiceUnavailable):
                local_voice.synthesize("a")
