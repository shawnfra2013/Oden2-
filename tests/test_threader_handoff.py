import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier

from scripts.threader_handoff import Handoff


BASE = "a" * 40
HEAD = "b" * 40
JOB = "1234" * 8
CONTRACT = {
    "schema": 1, "issue_number": 190, "base_sha": BASE,
    "allowed_paths": ["docs/HANDOFF.md"], "required_tests": ["odin_checks"],
    "acceptance_criteria": ["One documentation-only change passes CI."],
    "max_review_rounds": 0,
}
OBSERVED = {
    "issue_number": 190, "base_sha": BASE, "head_sha": HEAD,
    "changed_paths": ["docs/HANDOFF.md"], "tests": {"odin_checks": True},
    "review_round": 0,
}


class HandoffTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "jobs.sqlite"
        self.db = sqlite3.connect(self.path)
        self.addCleanup(self.db.close)
        self.jobs = Handoff(self.db)

    def test_duplicate_cannot_start_twice_after_reopen(self):
        self.jobs.plan(JOB, CONTRACT)
        self.assertTrue(self.jobs.claim(JOB))
        with sqlite3.connect(self.path) as second:
            store = Handoff(second)
            self.assertEqual(store.plan(JOB, CONTRACT)["phase"], "BUILDING")
            self.assertFalse(store.claim(JOB))
            with self.assertRaises(ValueError):
                store.plan(JOB, dict(CONTRACT, issue_number=191))

    def test_concurrent_claim_has_one_winner(self):
        self.jobs.plan(JOB, CONTRACT)
        start = Barrier(2)

        def worker():
            with sqlite3.connect(self.path) as connection:
                jobs = Handoff(connection)
                start.wait(timeout=3)
                return jobs.claim(JOB)

        with ThreadPoolExecutor(max_workers=2) as pool:
            submissions = [pool.submit(worker) for _ in range(2)]
            self.assertEqual(sorted(future.result(timeout=5) for future in submissions),
                             [False, True])

    def test_blocked_step_is_visible_and_never_restarts(self):
        self.jobs.plan(JOB, CONTRACT)
        self.jobs.claim(JOB)
        self.jobs.block(JOB)
        self.assertEqual(self.jobs.read(JOB)["phase"], "BLOCKED")
        self.assertFalse(self.jobs.claim(JOB))
        with self.assertRaises(ValueError):
            self.jobs.built(JOB, HEAD)

    def test_exact_head_and_required_checks(self):
        self.jobs.plan(JOB, CONTRACT)
        self.jobs.claim(JOB)
        self.jobs.built(JOB, HEAD)
        with self.assertRaises(ValueError):
            self.jobs.verify(JOB, dict(OBSERVED, head_sha="c" * 40))
        self.assertEqual(self.jobs.read(JOB)["phase"], "VERIFYING")
        self.assertEqual(self.jobs.verify(JOB, dict(OBSERVED, tests={}))["phase"], "FAIL")

    def test_lost_acknowledgement_returns_same_receipt(self):
        self.jobs.plan(JOB, CONTRACT)
        self.jobs.claim(JOB)
        self.jobs.built(JOB, HEAD)
        self.jobs.built(JOB, HEAD)
        receipt = self.jobs.verify(JOB, OBSERVED)
        self.assertEqual(receipt["phase"], "PASS")
        self.assertEqual(receipt["job_id"], JOB)
        self.assertFalse(receipt["evidence"]["evidence_authenticated"])
        with sqlite3.connect(self.path) as second:
            self.assertEqual(Handoff(second).verify(JOB, OBSERVED), receipt)
            with self.assertRaises(ValueError):
                Handoff(second).verify(JOB, dict(OBSERVED, tests={}))
