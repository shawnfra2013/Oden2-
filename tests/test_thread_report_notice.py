"""Pure tests for notification hints and independently read report receipts."""
from copy import deepcopy
from datetime import UTC, datetime, timedelta
import unittest

from scripts.thread_report_notice import reconcile_notice


class ThreadReportNoticeTests(unittest.TestCase):
    def setUp(self):
        self.job = "a" * 32
        self.revision = "b" * 40
        self.now = datetime(2026, 12, 13, 11, 30, tzinfo=UTC)
        self.url = "https://github.com/shawnfra2013/Oden2-/actions/runs/42"
        self.event = {"schema": 1, "type": "thread.report.terminal", "event_id": self.job + ":terminal",
                      "job_id": self.job, "revision": self.revision, "phase": "done",
                      "receipt_id": self.job + ":report", "at": "2026-12-13T11:29:00.000Z"}
        self.report = {"schema": 1, "job_id": self.job, "revision": self.revision,
                       "phase": "done", "event": deepcopy(self.event), "checkpoint": self.job + ":evidence",
                       "result": {"id": self.job + ":report", "revision": self.revision,
                                  "status": "FAIL", "source_run_url": self.url},
                       "evidence": {"status": "FAIL", "run_url": self.url, "expected_main_revision": self.revision}}

    def check(self, event, report, **kw):
        return reconcile_notice(event, report, job_id=self.job, revision=self.revision,
                                **({"now": self.now} | kw))

    def test_ready_preserves_failure_and_dedupes_only_after_matching(self):
        result = self.check(self.event, self.report)
        self.assertEqual((result["status"], result["outcome"]), ("READY", "FAIL"))
        self.assertEqual(self.check(self.event, self.report, seen=[result["event_id"]])["status"], "DUPLICATE")
        self.assertEqual(self.check(self.event, None, seen=[result["event_id"]])["status"], "UNVERIFIED")

    def test_false_green_wrong_revision_and_wrong_result_are_rejected(self):
        for altered in ({"revision": "c" * 40},
                        {"result": {**self.report["result"], "status": "PASS"}},
                        {"result": {**self.report["result"], "id": self.job + ":other"}}):
            with self.subTest(altered=altered):
                self.assertEqual(self.check(self.event, self.report | altered)["status"], "REJECTED")

    def test_old_future_missing_or_unexpected_events_are_not_notifications(self):
        self.assertEqual(self.check(self.event, self.report, now=self.now + timedelta(hours=37))["status"],
                         "REJECTED")
        self.assertEqual(self.check(self.event, self.report, now=self.now - timedelta(minutes=2))["status"],
                         "REJECTED")
        self.assertEqual(self.check(self.event | {"body": "extra"}, self.report)["status"], "REJECTED")
        self.assertEqual(self.check(self.event, {"phase": "waiting"})["status"], "UNVERIFIED")

    def test_confirmed_timeout_requires_receipt_and_does_not_claim_success(self):
        event = self.event | {"phase": "unverified", "receipt_id": None}
        report = self.report | {"phase": "unverified", "event": event,
                                "result": None, "reason": "report_deadline_passed"}
        self.assertEqual(self.check(event, report)["outcome"], "UNVERIFIED")
        self.assertEqual(self.check(event, report | {"event": None})["status"], "REJECTED")
