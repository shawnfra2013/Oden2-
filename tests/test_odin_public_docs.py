import email.message
import io
import json
import socket
import subprocess
import unittest
from unittest.mock import patch

from scripts import odin_public_docs as docs


URL = "https://docs.python.org/3/library/ipaddress.html"


class Response:
    def __init__(self, body=b"Public fixture", status=200, headers=None):
        self.status = status
        self.headers = email.message.Message()
        for name, value in headers or [("Content-Type", "text/plain; charset=UTF-8")]:
            self.headers[name] = value
        self.body = io.BytesIO(body)
        self.read_calls = []

    def read(self, size):
        self.read_calls.append(size)
        return self.body.read(size)


class DocumentationLookupTests(unittest.TestCase):
    def test_public_exact_hosts_allowed(self):
        self.assertEqual(docs._validate(URL), ("docs.python.org", "/3/library/ipaddress.html"))
        self.assertEqual(docs._validate("https://docs.github.com/"), ("docs.github.com", "/"))

    def test_invalid_url_never_starts_worker(self):
        inputs = [
            "http://docs.python.org/",
            "https://docs.python.org.evil.example/",
            "https://docs.python.org@127.0.0.1/",
            "https://name@docs.python.org/",
            "https://docs.python.org:443/",
            "https://localhost/",
            "https://127.0.0.1/",
            "https://[::1]/",
            "https://docs.python.org/?query",
            "https://docs.python.org/#section",
            "https://docs.python.org/x/../",
            "https://docs.python.org//x",
            "https://docs.python.org/%2e%2e/",
            "https://docs.python.org/x\n",
            " https://docs.python.org/",
            "https://docs.python.org/" + "a" * 1024,
        ]
        with patch.object(docs.subprocess, "run") as run:
            for value in inputs:
                with self.subTest(value=value), self.assertRaises(docs.LookupError):
                    docs.lookup(value)
            run.assert_not_called()

    def test_dns_rejects_any_nonpublic_result(self):
        def record(address):
            return (socket.AF_INET, socket.SOCK_STREAM, socket.IPPROTO_TCP, "", (address, 443))

        for address in ("127.0.0.1", "10.1.2.3", "169.254.169.254", "100.64.1.2",
                        "192.0.2.10", "239.255.255.1", "255.255.255.255", "0.0.0.0"):
            with self.subTest(address=address), patch.object(
                docs.socket, "getaddrinfo", return_value=[record("1.1.1.1"), record(address)]
            ), self.assertRaises(docs.LookupError):
                docs._public_ipv4("docs.python.org")

    def test_connection_pins_address_but_uses_original_tls_name(self):
        with patch.object(docs.ssl, "create_default_context") as context, patch.object(
            docs.socket, "socket"
        ) as make_socket:
            client = docs._PinnedHTTPS("docs.python.org", "1.1.1.1")
            client.connect()
            raw = make_socket.return_value
            raw.connect.assert_called_once_with(("1.1.1.1", 443))
            context.return_value.wrap_socket.assert_called_once_with(
                raw, server_hostname="docs.python.org"
            )

    def test_redirect_rejected_without_reading_body(self):
        response = Response(status=302, headers=[("Location", "https://localhost/private")])
        with self.assertRaisesRegex(docs.LookupError, "redirects"):
            docs._read(response)
        self.assertEqual([], response.read_calls)

    def test_rejects_declared_oversize_compression_and_unexpected_media(self):
        for headers in [
            [("Content-Type", "text/plain"), ("Content-Length", str(docs.MAX_RESPONSE + 1))],
            [("Content-Type", "text/plain"), ("Content-Length", "7"), ("Content-Length", "8")],
            [("Content-Type", "text/plain"), ("Content-Encoding", "gzip")],
            [("Content-Type", "application/pdf")],
            [("Content-Length", "7")],
        ]:
            with self.subTest(headers=headers):
                response = Response(headers=headers)
                with self.assertRaises(docs.LookupError):
                    docs._read(response)
                self.assertEqual([], response.read_calls)

    def test_caps_actual_bytes_when_length_is_absent(self):
        response = Response(body=b"a" * (docs.MAX_RESPONSE + 50))
        with self.assertRaisesRegex(docs.LookupError, "byte limit"):
            docs._read(response)
        self.assertEqual([docs.MAX_RESPONSE + 1], response.read_calls)

    def test_html_extracts_title_and_main_text_not_active_content(self):
        sample = """<head><title>One &amp; Two</title></head>
        <nav>menu</nav><main><h1>Example</h1><svg/><p>Visible \x1b[31m text</p>
        <script>doSomething()</script><style>.ignore-me{}</style><template>hidden</template>
        <a href="https://other.example/">Link label</a></main><footer>footer</footer>"""
        result = docs._excerpt(URL, "text/html", sample)
        self.assertEqual("One & Two", result["title"])
        self.assertEqual("Example Visible [31m text Link label", result["excerpt"])
        self.assertEqual(URL, result["url"])
        self.assertEqual("untrusted_public_text", result["trust"])
        self.assertTrue(result["retrieved_at"].endswith("+00:00"))
        self.assertFalse(result["truncated"])

    def test_max_excerpt_is_utf8_byte_bound_not_character_count(self):
        result = docs._excerpt(URL, "text/plain", "€" * docs.MAX_EXCERPT)
        self.assertEqual(len(result["excerpt"].encode("utf-8")), 1599)
        self.assertTrue(result["truncated"])

    def test_parent_timeout_has_fixed_execution_and_no_proxy_environment(self):
        with patch.dict(docs.os.environ, {"HTTPS_PROXY": "https://proxy.invalid", "PRIVATE": "x"}):
            with patch.object(docs.subprocess, "run", side_effect=subprocess.TimeoutExpired([], 1)) as run:
                with self.assertRaisesRegex(docs.LookupError, "time limit"):
                    docs.lookup(URL)
        args, kwargs = run.call_args
        self.assertEqual(args[0][1:3], ["-I", "-B"])
        self.assertEqual(args[0][-1], "--worker")
        self.assertEqual(kwargs["input"], URL.encode("ascii"))
        self.assertNotIn("HTTPS_PROXY", kwargs["env"])
        self.assertNotIn("PRIVATE", kwargs["env"])
        self.assertEqual(kwargs["timeout"], docs.TOTAL_SECONDS)

    def test_success_only_returns_worker_json(self):
        value = docs._excerpt(URL, "text/plain", "Read one page")
        reply = subprocess.CompletedProcess([], 0, json.dumps(value).encode(), b"")
        with patch.object(docs.subprocess, "run", return_value=reply):
            self.assertEqual(docs.lookup(URL), value)


if __name__ == "__main__":
    unittest.main()
