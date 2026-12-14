import tempfile
from contextlib import closing
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from scripts.thread_ping_receipts import check_deadline, expect, handoff_gate, observe, open_ledger


class PingReceiptsTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "test.sqlite"
        self.db = open_ledger(self.path)
        self.addCleanup(self.db.close)
        self.defaults = dict(job="a"*32, revision="b"*40, attempt=1, sender="runner",
                             recipient="dev", step="waiting", started=100, deadline=110)
        self.ping = expect(self.db, **self.defaults)

    def test_delivery_ack_is_durable_and_replay_safe(self):
        observe(self.db, self.ping, "sent", 101, "c"*32)
        receipt = observe(self.db, self.ping, "delivered", 102, "d"*32)
        with closing(open_ledger(self.path)) as other:
            self.assertEqual(observe(other, self.ping, "delivered", 108, "d"*32), receipt)
            self.assertIsNone(check_deadline(other, self.ping, 120))
            with self.assertRaises(ValueError):
                observe(other, self.ping, "delivered", 108, "e"*32)

    def test_late_delivery_preserves_single_incident(self):
        observe(self.db, self.ping, "sent", 101, "c"*32)
        self.assertIsNone(check_deadline(self.db, self.ping, 109))
        self.assertEqual(check_deadline(self.db, self.ping, 110), "missing_delivery")
        observe(self.db, self.ping, "delivered", 112, "d"*32)
        self.assertEqual(check_deadline(self.db, self.ping, 118), "missing_delivery")
        self.assertEqual(self.db.execute(
            "SELECT at FROM thread_ping_event WHERE kind='missing_delivery'").fetchall(), [(110,)])

    def test_required_action_and_skipped_notifications(self):
        p = expect(self.db, **dict(self.defaults, step="ready", action_due=True))
        observe(self.db, p, "sent", 101, "c"*32)
        observe(self.db, p, "delivered", 102, "d"*32)
        self.assertEqual(check_deadline(self.db, p, 110), "missing_action")
        self.assertEqual(check_deadline(self.db, self.ping, 110), "not_sent")
        skip = expect(self.db, **dict(self.defaults, step="blocked"))
        observe(self.db, skip, "skipped", 103, "f"*32)
        self.assertIsNone(check_deadline(self.db, skip, 120))

    def test_mismatch_out_of_order_and_payload_rejected(self):
        with self.assertRaises(ValueError):
            expect(self.db, **dict(self.defaults, deadline=111))
        with self.assertRaises(ValueError):
            observe(self.db, self.ping, "delivered", 105, "c"*32)
        with self.assertRaises(ValueError):
            observe(self.db, self.ping, "sent", 105, "arbitrary log line")
        with self.assertRaises(ValueError):
            observe(self.db, "e"*32, "sent", 105, "c"*32)

    def test_parallel_duplicate_does_not_duplicate_receipt(self):
        observe(self.db, self.ping, "sent", 101, "c"*32)
        def ingest(_):
            db = open_ledger(self.path)
            try:
                return observe(db, self.ping, "delivered", 102, "d"*32)
            finally:
                db.close()
        with ThreadPoolExecutor(max_workers=4) as pool:
            receipts = list(pool.map(ingest, range(12)))
        self.assertTrue(all(r == receipts[0] for r in receipts))
        self.assertEqual(self.db.execute(
            "SELECT COUNT(*) FROM thread_ping_event WHERE kind='delivered'").fetchone(), (1,))



    def test_duplicate_ack_and_gate_remain_fast_under_writer_lock(self):
        observe(self.db, self.ping, "sent", 101, "c"*32)
        ack = observe(self.db, self.ping, "delivered", 102, "d"*32)
        with closing(open_ledger(self.path)) as reader:
            reader.execute("PRAGMA busy_timeout=0")
            self.db.execute("BEGIN IMMEDIATE")
            try:
                self.assertEqual(observe(reader, self.ping, "delivered", 104, "d"*32), ack)
                self.assertEqual(handoff_gate(reader, self.ping, 104)["delivery"], "PASS")
                with self.assertRaises(ValueError):
                    observe(reader, self.ping, "delivered", 104, "f"*32)
            finally:
                self.db.rollback()

    def test_gate_fails_closed_and_late_receipt_never_erases_incident(self):
        self.assertEqual(handoff_gate(self.db, "e"*32, 109)["delivery"], "UNVERIFIED")
        self.assertEqual(handoff_gate(self.db, self.ping, 109)["delivery"], "PENDING")
        observe(self.db, self.ping, "sent", 108, "c"*32)
        self.assertEqual(handoff_gate(self.db, self.ping, 110)["delivery"], "OVERDUE")
        check_deadline(self.db, self.ping, 110)
        observe(self.db, self.ping, "delivered", 111, "d"*32)
        self.assertEqual(handoff_gate(self.db, self.ping, 112),
                         {"delivery":"LATE", "action":"NOT_REQUIRED",
                          "incident":"missing_delivery"})
        self.assertEqual(handoff_gate(self.db, self.ping, 110)["delivery"], "OVERDUE")

    def test_gate_separates_delivery_from_required_action_and_job_completion(self):
        p = expect(self.db, **dict(self.defaults, step="ready", action_due=True))
        observe(self.db, p, "sent", 101, "c"*32)
        observe(self.db, p, "delivered", 102, "d"*32)
        self.assertEqual(handoff_gate(self.db, p, 108),
                         {"delivery":"PASS", "action":"PENDING", "incident":None})
        check_deadline(self.db, p, 111)
        observe(self.db, p, "acted", 112, "e"*32)
        self.assertEqual(handoff_gate(self.db, p, 115),
                         {"delivery":"PASS", "action":"LATE", "incident":"missing_action"})
        p = expect(self.db, **dict(self.defaults, step="blocked", action_due=True))
        observe(self.db, p, "skipped", 103, "e"*32)
        self.assertEqual(handoff_gate(self.db, p, 120),
                         {"delivery":"SKIPPED", "action":"SKIPPED", "incident":None})

    def test_repeat_flood_acks_only_once(self):
        observe(self.db, self.ping, "sent", 101, "c"*32)
        first = observe(self.db, self.ping, "delivered", 102, "d"*32)
        def burst(_):
            with closing(open_ledger(self.path)) as db:
                return all(observe(db, self.ping, "delivered", 104, "d"*32) == first
                           for _ in range(100))
        with ThreadPoolExecutor(max_workers=8) as pool:
            self.assertTrue(all(pool.map(burst, range(8))))
        self.assertEqual(self.db.execute(
            "SELECT COUNT(*) FROM thread_ping_event WHERE kind='delivered'").fetchone(), (1,))


    def test_uncommitted_delivery_cannot_pass_gate(self):
        observe(self.db, self.ping, "sent", 101, "c"*32)
        with closing(open_ledger(self.path)) as reader:
            self.db.execute("BEGIN IMMEDIATE")
            try:
                self.db.execute("INSERT INTO thread_ping_event VALUES (?,?,?,?)",
                                (self.ping, "delivered", 102, "d"*32))
                self.assertEqual(handoff_gate(reader, self.ping, 103)["delivery"], "PENDING")
            finally:
                self.db.rollback()
            self.assertEqual(handoff_gate(reader, self.ping, 110)["delivery"], "OVERDUE")
            observe(reader, self.ping, "delivered", 111, "d"*32)
            self.assertEqual(handoff_gate(self.db, self.ping, 112)["delivery"], "LATE")

    def test_typed_ping_requires_bridge_acceptance_before_delivery(self):
        p = expect(self.db, **self.defaults, category="iteration")
        self.assertNotEqual(p, self.ping)
        observe(self.db, p, "sent", 101, "c"*32)
        with self.assertRaises(ValueError):
            observe(self.db, p, "delivered", 102, "d"*32)
        self.assertEqual(check_deadline(self.db, p, 110), "missing_acceptance")
        observe(self.db, p, "accepted", 111, "e"*32)
        self.assertEqual(handoff_gate(self.db, p, 111)["delivery"], "OVERDUE")
        observe(self.db, p, "delivered", 112, "d"*32)
        gate = handoff_gate(self.db, p, 112)
        self.assertEqual((gate["category"], gate["acceptance"], gate["delivery"],
                          gate["response_status"], gate["incident"]),
                         ("iteration", "LATE", "LATE", "NOT_REQUIRED", "missing_acceptance"))

    def test_decline_closes_response_not_action_and_survives_restart(self):
        p = expect(self.db, **self.defaults, category="follow_up", action_due=True)
        for kind, at, evidence in (("sent", 101, "c"), ("accepted", 102, "d"),
                                   ("delivered", 103, "e"), ("declined", 104, "f")):
            observe(self.db, p, kind, at, evidence*32)
        with closing(open_ledger(self.path)) as reader:
            gate = handoff_gate(reader, p, 110)
            self.assertEqual((gate["response"], gate["response_status"], gate["action"]),
                             ("declined", "PASS", "OVERDUE"))
            self.assertIsNone(check_deadline(reader, p, 110))
            self.assertEqual(observe(reader, p, "declined", 110, "f"*32)["recorded_at"], 104)
            with self.assertRaises(ValueError):
                observe(reader, p, "acted", 110, "a"*32)

    def test_transport_acceptance_and_missing_response_distinguished(self):
        p = expect(self.db, **self.defaults, category="final", action_due=True)
        observe(self.db, p, "sent", 101, "c"*32)
        observe(self.db, p, "accepted", 102, "d"*32)
        self.assertEqual(handoff_gate(self.db, p, 102)["delivery"], "PENDING")
        observe(self.db, p, "delivered", 103, "e"*32)
        self.assertEqual(check_deadline(self.db, p, 110), "missing_action")
        observe(self.db, p, "not_applicable", 111, "f"*32)
        self.assertEqual(handoff_gate(self.db, p, 111)["response_status"], "LATE")
        self.assertEqual(check_deadline(self.db, p, 112), "missing_action")

    def test_invalid_categories_and_unexpected_responses_rejected(self):
        with self.assertRaises(ValueError):
            expect(self.db, **self.defaults, category="urgent")
        p = expect(self.db, **self.defaults, category="final")
        for kind, at, evidence in (("sent", 101, "c"), ("accepted", 102, "d"),
                                   ("delivered", 103, "e")):
            observe(self.db, p, kind, at, evidence*32)
        with self.assertRaises(ValueError):
            observe(self.db, p, "declined", 104, "f"*32)


if __name__ == "__main__":
    unittest.main()
