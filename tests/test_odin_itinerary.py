"""Acceptance tests for the local read-only itinerary pilot."""
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
from pathlib import Path
from unittest.mock import patch

from scripts.odin_itinerary import Itinerary, PLAN, STEPS, main

JOB = "a" * 32
OTHER = "b" * 32


class ItineraryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.directory = Path(self.temp.name) / "private"
        self.pilot = Itinerary(self.directory)

    def test_status_does_not_create_state(self):
        with self.assertRaises(FileNotFoundError):
            self.pilot.status(JOB)
        self.assertFalse(self.directory.exists())

    def test_enqueue_is_idempotent_and_job_snapshots_are_isolated(self):
        first = self.pilot.enqueue(JOB)
        self.assertEqual(first, self.pilot.enqueue(JOB))
        self.assertEqual(first["plan"], PLAN)
        self.assertEqual(first["state"], "pending")
        self.assertFalse(first["inference_used"])
        self.assertEqual(self.pilot.enqueue(OTHER)["receipts"], [])
        self.assertEqual(self.pilot.advance(JOB)["receipts"][0]["step"], STEPS[0])
        self.assertEqual(self.pilot.status(OTHER)["receipts"], [])

    def test_completed_replay_returns_same_receipts_without_repeating_probes(self):
        self.pilot.enqueue(JOB)
        state = self.pilot.run(JOB)
        self.assertEqual(state["state"], "complete")
        self.assertEqual([row["step"] for row in state["receipts"]], list(STEPS))
        self.assertEqual([row["ordinal"] for row in state["receipts"]], [0, 1, 2])
        self.assertEqual([row["state"] for row in state["receipts"]], ["passed"] * 3)
        self.assertEqual(state["receipts"][-1]["evidence"], {
            "ordered_prior_receipts": 2, "prior_checks_passed": True,
        })
        with patch.object(Itinerary, "_probe", side_effect=AssertionError("unexpected rerun")):
            other = Itinerary(self.directory)
            self.assertEqual(other.run(JOB), state)
            self.assertEqual(other.enqueue(JOB), state)

    def test_process_exit_before_commit_rolls_back_only_uncommitted_step(self):
        self.pilot.enqueue(JOB)
        self.pilot.advance(JOB)
        child = """
import os
import sys

from scripts.odin_itinerary import Itinerary

class ExitBeforeCommit(Itinerary):
    snapshot_count = 0

    def _snapshot(self, db, job_id):
        result = super()._snapshot(db, job_id)
        self.snapshot_count += 1
        if self.snapshot_count == 2:
            # The second snapshot is after INSERT, before closing the transaction.
            os._exit(23)
        return result

ExitBeforeCommit(sys.argv[1]).advance(sys.argv[2])
"""
        result = subprocess.run([sys.executable, "-B", "-c", child, str(self.directory), JOB],
                                capture_output=True, timeout=15, check=False)
        self.assertEqual(result.returncode, 23, result.stderr.decode(errors="replace"))
        resumed = Itinerary(self.directory)
        self.assertEqual([r["step"] for r in resumed.status(JOB)["receipts"]], ["runtime"])
        self.assertEqual([r["step"] for r in resumed.run(JOB)["receipts"]], list(STEPS))

    def test_concurrent_runners_evaluate_each_probe_once(self):
        self.pilot.enqueue(JOB)
        calls = []
        real_probe = Itinerary._probe

        def track(pilot, step, prior_receipts):
            calls.append(step)
            return real_probe(pilot, step, prior_receipts)

        with patch.object(Itinerary, "_probe", track), ThreadPoolExecutor(max_workers=2) as workers:
            states = list(workers.map(lambda _: Itinerary(self.directory).run(JOB), (0, 1)))
        self.assertEqual(calls, list(STEPS))
        self.assertEqual(states[0], states[1])
        self.assertEqual(states[0]["state"], "complete")

    def test_probe_failure_is_sanitized_and_terminal(self):
        self.pilot.enqueue(JOB)
        with patch.object(Itinerary, "_probe", side_effect=OSError("private local details")):
            failed = self.pilot.advance(JOB)
        self.assertEqual(failed["state"], "failed")
        self.assertEqual(failed["receipts"][0]["evidence"], {"reason": "local_probe_unavailable"})
        self.assertNotIn("private local details", json.dumps(failed))
        self.assertEqual(self.pilot.run(JOB), failed)

    def test_journal_limit_allows_idempotent_resume(self):
        with patch("scripts.odin_itinerary.MAX_JOBS", 1):
            state = self.pilot.enqueue(JOB)
            self.assertEqual(self.pilot.enqueue(JOB), state)
            with self.assertRaisesRegex(ValueError, "limit"):
                self.pilot.enqueue(OTHER)

    def test_invalid_input_and_unsafe_state_are_not_used(self):
        with self.assertRaises(ValueError):
            self.pilot.enqueue("../state")
        self.assertFalse(self.directory.exists())
        self.directory.write_text("not a directory", encoding="utf-8")
        with self.assertRaises((OSError, sqlite3.Error)):
            self.pilot.enqueue(JOB)
        self.assertEqual(self.directory.read_text(encoding="utf-8"), "not a directory")

    @unittest.skipUnless(os.name == "posix", "POSIX private directory and symlink checks")
    def test_refuses_links_and_nonprivate_posix_state_directory(self):
        self.directory.mkdir(mode=0o755)
        self.directory.chmod(0o755)
        with self.assertRaises(OSError):
            self.pilot.enqueue(JOB)
        self.directory.chmod(0o700)
        target = Path(self.temp.name) / "unrelated.db"
        target.write_text("unchanged", encoding="utf-8")
        self.pilot.path.symlink_to(target)
        with self.assertRaises(OSError):
            self.pilot.enqueue(JOB)
        self.assertEqual(target.read_text(encoding="utf-8"), "unchanged")

    def test_cli_takes_only_fixed_action_and_job_id(self):
        with redirect_stderr(StringIO()), self.assertRaises(SystemExit):
            main(["run", JOB, "--path", "elsewhere"])
        with redirect_stderr(StringIO()), self.assertRaises(SystemExit):
            main(["arbitrary", JOB])
        with patch("scripts.odin_itinerary.Path.home", return_value=Path(self.temp.name)):
            with redirect_stdout(StringIO()) as output:
                self.assertEqual(main(["enqueue", JOB]), 0)
            self.assertEqual(json.loads(output.getvalue())["job_id"], JOB)


if __name__ == "__main__":
    unittest.main()
