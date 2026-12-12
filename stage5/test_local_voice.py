import io
import json
from pathlib import Path
import struct
import unittest
from unittest.mock import Mock, patch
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

    def test_worker_reuse_expiry_and_bad_audio_recovery(self):
        out = io.BytesIO()
        with wave.open(out, "wb") as wav:
            wav.setparams((1, 2, 24000, 0, "NONE", "not compressed"))
            wav.writeframes(b"\x01\x00")
        audio = out.getvalue()
        worker = Mock()
        worker.args = (Path("/inert"), Path("/inert"))
        worker.process.poll.return_value = None
        worker.request.return_value = audio
        with patch.object(local_voice, "_configured_path", return_value=Path("/inert")), patch.object(
            local_voice, "_Worker", return_value=worker
        ) as spawn, patch.object(local_voice.threading, "Timer"):
            self.addCleanup(local_voice._at_exit)
            self.assertEqual(local_voice.synthesize("a & b"), audio)
            token = local_voice._epoch
            self.assertEqual(local_voice.synthesize("again"), audio)
            spawn.assert_called_once()
            local_voice._expire(token)
            worker.close.assert_not_called()
            local_voice._expire(local_voice._epoch)
            worker.close.assert_called_once()
            self.assertIsNone(local_voice._voice)
            worker.request.return_value = b"x" * 54
            with self.assertRaisesRegex(local_voice.VoiceUnavailable, "playable"):
                local_voice.synthesize("a")
            self.assertIsNone(local_voice._voice)
            worker.request.side_effect = local_voice.VoiceUnavailable("Heart timed out")
            with self.assertRaisesRegex(local_voice.VoiceUnavailable, "timed out"):
                local_voice.synthesize("a")
            self.assertIsNone(local_voice._voice)

    def test_framing_loads_once_and_bounds_requests(self):
        phrases = (b"a & b", b"another")
        source = io.BytesIO(b"".join(struct.pack("!I", len(x)) + x for x in phrases))
        out = io.BytesIO()
        with patch.object(local_voice, "_load_tts", return_value=object()) as load, patch.object(
            local_voice, "_wave_bytes", return_value=b"fixture-audio"
        ) as render:
            local_voice._serve(Path("/inert"), source, out)
            load.assert_called_once()
            self.assertEqual([call.args[1] for call in render.call_args_list], ["a & b", "another"])
            self.assertEqual(out.getvalue(), (struct.pack("!I", 13) + b"fixture-audio") * 2)
            with self.assertRaisesRegex(ValueError, "Invalid input size"):
                local_voice._serve(Path("/inert"), io.BytesIO(struct.pack("!I", 5001)), io.BytesIO())
