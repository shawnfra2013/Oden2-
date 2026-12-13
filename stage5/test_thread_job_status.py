import unittest

from thread_job_status import validate_snapshot


class ThreadJobStatusTests(unittest.TestCase):
    def test_fresh_state_distinguishes_real_empty_from_in_progress(self):
        snap = {"schema": 1, "observed_at": 1000, "jobs": []}
        result = validate_snapshot(snap, 1000)
        self.assertEqual(result["state"], "fresh")
        self.assertEqual(sum(result["counts"].values()), 0)
        snap["jobs"] = [{"id": digit * 32, "state": state, "run_id": run_id}
                        for digit, state, run_id in (
                            ("a", "queued", None), ("b", "running", "42"),
                            ("c", "blocked", None), ("d", "failed", "43"),
                            ("e", "completed", "44"))]
        result = validate_snapshot(snap, 1004)
        self.assertEqual(result["counts"], dict.fromkeys(result["counts"], 1))
        self.assertEqual(result["jobs"][1]["run_id"], "42")

    def test_stale_and_invalid_feed_cannot_echo_counts(self):
        snap = {"schema": 1, "observed_at": 1000, "jobs": []}
        self.assertEqual(validate_snapshot(snap, 1046), {"state": "stale", "observed_at": 1000, "receipt": None})
        self.assertEqual(validate_snapshot(snap, 994), {"state": "unavailable"})
        job = {"id": "a" * 32, "state": "running", "run_id": "42"}
        for jobs in ([job, job], [dict(job, run_id=None)], [dict(job, run_id="https://untrusted.test")],
                     [dict(job, state="PASS")], [dict(job, token="redacted-fixture")]):
            with self.assertRaises(ValueError):
                validate_snapshot(dict(snap, jobs=jobs), 1000)

    def test_expired_receipt_is_history_without_live_counts_or_jobs(self):
        job = {"id": "a" * 32, "state": "completed", "run_id": "42"}
        receipt = {"id": "51", "at": 998, "run_id": "42"}
        snap = {"schema": 1, "observed_at": 1000, "jobs": [job], "receipt": receipt}
        self.assertEqual(validate_snapshot(snap, 1045)["counts"]["completed"], 1)
        self.assertEqual(validate_snapshot(snap, 1046),
                         {"state": "stale", "observed_at": 1000, "receipt": receipt})
        with self.assertRaises(ValueError):
            validate_snapshot(dict(snap, receipt=dict(receipt, run_id="43")), 1046)

    def test_receipt_rejects_ambiguous_run_even_if_only_one_job_is_terminal(self):
        done = {"id": "a" * 32, "state": "completed", "run_id": "42"}
        sibling = {"id": "b" * 32, "state": "running", "run_id": "42"}
        snap = {"schema": 1, "observed_at": 1000, "jobs": [done, sibling]}
        self.assertEqual(validate_snapshot(snap, 1001)["counts"]["running"], 1)
        snap["receipt"] = {"id": "51", "at": 998, "run_id": "42"}
        with self.assertRaisesRegex(ValueError, "exactly one job"):
            validate_snapshot(snap, 1001)
        snap["jobs"][1] = dict(sibling, run_id="43")
        self.assertEqual(validate_snapshot(snap, 1001)["receipt"]["run_id"], "42")
