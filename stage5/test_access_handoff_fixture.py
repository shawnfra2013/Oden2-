"""Synthetic acceptance cases for the access handoff; no services or secrets."""
from dataclasses import asdict, replace
from threading import Barrier, Thread
import unittest

from access_handoff_fixture import AccessFixture, Approval, OPERATION, matches


class AccessHandoffTest(unittest.TestCase):
    def setUp(self):
        self.clock = 1000
        self.calls = 0
        self.fixture = AccessFixture(lambda: self.clock)
        self.request = {"request_id": "a" * 32, "operation": OPERATION, "expires_at": 1100}
        self.approval = Approval(OPERATION, 1100, "granted")

    def connector(self):
        self.calls += 1
        return True

    def run_request(self, request=None, connector=None):
        return self.fixture.run(
            self.request if request is None else request, lambda: self.approval, connector or self.connector
        )

    def test_success_replay_and_minimal_receipt(self):
        receipt = self.run_request()
        self.assertEqual(asdict(receipt), {"request_id": "a"*32, "checked_at": 1000, "status": "complete"})
        self.assertEqual(self.run_request().status, "duplicate")
        self.assertEqual(self.calls, 1)

    def test_missing_denied_expired_revoked_and_wrong_scope_never_call(self):
        for approval in (
            None, Approval(OPERATION, 1100, "denied"), Approval(OPERATION, 1000, "granted"),
            Approval(OPERATION, 1100, "revoked"), Approval("different_read", 1100, "granted"),
        ):
            with self.subTest(approval=approval):
                self.approval = approval
                self.assertEqual(self.run_request().status, "denied")
        self.assertEqual(self.calls, 0)

    def test_unknown_fields_untrusted_id_and_expiration_not_echoed(self):
        for changes in (
            {"credential": "synthetic-value"}, {"request_id": "synthetic-value"}, {"expires_at": 1000},
            {"operation": "some_other_operation"}, {"expires_at": 1301},
        ):
            with self.subTest(changes=changes):
                result = self.run_request(self.request | changes)
                self.assertEqual((result.status, result.request_id), ("invalid", ""))
                self.assertNotIn("synthetic-value", repr(result))
        self.assertEqual(self.calls, 0)

    def test_provider_errors_and_unexpected_results_not_reflected(self):
        def throws():
            raise RuntimeError("synthetic-provider-error-detail")

        first = self.run_request(connector=throws)
        second = self.run_request(self.request | {"request_id": "b"*32}, lambda: "synthetic-provider-value")
        self.assertEqual((first.status, second.status), ("unavailable", "unavailable"))
        self.assertNotIn("synthetic-provider", repr(first) + repr(second))

    def test_matching_requires_identity_success_and_freshness(self):
        ok = self.run_request()
        def valid(receipt, now=1001):
            return matches(self.request["request_id"], receipt, submitted_at=999, now=now)

        self.assertTrue(valid(ok))
        self.assertFalse(valid(replace(ok, request_id="b"*32)))
        self.assertFalse(valid(replace(ok, status="unavailable")))
        self.assertFalse(valid(replace(ok, checked_at=998)))
        self.assertFalse(valid(ok, now=1301))
        self.assertFalse(valid(ok, now=999))

    def test_concurrent_duplicate_calls_once(self):
        barrier = Barrier(2)
        results = []
        def run():
            barrier.wait(timeout=2)
            results.append(self.run_request().status)

        workers = [Thread(target=run) for _ in range(2)]
        for worker in workers:
            worker.start()
        for worker in workers:
            worker.join(timeout=3)
            self.assertFalse(worker.is_alive())
        self.assertCountEqual(results, ["complete", "duplicate"])
        self.assertEqual(self.calls, 1)
