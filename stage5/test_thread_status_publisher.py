import unittest

from thread_job_status import validate_snapshot
from thread_status_publisher import (
    JOB, REPO, REPO_ID, SOURCE_HEAD, TITLE, WORKFLOW_ID, WORKFLOW_PATH, build_status,
)


class PublisherTests(unittest.TestCase):
    def test_only_matching_run_and_receipt_can_complete(self):
        sha = "a" * 40
        run = dict(id=123, workflow_id=WORKFLOW_ID, path=WORKFLOW_PATH + "@main", event="workflow_dispatch",
                   display_title=TITLE, head_branch="main", head_sha=sha, run_attempt=1,
                   actor={"login": "shawnfra2013"}, repository={"id": REPO_ID},
                   head_repository={"id": REPO_ID}, status="queued")
        def state(evidence, receipt=None):
            return validate_snapshot(
                build_status("123", sha, evidence, receipt, 1000), 1000
            )["jobs"][0]["state"]
        self.assertEqual(state(run), "queued")
        self.assertEqual(state(dict(run, status="in_progress")), "running")
        complete = dict(run, status="completed", conclusion="success")
        self.assertEqual(state(complete), "blocked")
        receipt = dict(id=456, created_at="1970-01-01T00:16:00Z", body=f"threader-check-only:v2:{JOB}:123:{SOURCE_HEAD}:PASS",
                       issue_url=f"https://api.github.com/repos/{REPO}/issues/2",
                       user={"login": "github-actions[bot]"})
        self.assertEqual(state(complete, receipt), "completed")
        result = build_status("123", sha, complete, receipt, 1000)
        self.assertEqual(validate_snapshot(result, 1000)["receipt"],
                         {"id": "456", "at": 960, "run_id": "123"})
        with self.assertRaises(ValueError):
            validate_snapshot(dict(result, receipt={"id": "456", "at": 960, "run_id": "124"}), 1000)
        self.assertEqual(state(complete, dict(receipt, user={"login": "untrusted"})), "blocked")
        failure = dict(complete, conclusion="failure")
        self.assertEqual(state(failure, receipt), "blocked")
        self.assertEqual(state(failure, dict(receipt, body=receipt["body"][:-4] + "FAIL")), "failed")
        for changed in (dict(run, id=124), dict(run, display_title="other"), dict(run, run_attempt=2),
                        dict(run, head_sha="b" * 40), dict(run, workflow_id=1),
                        dict(run, path=WORKFLOW_PATH + "@other")):
            with self.assertRaises(ValueError):
                state(changed)
