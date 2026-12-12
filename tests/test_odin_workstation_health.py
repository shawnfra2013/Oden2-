"""Durable Workstation monitoring contracts and failure-signal tests."""
import json
import sqlite3
import tempfile
import threading
import time
import unittest
from contextlib import closing, redirect_stdout
from io import StringIO
from pathlib import Path
from unittest.mock import patch

from scripts import odin_workstation_health as health

READY = {"service": "odin-stage5", "mode": "isolated", "provider": "local",
         "status": "ready", "ai_enabled": True, "ai_configured": True}


class HealthTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.journal = health.HealthJournal(Path(self.temp.name) / "private")

    def state(self, action, epoch=1000, codes=None):
        with patch.object(health.time, "time", return_value=epoch), patch.object(
            health, "_bounded_request", side_effect=lambda k: (codes or {}).get(k, "ready")
        ) as request:
            result = self.journal.record(action)
            if action == "status":
                request.assert_not_called()
            else:
                self.assertEqual([x.args[0] for x in request.call_args_list], list(health.ENDPOINTS))
            return result

    def test_missing_stale_and_clock_skew_have_timestamped_receipts(self):
        missing = self.state("status")
        self.assertEqual((missing["status"], missing["reason"], missing["sample_at"]),
                         ("unverified", "missing_observation", None))
        self.state("probe", 1010)
        stale = self.state("status", 1011 + health.FRESH_FOR_SECONDS)
        self.assertEqual((stale["status"], stale["reason"]), ("unverified", "stale_observation"))
        self.assertNotEqual(stale["checked_at"], stale["sample_at"])
        skew = self.state("status", 1000)
        self.assertEqual((skew["status"], skew["reason"]), ("unverified", "clock_skew"))
        with closing(sqlite3.connect(self.journal.path)) as db:
            durable = db.execute("SELECT payload FROM health WHERE slot='latest_assessment'").fetchone()
        self.assertEqual(json.loads(durable[0])["reason"], "stale_observation")

    def test_partial_failures_survive_recovery(self):
        checks = {"workstation": "provider_not_local", "model_listener": "listener_unreachable"}
        fail = self.state("probe", codes=checks)
        self.assertEqual(fail["status"], "not_ready")
        self.assertEqual(fail["checks"], checks)
        self.assertEqual(fail["inference"], "not_tested")
        fail_after_restart = self.state("status", 1001)
        self.assertEqual(fail_after_restart["sample_at"], fail["sample_at"])
        good = self.state("probe", 1002)
        self.assertEqual(good["status"], "ready")
        self.assertEqual(good["last_problem"]["checks"], checks)
        self.assertEqual(good["last_problem"]["reason"], "endpoint_check_failed")
        fresh = self.state("status", 1003)
        self.assertEqual(fresh["status"], "ready")
        self.assertEqual(fresh["last_problem"], good["last_problem"])

    def test_corrupt_saved_payload_is_not_relayed(self):
        self.state("probe")
        with closing(sqlite3.connect(self.journal.path)) as db, db:
            db.execute("UPDATE health SET payload=? WHERE slot='latest_probe'",
                       (json.dumps({"unexpected": "private record"}),))
        result = self.state("status")
        self.assertEqual(result["reason"], "invalid_observation")
        self.assertNotIn("private record", json.dumps(result))

    def test_strict_config_and_model_readiness(self):
        self.assertEqual(health._classify("workstation", READY), "ready")
        fixtures = {
            "status": ("starting", "workstation_not_ready"),
            "provider": ("openai", "provider_not_local"),
            "ai_enabled": (1, "local_ai_disabled"),
            "ai_configured": ("true", "local_ai_not_configured"),
            "service": ("other", "unexpected_workstation"),
        }
        for field, (value, reason) in fixtures.items():
            self.assertEqual(health._classify("workstation", {**READY, field: value}), reason)
        self.assertEqual(health._classify("model_listener", {"status": "ok"}), "ready")
        self.assertEqual(health._classify("model_listener", {"status": "loading model"}), "model_not_ready")

    def test_fixed_transport_and_redacts_response_data(self):
        with patch.object(health, "HTTPConnection") as connection:
            client = connection.return_value
            for component, (port, path) in health.ENDPOINTS.items():
                response = client.getresponse.return_value
                response.status = 200
                body = {**READY, "private": "never return"} if component == "workstation" else {"status": "ok"}
                response.read.return_value = json.dumps(body).encode()
                self.assertEqual(health._request(component), "ready")
                connection.assert_called_with("127.0.0.1", port, timeout=health.CHECK_TIMEOUT)
                client.request.assert_called_with("GET", path, headers={"Accept": "application/json"})
                response.read.assert_called_with(health.MAX_BODY + 1)
                client.reset_mock()
        with patch.object(health, "HTTPConnection") as connection:
            response = connection.return_value.getresponse.return_value
            response.status = 302
            self.assertEqual(health._request("workstation"), "http_not_ok")
            response.read.assert_not_called()
            response.status = 200
            response.read.return_value = b"x" * (health.MAX_BODY + 1)
            self.assertEqual(health._request("workstation"), "oversized_response")
            response.read.return_value = b'{"private":'
            self.assertEqual(health._request("workstation"), "invalid_response")
        with patch.object(health, "HTTPConnection", side_effect=ConnectionRefusedError):
            self.assertEqual(health._request("model_listener"), "listener_unreachable")

    def test_overall_timeout_and_unexpected_worker_failure(self):
        stopped = threading.Event()
        worker_returned = threading.Event()

        def slow(_):
            stopped.wait(timeout=3)
            worker_returned.set()
            return "ready"

        with patch.object(health, "CHECK_TIMEOUT", 0.02), patch.object(health, "_request", slow):
            start = time.monotonic()
            self.assertEqual(health._bounded_request("workstation"), "timeout")
            self.assertLess(time.monotonic() - start, 0.5)
            stopped.set()
            self.assertTrue(worker_returned.wait(timeout=2))
        with patch.object(health, "_request", side_effect=RuntimeError("hidden details")):
            self.assertEqual(health._bounded_request("workstation"), "probe_error")

    def test_cli_exit_codes_and_explicit_journal_failure(self):
        for state, expected in [("ready", 0), ("not_ready", 1), ("unverified", 2)]:
            with patch.object(health, "HealthJournal") as factory, redirect_stdout(StringIO()):
                factory.return_value.record.return_value = {"status": state}
                self.assertEqual(health.main(["status"]), expected)
        with patch.object(health, "HealthJournal") as factory, redirect_stdout(StringIO()) as output:
            factory.return_value.record.side_effect = sqlite3.OperationalError("private location")
            self.assertEqual(health.main(["probe"]), 2)
        reply = json.loads(output.getvalue())
        self.assertEqual(reply["reason"], "journal_or_probe_unavailable")
        self.assertNotIn("private location", output.getvalue())
