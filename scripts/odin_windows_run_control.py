"""Operator readiness run control. Dispatch is explicit and performs one fixed probe."""
from __future__ import annotations

import argparse
import json
import secrets
import sqlite3
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

from scripts.odin_itinerary import Itinerary, MAX_JOBS, PLAN, STEPS, utc_now

LEASE_SECONDS = 20
SCHEMA = """
CREATE TABLE IF NOT EXISTS windows_run_control (
    job_id TEXT PRIMARY KEY NOT NULL REFERENCES itinerary_jobs(id),
    desired TEXT NOT NULL CHECK(desired IN ('run', 'pause')),
    claim TEXT,
    claimed_at INTEGER,
    claim_ordinal INTEGER,
    CHECK((claim IS NULL AND claimed_at IS NULL AND claim_ordinal IS NULL)
          OR (claim IS NOT NULL AND claimed_at IS NOT NULL AND claim_ordinal BETWEEN 0 AND 2))
)
"""


def _timestamp(epoch):
    return datetime.fromtimestamp(epoch, UTC).isoformat(timespec="seconds")


class RunControl:
    """Backend interface; call only from an authenticated operator surface."""

    def __init__(self, directory):
        # Use a dedicated directory, never the standalone itinerary pilot's one.
        self._itinerary = Itinerary(directory)

    @staticmethod
    def _active_claim(control, now):
        return (control["claim"] is not None
                and control["claimed_at"] - 5 <= now < control["claimed_at"] + LEASE_SECONDS)

    def _view(self, db, job_id, now):
        record = self._itinerary._snapshot(db, job_id)
        control = db.execute("SELECT * FROM windows_run_control WHERE job_id=?", (job_id,)).fetchone()
        if control is None:
            raise KeyError("Controlled run not found")
        next_index = len(record["receipts"])
        terminal = record["state"] in {"complete", "failed"}
        claimed = control["claim"] is not None
        active = self._active_claim(control, now)
        if claimed and (terminal or control["claim_ordinal"] != next_index):
            raise ValueError("Invalid active run claim")
        paused = control["desired"] == "pause"
        next_step = STEPS[next_index] if not terminal else None
        if terminal:
            state = record["state"]
        elif active:
            state = "pause_pending" if paused else "step_claimed"
        elif paused:
            state = "paused"
        elif claimed:
            state = "recovery_required"
        else:
            state = "pending"
        return {
            **record, "state": state, "desired": control["desired"],
            "checked_at": _timestamp(now),
            "current_step": next_step if active else None,
            "next_step": next_step if not active else None,
            "claim_expires_at": _timestamp(control["claimed_at"] + LEASE_SECONDS) if claimed else None,
            "expired_claim": claimed and not active,
            "last_receipt": record["receipts"][-1] if record["receipts"] else None,
        }

    def start(self, job_id):
        """Register a new job or return the existing job, without unfencing pause."""
        self._itinerary._job_id(job_id)
        with self._itinerary._transaction(write=True, create=True) as db:
            db.execute(SCHEMA)
            if db.execute("SELECT 1 FROM itinerary_jobs WHERE id=?", (job_id,)).fetchone() is None:
                if db.execute("SELECT count(*) FROM itinerary_jobs").fetchone()[0] >= MAX_JOBS:
                    raise ValueError("Run journal limit reached")
                db.execute("INSERT INTO itinerary_jobs VALUES(?,?,?)", (job_id, PLAN, utc_now()))
            db.execute("INSERT OR IGNORE INTO windows_run_control(job_id,desired) VALUES(?,'run')",
                       (job_id,))
            return self._view(db, job_id, int(time.time()))

    def status(self, job_id):
        self._itinerary._job_id(job_id)
        with self._itinerary._transaction() as db:
            return self._view(db, job_id, int(time.time()))

    def _set_desired(self, job_id, desired):
        self._itinerary._job_id(job_id)
        with self._itinerary._transaction(write=True) as db:
            now = int(time.time())
            current = self._view(db, job_id, now)
            if current["state"] in {"complete", "failed"}:
                return current
            db.execute("UPDATE windows_run_control SET desired=? WHERE job_id=?", (desired, job_id))
            return self._view(db, job_id, now)

    def pause(self, job_id):
        return self._set_desired(job_id, "pause")

    def resume(self, job_id):
        return self._set_desired(job_id, "run")

    def _claim(self, job_id):
        with self._itinerary._transaction(write=True) as db:
            now = int(time.time())  # Read the clock after locking, not before a queued wait.
            current = self._view(db, job_id, now)
            if current["state"] not in {"pending", "recovery_required"}:
                return current, None
            token = secrets.token_hex(16)
            slot = len(current["receipts"])
            db.execute("UPDATE windows_run_control SET claim=?,claimed_at=?,claim_ordinal=? WHERE job_id=?",
                       (token, now, slot, job_id))
            return current, (token, slot)

    def _complete(self, job_id, token, slot, state, evidence):
        with self._itinerary._transaction(write=True) as db:
            now = int(time.time())
            control = db.execute("SELECT * FROM windows_run_control WHERE job_id=?", (job_id,)).fetchone()
            if (control is not None and control["claim"] == token and control["claim_ordinal"] == slot
                    and self._active_claim(control, now)):
                # Receipt and clearing the lease are one transaction. A stale
                # worker cannot overwrite a newer claim, even after recovery.
                db.execute("INSERT INTO itinerary_receipts VALUES(?,?,?,?,?,?)",
                           (job_id, slot, STEPS[slot], state, json.dumps(evidence, sort_keys=True), utc_now()))
                db.execute("UPDATE windows_run_control SET claim=NULL,claimed_at=NULL,claim_ordinal=NULL "
                           "WHERE job_id=?", (job_id,))
            return self._view(db, job_id, now)

    def dispatch(self, job_id):
        """Claim and evaluate at most one fixed read-only step, then record it."""
        self._itinerary._job_id(job_id)
        before, claim = self._claim(job_id)
        if claim is None:
            return before
        token, slot = claim
        try:
            evidence = self._itinerary._probe(STEPS[slot], before["receipts"])
            state = "passed"
        except OSError:
            evidence = {"reason": "local_probe_unavailable"}
            state = "failed"
        except Exception:
            evidence = {"reason": "local_probe_internal_error"}
            state = "failed"
        return self._complete(job_id, token, slot, state, evidence)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("action", choices=("start", "pause", "resume", "status", "dispatch"))
    parser.add_argument("job_id", help="32 lowercase hexadecimal characters")
    args = parser.parse_args(argv)
    try:
        control = RunControl(Path.home() / ".odin-workstation-run-control")
        methods = {"start": control.start, "pause": control.pause, "resume": control.resume,
                   "status": control.status, "dispatch": control.dispatch}
        result = methods[args.action](args.job_id)
    except (OSError, ValueError, TypeError, OverflowError, KeyError, sqlite3.Error):
        print(json.dumps({"schema": 1, "state": "unavailable", "reason": "run_journal_unavailable",
                          "inference_used": False, "checked_at": utc_now()}, sort_keys=True))
        return 2
    print(json.dumps(result, sort_keys=True))
    return 1 if result["state"] == "failed" else 0


if __name__ == "__main__":
    sys.exit(main())
