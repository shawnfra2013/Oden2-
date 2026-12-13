"""Source-only naming and backwards-compatibility checks for Thread."""
from html.parser import HTMLParser
import json
from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[1]


class Page(HTMLParser):
    def __init__(self, file):
        super().__init__()
        self.ids = set()
        self.links = set()
        self.in_title = False
        self.title = ""
        self.feed((ROOT / file).read_text(encoding="utf-8"))

    def handle_starttag(self, tag, attrs):
        self.in_title |= tag == "title"
        attributes = dict(attrs)
        if "id" in attributes:
            self.ids.add(attributes["id"])
        if tag == "a" and "href" in attributes:
            self.links.add(attributes["href"])

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.title += data


class ThreadIdentityTests(unittest.TestCase):
    def test_identity_map_distinguishes_software_hardware_and_hosted_app(self):
        identity = (ROOT / "docs/PROJECT_IDENTITY.md").read_text(encoding="utf-8")
        self.assertIn("**Thread** is the software project", identity)
        self.assertIn("**AYN Odin 2** is the handheld hardware", identity)
        self.assertIn("separate private iPhone-first web app", identity)
        for entry in ("README.md", "AGENTS.md", "docs/WORK_WITH_ODIN.md"):
            self.assertIn("PROJECT_IDENTITY.md", (ROOT / entry).read_text(encoding="utf-8"))

    def test_workstation_identity_keeps_existing_control_hooks(self):
        page = Page("stage5/index.html")
        self.assertEqual(page.title, "Thread Workstation")
        self.assertTrue({"message", "send", "answer", "health"}.issubset(page.ids))
        app = (ROOT / "stage5/app.js").read_text(encoding="utf-8")
        self.assertIn("X-Odin-Request", app)

    def test_dashboard_identity_preserves_mailbox_link_and_controls(self):
        page = Page("mobile/index.html")
        self.assertEqual(page.title, "Thread — Control Center")
        self.assertTrue({"deviceBridge", "chatModel", "accessToken"}.issubset(page.ids))
        self.assertIn(
            "https://github.com/shawnfra2013/Odin-private-bridge/actions/workflows/odin-private-mailbox.yml",
            page.links,
        )
        manifest = json.loads((ROOT / "mobile/manifest.webmanifest").read_text(encoding="utf-8"))
        self.assertEqual(manifest["name"], "Thread Control Center")
        self.assertEqual(manifest["short_name"], "Thread")
