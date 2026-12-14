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


class WorkstationProfileHTTPTests(unittest.TestCase):
    def test_authenticated_commands_skip_inference_but_chat_does_not(self):
        from http import client as http_client
        import json
        import os
        import sys
        import threading
        from unittest.mock import patch

        from stage5 import server

        with tempfile.TemporaryDirectory() as folder, patch.dict(
            os.environ,
            {"ODIN_STAGE5_ENABLE_AI": "1", "ODIN_STAGE5_PROVIDER": "local",
             "ODIN_LOCAL_MODEL": "fixture-model"},
        ), patch.object(server, "ask_ai", return_value="fixture reply") as ask:
            from stage5.conversation_store import ConversationStore

            store = ConversationStore(pathlib.Path(folder) / "chat.db")
            with server.ThreadingHTTPServer((server.HOST, 0), server.Handler) as http:
                http.session_token = "fixture-session"
                http.chat_lock = threading.Lock()
                http.conversations = store
                _, port = http.server_address
                worker = threading.Thread(target=http.serve_forever, kwargs={"poll_interval": 0.02})
                worker.start()

                def post(message, *, authenticated=True, **fields):
                    client = http_client.HTTPConnection(server.HOST, port, timeout=4)
                    headers = {
                        "Origin": f"http://{server.HOST}:{port}",
                        "X-Odin-Request": "chat",
                        "Content-Type": "application/json",
                    }
                    if authenticated:
                        headers["Cookie"] = "odin_session=fixture-session"
                    try:
                        client.request("POST", "/api/chat",
                                       json.dumps({"message": message, **fields}), headers)
                        response = client.getresponse()
                        return response.status, json.loads(response.read())
                    finally:
                        client.close()

                try:
                    with patch.object(server, "PORT", port), patch.object(
                        sys, "path", [str(server.ROOT), *sys.path]
                    ):
                        self.assertEqual(post("/about", authenticated=False)[0], 403)
                        self.assertEqual(post("/about", expected_provider="groq")[0], 409)
                        code, about = post("/about", expected_provider="local")
                        self.assertEqual(code, 200)
                        self.assertIn("Thread Workstation", about["answer"])
                        self.assertEqual(about["verification"], "workstation_report")
                        self.assertTrue(about["persisted"])
                        code, usage = post("/inspect task_counts", conversation_id=about["conversation_id"])
                        self.assertEqual(code, 200)
                        self.assertIn("/inspect server.py", usage["answer"])
                        code, allowed = post("/inspect server.py")
                        self.assertEqual(code, 200)
                        self.assertIn("stage5/server.py", allowed["answer"])
                        ask.assert_not_called()
                        code, reply = post("write a paragraph")
                        self.assertEqual(code, 200)
                        self.assertEqual(reply["answer"], "fixture reply")
                        ask.assert_called_once_with("write a paragraph", None, expected_provider="local")
                        turns = store.get_messages(about["conversation_id"], limit=12)
                        self.assertEqual(len(turns), 4)
                finally:
                    http.shutdown()
                    worker.join(timeout=4)
