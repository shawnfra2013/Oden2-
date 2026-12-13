"""Acceptance tests for durable operator control of the fixed readiness itinerary."""
import json
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
from pathlib import Path
from unittest.mock import patch

from scripts.odin_itinerary import Itinerary, STEPS
from scripts.odin_windows_run_control import LEASE_SECONDS, RunControl, main

JOB = "a" * 32
OTHER = "b" * 32


class RunControlTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / "test-run-control"
        self.control = RunControl(self.root)

    def test_start_and_control_persist_across_instances_without_creating_receipts(self):
        with self.assertRaises(FileNotFoundError):
            self.control.status(JOB)
        self.assertFalse(self.root.exists())
        start = self.control.start(JOB)
        self.assertEqual((start["state"], start["next_step"], start["receipts"]),
                         ("pending", "runtime", []))
        self.assertEqual(self.control.pause(JOB)["state"], "paused")
        second = RunControl(self.root)
        self.assertEqual(second.start(JOB)["desired"], "pause")
        self.assertEqual(second.dispatch(JOB)["receipts"], [])
        self.assertEqual(second.resume(JOB)["state"], "pending")
        self.assertEqual(self.control.status(JOB)["desired"], "run")

    def test_pause_while_in_flight_commits_current_step_and_blocks_next(self):
        self.control.start(JOB)
        started, release = threading.Event(), threading.Event()
        real_probe = Itinerary._probe

        def gated(itinerary, step, prior):
            started.set()
            if not release.wait(3):
                raise RuntimeError("fixture was not released")
            return real_probe(itinerary, step, prior)

        with patch.object(Itinerary, "_probe", gated), ThreadPoolExecutor(max_workers=2) as pool:
            worker = pool.submit(RunControl(self.root).dispatch, JOB)
            try:
                self.assertTrue(started.wait(3))
                sid = self.control.status(JOB)
                self.assertEqual((sid["state"], sid["current_step"], sid["next_step"]),
                                 ("step_claimed", "runtime", None))
                paused = self.control.pause(JOB)
                self.assertEqual((paused["state"], paused["desired"]), ("pause_pending", "pause"))
                self.assertEqual(self.control.dispatch(JOB)["receipts"], [])
            finally:
                release.set()
            stopped = worker.result(timeout=5)
        self.assertEqual(stopped["state"], "paused")
        self.assertEqual([r["step"] for r in stopped["receipts"]], ["runtime"])
        self.assertEqual(self.control.dispatch(JOB)["state"], "paused")
        self.assertEqual(self.control.resume(JOB)["next_step"], "capacity")
        middle = self.control.dispatch(JOB)
        self.assertEqual(len(middle["receipts"]), 2, "dispatch must perform only one step")
        finished = self.control.dispatch(JOB)
        self.assertEqual(finished["state"], "complete")
        self.assertEqual([r["step"] for r in finished["receipts"]], list(STEPS))
        self.assertFalse(finished["inference_used"])

    def test_real_process_interruption_expiry_and_resume_preserve_completed_receipt(self):
        self.control.start(JOB)
        first = self.control.dispatch(JOB)["receipts"][0]
        child = """
import os
import sys
from unittest.mock import patch
from scripts.odin_itinerary import Itinerary
from scripts.odin_windows_run_control import RunControl

with patch.object(Itinerary, "_probe", side_effect=lambda *_: os._exit(24)):
    RunControl(sys.argv[1]).dispatch(sys.argv[2])
"""
        result = subprocess.run([sys.executable, "-B", "-c", child, str(self.root), JOB],
                                capture_output=True, timeout=12, check=False)
        self.assertEqual(result.returncode, 24, result.stderr.decode(errors="replace"))
        recovered = RunControl(self.root)
        after = recovered.status(JOB)
        self.assertEqual(after["receipts"], [first])
        self.assertEqual(after["current_step"], "capacity")
        future = time.time() + LEASE_SECONDS + 2
        with patch("scripts.odin_windows_run_control.time.time", return_value=future):
            expired = recovered.status(JOB)
            self.assertEqual(expired["state"], "recovery_required")
            self.assertTrue(expired["expired_claim"])
            self.assertEqual(recovered.pause(JOB)["state"], "paused")
            self.assertEqual(recovered.resume(JOB)["state"], "recovery_required")
            mid = recovered.dispatch(JOB)
            self.assertEqual(mid["receipts"][0], first)
            finish = recovered.dispatch(JOB)
        self.assertEqual([r["step"] for r in finish["receipts"]], list(STEPS))

    def test_lost_completion_response_does_not_run_another_probe(self):
        before = self.control.start(JOB)["receipts"]
        for _ in STEPS[:-1]:
            before = self.control.dispatch(JOB)["receipts"]

        # Exit after the last receipt reached disk, before returning a result.
        child = """
import os
import sys
from scripts.odin_windows_run_control import RunControl

result = RunControl(sys.argv[1]).dispatch(sys.argv[2])
os._exit(25 if result["state"] == "complete" else 26)
"""
        result = subprocess.run([sys.executable, "-B", "-c", child, str(self.root), JOB],
                                capture_output=True, timeout=12, check=False)
        self.assertEqual(result.returncode, 25, result.stderr.decode(errors="replace"))
        self.assertEqual(result.stdout, b"")
        reopened = RunControl(self.root)
        receipt = reopened.status(JOB)
        self.assertEqual(receipt["state"], "complete")
        self.assertEqual(receipt["receipts"][:-1], before)
        self.assertEqual([row["step"] for row in receipt["receipts"]], list(STEPS))
        self.assertEqual(receipt["last_receipt"]["evidence"],
                         {"ordered_prior_receipts": len(STEPS) - 1, "prior_checks_passed": True})

        # Independently count real admission to the probe, not just journal rows.
        with patch.object(Itinerary, "_probe", autospec=True) as replay:
            for action in (reopened.start, reopened.resume, reopened.dispatch, reopened.status):
                observed = action(JOB)
                self.assertEqual(observed["state"], "complete")
                self.assertEqual(observed["receipts"], receipt["receipts"])
            replay.assert_not_called()

    def test_expired_worker_cannot_commit_over_recovered_step(self):
        self.control.start(JOB)
        with patch("scripts.odin_windows_run_control.time.time", return_value=100):
            _, old = self.control._claim(JOB)
        with patch("scripts.odin_windows_run_control.time.time", return_value=100 + LEASE_SECONDS):
            _, new = self.control._claim(JOB)
            self.assertNotEqual(old[0], new[0])
            self.assertEqual(old[1], new[1])
            ok = self.control._complete(JOB, *new, "passed", {"fixture": "new"})
            stale = self.control._complete(JOB, *old, "passed", {"fixture": "old"})
        self.assertEqual(ok["receipts"], stale["receipts"])
        self.assertEqual(stale["receipts"][0]["evidence"], {"fixture": "new"})

    def test_concurrent_start_and_resume_only_commit_one_receipt_per_check(self):
        with ThreadPoolExecutor(max_workers=4) as worker:
            starts = list(worker.map(lambda _: RunControl(self.root).start(JOB), range(4)))
        self.assertTrue(all(item["job_id"] == JOB and not item["receipts"] for item in starts))
        self.control.pause(JOB)
        self.control.start(OTHER)
        with ThreadPoolExecutor(max_workers=4) as worker:
            list(worker.map(lambda _: RunControl(self.root).resume(JOB), range(4)))
            list(worker.map(lambda _: RunControl(self.root).dispatch(JOB), range(8)))
        self.control.dispatch(JOB)
        self.control.dispatch(JOB)
        self.control.dispatch(JOB)
        final = self.control.status(JOB)
        self.assertEqual([r["ordinal"] for r in final["receipts"]], [0, 1, 2])
        self.assertEqual(self.control.status(OTHER)["receipts"], [])
        self.assertEqual(self.control.resume(JOB)["state"], "complete")

    def test_failure_is_terminal_and_redacted(self):
        self.control.start(JOB)
        with patch.object(Itinerary, "_probe", side_effect=OSError("private path")):
            failed = self.control.dispatch(JOB)
        self.assertEqual(failed["state"], "failed")
        self.assertEqual(failed["last_receipt"]["evidence"], {"reason": "local_probe_unavailable"})
        self.assertNotIn("private path", json.dumps(failed))
        self.assertEqual(self.control.dispatch(JOB)["receipts"], failed["receipts"])
        self.control.start(OTHER)
        with patch.object(Itinerary, "_probe", side_effect=RuntimeError("private diagnostic")):
            unexpected = self.control.dispatch(OTHER)
        self.assertEqual(unexpected["last_receipt"]["evidence"], {"reason": "local_probe_internal_error"})
        self.assertNotIn("private diagnostic", json.dumps(unexpected))

    def test_invalid_id_and_cli_are_fail_closed(self):
        with self.assertRaises(ValueError):
            self.control.start("../escape")
        self.assertFalse(self.root.exists())
        with redirect_stderr(StringIO()), self.assertRaises(SystemExit):
            main(["dispatch", JOB, "--command", "arbitrary"])
        with patch("scripts.odin_windows_run_control.Path.home", return_value=self.root.parent):
            with redirect_stdout(StringIO()) as output:
                self.assertEqual(main(["status", JOB]), 2)
        self.assertEqual(json.loads(output.getvalue())["state"], "unavailable")


if __name__ == "__main__":
    unittest.main()
