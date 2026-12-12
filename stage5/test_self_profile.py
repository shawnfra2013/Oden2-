"""Tests for the bounded installed Workstation self-report."""
import tempfile
import unittest
from pathlib import Path

from self_profile import answer_request, classify_request, context_for_local, scoped_source, snapshot


class SelfProfileTests(unittest.TestCase):
    def test_narrow_intent_and_inspect_syntax(self):
        for q in ("/about", "who are you?", "what can you do?", "what can’t you do?",
                  "review your file structure code and capabilities"):
            self.assertEqual(classify_request(q), ("about", None))
        for q in ("what can you do with my files?", "review your code and delete files",
                  "/inspect ../secrets.py", "/inspect C:\\private\\setup.py"):
            self.assertEqual(classify_request(q), (None, None))
        self.assertEqual(classify_request("/inspect server.py"), ("inspect", "server.py"))

    def test_only_fixed_regular_files_and_no_code_or_paths_in_report(self):
        with tempfile.TemporaryDirectory() as path:
            root = Path(path)
            (root / "server.py").write_text("SECRET='private-token'\ndef public(): pass\n", encoding="utf-8")
            (root / "private.py").write_text("not readable", encoding="utf-8")
            self.assertIsNone(scoped_source(root, "private.py"))
            self.assertIsNone(scoped_source(root, "../private.py"))
            stat = snapshot(root, provider="local", provider_ready=False, chat_store=True,
                            heart=False, dictation=False, readiness=True, model_id="C:\\secret")
            report = answer_request(root, ("about", None), stat)
            self.assertIn("stage5/server.py", report)
            self.assertNotIn(path, report)
            self.assertNotIn("private-token", report)
            self.assertNotIn("C:\\secret", report)
            summary = answer_request(root, ("inspect", "server.py"), stat)
            self.assertIn("public (line 2)", summary)
            self.assertNotIn("private-token", summary)
            self.assertIn("not enabled or not verified", report)
            self.assertIn("No general file", context_for_local(stat))

    def test_reject_symlink_and_oversized_fixed_source(self):
        with tempfile.TemporaryDirectory() as path:
            root = Path(path)
            file = root / "server.py"
            target = root / "elsewhere"
            target.write_text("def not_visible(): pass", encoding="utf-8")
            try:
                file.symlink_to(target)
            except OSError:
                pass
            else:
                self.assertIsNone(scoped_source(root, "server.py"))
                file.unlink()
            file.write_bytes(b"x" * 100_001)
            self.assertIsNone(scoped_source(root, "server.py"))
