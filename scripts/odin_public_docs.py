"""Opt-in, read-only excerpts from a fixed set of public documentation hosts."""

import argparse
import http.client
import ipaddress
import json
import os
import re
import socket
import ssl
import subprocess
import sys
import unicodedata
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

HOSTS = frozenset({"docs.python.org", "docs.github.com"})
MAX_URL = 1024
MAX_RESPONSE = 512 * 1024
MAX_EXCERPT = 1600
TOTAL_SECONDS = 8
SOCKET_SECONDS = 3
PATH = re.compile(r"/[A-Za-z0-9._/-]*\Z")


class LookupError(ValueError):
    """A sanitized failure; request and response contents are not included."""


def _validate(url):
    if not isinstance(url, str) or len(url) > MAX_URL or not url.isascii():
        raise LookupError("Expected a short ASCII HTTPS documentation URL.")
    if any(ord(char) <= 32 or ord(char) == 127 for char in url) or "?" in url or "#" in url:
        raise LookupError("Whitespace, queries, and fragments are not allowed.")
    try:
        parsed = urlsplit(url)
    except ValueError as exc:
        raise LookupError("Invalid documentation URL.") from exc
    # Comparing the full authority rejects credentials, explicit ports, and host aliases.
    if parsed.scheme != "https" or parsed.netloc not in HOSTS:
        raise LookupError("Only approved HTTPS documentation hosts are allowed.")
    path = parsed.path or "/"
    if not PATH.fullmatch(path) or "//" in path or {".", ".."}.intersection(path.split("/")):
        raise LookupError("Expected a canonical documentation path.")
    return parsed.netloc, path


def _public_ipv4(host):
    # Resolve once, then connect to the validated numeric IPv4. Never ask the
    # HTTP client to resolve the hostname again or use an inherited proxy.
    found = socket.getaddrinfo(host, 443, socket.AF_INET, socket.SOCK_STREAM, socket.IPPROTO_TCP)
    addresses = []
    for family, _, _, _, (address, port) in found:
        ip = ipaddress.IPv4Address(address)
        if (
            family != socket.AF_INET
            or port != 443
            or not ip.is_global
            or ip.is_multicast
            or ip.is_reserved
        ):
            raise LookupError("Documentation host resolved to a disallowed address.")
        if address not in addresses:
            addresses.append(address)
    if not addresses:
        raise LookupError("No public IPv4 documentation endpoint was found.")
    return addresses[0]


class _PinnedHTTPS(http.client.HTTPSConnection):
    def __init__(self, name, ip):
        self.ip = ip
        self.tls = ssl.create_default_context()
        super().__init__(name, port=443, timeout=SOCKET_SECONDS, context=self.tls)

    def connect(self):
        raw = socket.socket(socket.AF_INET, socket.SOCK_STREAM, socket.IPPROTO_TCP)
        try:
            raw.settimeout(SOCKET_SECONDS)
            raw.connect((self.ip, 443))
            self.sock = self.tls.wrap_socket(raw, server_hostname=self.host)
        except BaseException:
            raw.close()
            raise


def _read(response):
    if response.status != 200:
        raise LookupError("Only HTTP 200 is allowed; redirects are not followed.")
    media = response.headers.get_content_type()
    if len(response.headers.get_all("Content-Type", [])) != 1 or media not in ("text/html", "text/plain"):
        raise LookupError("Only HTML or plain-text documentation is allowed.")
    if response.headers.get("Content-Encoding", "identity").lower() != "identity":
        raise LookupError("Compressed documentation responses are not accepted.")
    charset = response.headers.get_content_charset("utf-8").lower()
    if charset not in {"utf-8", "utf8", "ascii", "us-ascii"}:
        raise LookupError("Only UTF-8 or ASCII documentation is accepted.")
    length = response.headers.get_all("Content-Length", [])
    if length and (
        len(length) != 1 or not re.fullmatch(r"[0-9]{1,10}", length[0])
        or int(length[0]) > MAX_RESPONSE
    ):
        raise LookupError("Invalid or oversized documentation response.")
    body = response.read(MAX_RESPONSE + 1)
    if len(body) > MAX_RESPONSE:
        raise LookupError("Documentation response exceeded its byte limit.")
    return media, body.decode(charset)


class _Page(HTMLParser):
    OMIT = frozenset({"script", "style", "noscript", "template", "svg", "nav", "footer", "iframe"})

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.skip = None
        self.head = self.title_open = self.main = False
        self.title = []
        self.body = []
        self.content = []

    def handle_starttag(self, tag, attrs):
        if self.skip is not None:
            return
        if tag in self.OMIT:
            self.skip = tag
        elif tag == "head":
            self.head = True
        elif tag == "title":
            self.title_open = True
        elif tag == "main":
            self.main = True

    def handle_startendtag(self, tag, attrs):
        # A self-closing omission tag does not hide the rest of the document.
        pass

    def handle_endtag(self, tag):
        if self.skip is not None:
            if tag == self.skip:
                self.skip = None
            return
        if tag == "head":
            self.head = False
        elif tag == "title":
            self.title_open = False
        elif tag == "main":
            self.main = False

    def handle_data(self, data):
        if self.skip is not None or not data.strip():
            return
        if self.title_open:
            self.title.append(data)
        elif not self.head:
            self.body.append(data)
            if self.main:
                self.content.append(data)


def _clean(text, limit):
    # Strip control/format characters (including terminal escapes and bidi overrides).
    printable = "".join(
        char for char in " ".join(text.split()) if unicodedata.category(char)[0] != "C"
    )
    encoded = printable.encode("utf-8")
    return encoded[:limit].decode("utf-8", errors="ignore").rstrip(), len(encoded) > limit


def _excerpt(url, media, payload):
    title = ""
    if media == "text/html":
        document = _Page()
        document.feed(payload)
        document.close()
        title = " ".join(document.title)
        payload = " ".join(document.content or document.body)
    title, _ = _clean(title, 200)
    excerpt, clipped = _clean(payload, MAX_EXCERPT)
    if not excerpt:
        raise LookupError("No readable documentation text was found.")
    return {
        "url": url,
        "retrieved_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "title": title or urlsplit(url).netloc,
        "excerpt": excerpt,
        "truncated": clipped,
        "trust": "untrusted_public_text",
    }


def _fetch(url):
    host, path = _validate(url)
    client = _PinnedHTTPS(host, _public_ipv4(host))
    try:
        client.request("GET", path, headers={
            "Accept": "text/html, text/plain",
            "Accept-Encoding": "identity",
            "Connection": "close",
            "User-Agent": "OdinWorkstation-DocsReader/1",
        })
        with client.getresponse() as response:
            media, text = _read(response)
        return _excerpt(url, media, text)
    finally:
        client.close()


def lookup(url):
    """Fetch one user-selected URL, with a wall deadline covering DNS and HTTP."""
    _validate(url)
    # A separate, fixed-argument worker bounds slow DNS and trickled HTTP data.
    # Give it no credentials, proxy settings, or Python environment overrides.
    env = {key: os.environ[key] for key in ("SYSTEMROOT", "WINDIR") if key in os.environ}
    try:
        result = subprocess.run(
            [sys.executable, "-I", "-B", str(Path(__file__).resolve()), "--worker"],
            input=url.encode("ascii"),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            env=env,
            timeout=TOTAL_SECONDS,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise LookupError("Documentation lookup exceeded its time limit.") from exc
    except OSError as exc:
        raise LookupError("Documentation worker could not start.") from exc
    if result.returncode:
        raise LookupError("Documentation lookup failed or the response did not meet the safety limits.")
    return json.loads(result.stdout)


def main():
    try:
        if sys.argv[1:] == ["--worker"]:
            result = _fetch(sys.stdin.buffer.read(MAX_URL + 1).decode("ascii"))
        else:
            parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
            parser.add_argument("url", help="one public docs.python.org or docs.github.com HTTPS URL")
            result = lookup(parser.parse_args().url)
    except (OSError, ValueError, http.client.HTTPException) as exc:
        print(str(exc) if isinstance(exc, LookupError) else "Documentation lookup failed.", file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
