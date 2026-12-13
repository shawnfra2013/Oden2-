"""Offline contract tests; no real Worker, token, or account is needed."""
import io
import json
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError, URLError
from urllib.request import Request

from scripts import thread_workers_ai_probe as probe

ENV = {
    "THREAD_WORKERS_AI_FREE": "1",
    "CLOUDFLARE_ACCOUNT_ID": "a" * 32,
    "CLOUDFLARE_AUTH_TOKEN": "fixture_not_a_real_token",
}


class WorkersAIProbeTests(unittest.TestCase):
    @patch.object(probe, "_send")
    def test_disabled_or_invalid_config_never_calls_network(self, send):
        for changes in ({"THREAD_WORKERS_AI_FREE": "0"},
                        {"CLOUDFLARE_ACCOUNT_ID": "example.test/"},
                        {"CLOUDFLARE_AUTH_TOKEN": "foo\r\nbar"}):
            with self.subTest(changes=changes), self.assertRaises(probe.ProbeError):
                probe.run(ENV | changes)
        send.assert_not_called()

    @patch.object(probe, "_send")
    def test_one_bounded_request_and_receipt(self, send):
        send.return_value = json.dumps({
            "success": True, "result": {"response": " 5\n",
                                        "usage": {"prompt_tokens": 28, "completion_tokens": 4}}
        }).encode()
        receipt = probe.run(ENV)
        send.assert_called_once()
        request = send.call_args.args[0]
        self.assertEqual(request.full_url, "https://api.cloudflare.com/client/v4/accounts/"
                         + ENV["CLOUDFLARE_ACCOUNT_ID"]
                         + "/ai/run/@cf/ibm-granite/granite-4.0-h-micro")
        self.assertEqual(request.get_method(), "POST")
        payload = json.loads(request.data)
        self.assertEqual(payload["max_tokens"], 32)
        self.assertFalse(payload["stream"])
        self.assertEqual(payload["messages"], [{"role": "user",
                                                "content": "What is 2 + 3? Reply with just the number."}])
        self.assertEqual(receipt["status"], "PASS")
        self.assertEqual(receipt["usage"], {"prompt_tokens": 28, "completion_tokens": 4})
        self.assertNotIn(ENV["CLOUDFLARE_AUTH_TOKEN"], str(receipt))

    @patch.object(probe, "_send")
    def test_live_chat_completion_shape_must_finish_and_match(self, send):
        def response(reason, text):
            return json.dumps({"success": True, "result": {"choices": [
                {"finish_reason": reason, "message": {"role": "assistant", "content": text}}
            ]}}).encode()

        send.return_value = response("stop", "5")
        self.assertEqual(probe.run(ENV)["status"], "PASS")
        for reason, reply in (("length", "5"), ("stop", "4")):
            send.return_value = response(reason, reply)
            with self.assertRaises(probe.ProbeError):
                probe.run(ENV)

    @patch.object(probe, "_send")
    def test_errors_do_not_retry_or_leak(self, send):
        for code, expected in [(401, "authentication"), (403, "permission_or_plan"),
                               (429, "quota_or_rate_limit"), (503, "provider_http_error")]:
            send.reset_mock()
            send.side_effect = HTTPError("https://example.invalid", code, "private", {},
                                         io.BytesIO(b"private provider payload"))
            with self.subTest(code=code), self.assertRaisesRegex(probe.ProbeError, expected) as err:
                probe.run(ENV)
            self.assertNotIn("private", str(err.exception))
            send.assert_called_once()
        send.reset_mock()
        send.side_effect = URLError("private")
        with self.assertRaisesRegex(probe.ProbeError, "network_error"):
            probe.run(ENV)
        send.assert_called_once()

    @patch.object(probe, "_send")
    def test_response_must_prove_exact_reply(self, send):
        for payload, reason in [
            (b"x" * (probe.MAX_BYTES + 1), "response_too_large"),
            (b"{", "invalid_response"),
            (b'{"success":false}', "provider_rejected"),
            (b'{"success":true,"result":{"response":"API up"}}', "unexpected_reply"),
        ]:
            send.return_value = payload
            with self.subTest(reason=reason), self.assertRaisesRegex(probe.ProbeError, reason):
                probe.run(ENV)

    def test_redirect_is_never_followed(self):
        request = Request("https://api.cloudflare.com/")
        self.assertIsNone(probe._NoRedirect().redirect_request(
            request, Mock(), 307, "", {}, "https://example.invalid/"
        ))

    @patch.object(probe, "_send")
    def test_default_cli_is_off_even_with_credentials(self, send):
        with patch.dict("os.environ", ENV, clear=True), patch("sys.stdout", new=io.StringIO()) as out:
            self.assertEqual(probe.main([]), 2)
            self.assertEqual(json.loads(out.getvalue())["status"], "BLOCKED")
        send.assert_not_called()
