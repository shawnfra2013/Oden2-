import unittest

from stage5.thread_job_status import BENCHMARK_BASE, project_benchmark

JOB = "a" * 32
PLAN = {"id": JOB, "issue": 222, "base": BENCHMARK_BASE, "path": "index.html", "repairs": 1}
A, B = "b" * 64, "c" * 64


def event(seq, role, kind, run=None, digest=None, receipt=None):
    return {"seq": seq, "at": 100 + seq, "actor": role, "kind": kind,
            "job": JOB, "run": run, "digest": digest, "receipt": receipt}


class BenchmarkStatusTests(unittest.TestCase):
    def setUp(self):
        self.queued = event(1, "O", "queued")
        self.claim = event(2, "B", "claimed", "19")
        self.candidate = event(3, "B", "candidate", "19", A)
        self.passed = event(4, "C", "passed", "19", A, "38")

    def test_normal_projection_and_receipt(self):
        self.assertEqual(project_benchmark(PLAN, [self.queued], 101)["counts"]["queued"], 1)
        events = [self.queued, self.claim, self.candidate]
        self.assertEqual(project_benchmark(PLAN, events, 104)["counts"]["running"], 1)
        out = project_benchmark(PLAN, events + [self.passed], 105)
        self.assertEqual(out["counts"]["completed"], 1)
        self.assertEqual(out["receipt"], {"id": "38", "at": 104, "run_id": "19"})

    def test_conflicting_replay_and_duplicate_claim(self):
        events = [self.queued, self.claim]
        self.assertEqual(project_benchmark(PLAN, events, 105), project_benchmark(PLAN, events + [self.claim], 105))
        for bad in ({**self.claim, "at": 104}, event(3, "B", "claimed", "19")):
            with self.assertRaises(ValueError):
                project_benchmark(PLAN, events + [bad], 105)

    def test_reject_scope_unauthorized_events_and_wrong_evidence(self):
        for changes in ({"issue": 223}, {"path": "../index.html"}, {"repairs": 2}, {"base": "d" * 40}):
            with self.assertRaises(ValueError):
                project_benchmark({**PLAN, **changes}, [self.queued], 104)
        for changes in ({"job": "f" * 32}, {"actor": "B"}, {"run": "20"},
                        {"digest": B}, {"receipt": None}, {"seq": 6}, {"at": 98}):
            with self.assertRaises(ValueError):
                project_benchmark(PLAN, [self.queued, self.claim, self.candidate,
                               {**self.passed, **changes}], 105)

    def test_one_revision_invalidates_old_candidate_and_terminal_is_final(self):
        events = [self.queued, self.claim, self.candidate,
                  event(4, "C", "changes_requested", "19", A),
                  event(5, "O", "revision", "19", A), event(6, "B", "candidate", "19", B)]
        for bad in (event(7, "O", "revision", "19", B), event(7, "C", "passed", "19", A, "38")):
            with self.assertRaises(ValueError):
                project_benchmark(PLAN, events + [bad], 108)
        failed = event(7, "C", "failed", "19", B, "39")
        self.assertEqual(project_benchmark(PLAN, events + [failed], 108)["counts"]["failed"], 1)
        with self.assertRaises(ValueError):
            project_benchmark(PLAN, events + [failed, event(8, "C", "passed", "19", B, "40")], 108)

    def test_blocked_and_stale_remain_distinct(self):
        self.assertEqual(project_benchmark(PLAN, [self.queued, event(2, "O", "blocked")], 103)
                         ["counts"]["blocked"], 1)
        out = project_benchmark(PLAN, [self.queued, self.claim, self.candidate, self.passed, self.passed], 150)
        self.assertEqual(out["state"], "stale")
        self.assertNotIn("counts", out)
        self.assertEqual(out["receipt"]["id"], "38")
