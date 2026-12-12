"""The Workstation's single authenticated local readiness slot."""
from __future__ import annotations

import threading
import time
from datetime import datetime
from uuid import uuid4

from scripts.odin_itinerary import STEPS
from scripts.odin_windows_run_control import RunControl

TERMINAL = frozenset({"complete", "failed"})
RUNNABLE = frozenset({"pending", "recovery_required"})
REPEAT_DELAY_SECONDS = 10


class ReadinessConflict(RuntimeError):
    """The caller's displayed slot changed or is not ready for a new run."""


class ReadinessSlot:
    def __init__(self, directory):
        self.control = RunControl(directory)
        self.lock = threading.Lock()
        self.worker = None
        self.failed_dispatch = None

    def _latest(self):
        # No journal is created by status. This directory is private to the
        # one loopback process; the standalone CLI never uses this journal.
        try:
            with self.control._itinerary._transaction() as db:
                row = db.execute("SELECT job_id FROM windows_run_control ORDER BY rowid DESC LIMIT 1").fetchone()
        except FileNotFoundError:
            return None
        return self.control.status(row[0]) if row is not None else None

    def _active(self):
        return self.worker is not None

    def _can_start(self, current):
        if self._active():
            return False
        if current is None:
            return True
        if current["state"] not in TERMINAL:
            return False
        last_time = datetime.fromisoformat(current["last_receipt"]["recorded_at"]).timestamp()
        return time.time() - last_time >= REPEAT_DELAY_SECONDS

    def _present(self, current):
        if current is None:
            return {"state": "idle", "job_id": None, "can_start": True, "receipts": [],
                    "dispatcher": "idle", "inference_used": False}
        view = {**current, "can_start": self._can_start(current)}
        view["dispatcher"] = (
            "active" if self._active() else
            "unavailable" if self.failed_dispatch == current["job_id"] else "idle"
        )
        return view

    def _drain(self, job_id):
        failed = False
        try:
            # At most three dispatch attempts per explicit Start/Resume.
            # The controller independently enforces the pause/lease boundary.
            for _ in STEPS:
                self.control.dispatch(job_id)
                with self.lock:
                    if self.control.status(job_id)["state"] not in RUNNABLE:
                        self.worker = None
                        return
            with self.lock:
                self.worker = None
                return
        except BaseException:
            # Even a thread-level interruption must clear the admission flag.
            # Process-level termination is handled by the durable claim expiry.
            failed = True
        finally:
            if failed:
                with self.lock:
                    self.failed_dispatch = job_id
                    self.worker = None

    def _admit(self, view):
        if self._active() or view["state"] not in RUNNABLE:
            return
        self.failed_dispatch = None
        worker = threading.Thread(target=self._drain, args=(view["job_id"],), daemon=True)
        self.worker = worker
        try:
            worker.start()
        except RuntimeError:
            self.failed_dispatch = view["job_id"]
            self.worker = None

    def request(self, action, expected_job=None):
        with self.lock:
            current = self._latest()
            if action == "status":
                return self._present(current)
            if action not in {"start", "pause", "resume"}:
                raise ValueError("Invalid readiness action")
            live_id = current["job_id"] if current is not None else None
            if expected_job != live_id:
                raise ReadinessConflict("Readiness job changed; refresh its status.")
            if action == "start":
                if not self._can_start(current):
                    raise ReadinessConflict("Readiness already started or is cooling down.")
                current = self.control.start(uuid4().hex)
                self._admit(current)
            elif action == "pause" and live_id is not None:
                current = self.control.pause(live_id)
            elif action == "resume" and live_id is not None:
                current = self.control.resume(live_id)
                self._admit(current)
            else:
                raise ReadinessConflict("No readiness job is available.")
            return self._present(current)
