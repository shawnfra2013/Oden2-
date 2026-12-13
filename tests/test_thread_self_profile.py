import pathlib
import tempfile
import unittest

from stage5.self_profile import answer_request, classify_request, snapshot


class CurrentCapabilityProfileTests(unittest.TestCase):
    def test_public_build_status_is_distinct_from_chat_access(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            (root / "index.html").write_text('<section id="threadBuildWatch">', encoding="utf-8")
            state = snapshot(root, provider="local", provider_ready=True, chat_store=True,
                             heart=False, dictation=False, readiness=True, model_id="qwen35")
            report = answer_request(root, classify_request("/about"), state)
            self.assertIn("Thread Workstation", report)
            self.assertNotIn("Odin Workstation", report)
            self.assertIn("chat cannot dispatch", report)
            self.assertIn("cannot create an environment", report)
            (root / "index.html").write_text("<main>No card</main>", encoding="utf-8")
            no_card = snapshot(root, provider="local", provider_ready=True, chat_store=True,
                               heart=False, dictation=False, readiness=True, model_id="qwen35")
            self.assertNotIn("The GitHub Build card", answer_request(root, ("about", None), no_card))

    def test_unsupported_inspection_has_deterministic_scope_message(self):
        request = classify_request("/inspect task_counts")
        self.assertEqual(request, ("inspect_usage", None))
        self.assertIn("/inspect server.py", answer_request(".", request, {}))
        self.assertEqual(classify_request("/inspect server.py"), ("inspect", "server.py"))
        self.assertEqual(classify_request("fix a file"), (None, None))
