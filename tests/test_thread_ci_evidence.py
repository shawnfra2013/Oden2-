import unittest
from scripts.thread_ci_evidence import evaluate_ci


class CompletionEvidenceTests(unittest.TestCase):
    head = "a" * 40
    at = "2026-12-14T15:00:00Z"
    later = "2026-12-14T15:01:00Z"

    def run_record(self, **overrides):
        return dict(dict(workflow_id=3, id=42, run_attempt=2, head_sha=self.head,
                         event="pull_request", repository={"id": 1}, head_repository={"id": 1},
                         pull_requests=[{"number": 8}], created_at=self.at, updated_at=self.later,
                         status="completed", conclusion="success"), **overrides)

    def check(self, *runs, expected=None):
        return evaluate_ci(repo_id=1, pr=8, head=self.head, admitted_at=self.at,
                           observed_at=self.later, expected=expected or {3: (42, 2)},
                           runs=list(runs))

    def test_pass_pending_and_fail(self):
        self.assertEqual(self.check(self.run_record()), "pass")
        self.assertEqual(self.check(), "pending")
        self.assertEqual(self.check(self.run_record(status="in_progress", conclusion=None)), "pending")
        self.assertEqual(self.check(self.run_record(), expected={3: (42, 2), 4: (43, 1)}), "pending")
        self.assertEqual(self.check(self.run_record(conclusion="failure")), "fail")

    def test_invalid_evidence(self):
        for data in ({"run_attempt": 1}, {"head_sha": "b" * 40}, {"head_repository": {"id": 2}},
                     {"repository": {"id": True}}, {"id": 99}, {"event": "push"},
                     {"pull_requests": [{"number": 2}]}, {"pull_requests": []},
                     {"pull_requests": [{"number": 8}, {"number": 9}]},
                     {"workflow_id": 4}, {"conclusion": "skipped"}, {"conclusion": "neutral"},
                     {"status": "completed", "conclusion": None},
                     {"created_at": "2026-12-13T15:00:00Z"},
                     {"updated_at": "2026-12-14T15:02:00Z"}):
            with self.subTest(data=data), self.assertRaises(ValueError):
                self.check(self.run_record(**data))
        with self.assertRaises(ValueError):
            self.check(self.run_record(), self.run_record(), expected={3: (42, 2), 4: (43, 1)})
