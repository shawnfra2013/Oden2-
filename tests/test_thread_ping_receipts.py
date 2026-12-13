import tempfile
from contextlib import closing
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from scripts.thread_ping_receipts import check_deadline, expect, observe, open_ledger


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


if __name__ == "__main__":
    unittest.main()
