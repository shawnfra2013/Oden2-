"""One-shot Windows Workstation health evidence; never restarts or runs a model."""
from __future__ import annotations

import argparse
import json
import os
import queue
import sqlite3
import stat
import sys
import threading
import time
from contextlib import closing
from datetime import UTC, datetime
from http.client import HTTPConnection, HTTPException
from pathlib import Path

HOST = "127.0.0.1"
ENDPOINTS = {"workstation": (8765, "/api/health"), "model_listener": (18081, "/health")}
FRESH_FOR_SECONDS = 180
CHECK_TIMEOUT = 3
MAX_BODY = 8192
DB_NAME = "health.sqlite3"
CODES = frozenset({
    "ready", "listener_unreachable", "timeout", "http_not_ok", "oversized_response",
    "invalid_response", "unexpected_workstation", "workstation_not_ready",
    "provider_not_local", "local_ai_disabled", "local_ai_not_configured", "model_not_ready",
    "probe_error",
})


def _classify(component, payload):
    if not isinstance(payload, dict):
        return "invalid_response"
    if component == "model_listener":
        return "ready" if payload.get("status") == "ok" else "model_not_ready"
    if payload.get("service") != "odin-stage5" or payload.get("mode") != "isolated":
        return "unexpected_workstation"
    if payload.get("status") != "ready":
        return "workstation_not_ready"
    if payload.get("provider") != "local":
        return "provider_not_local"
    if payload.get("ai_enabled") is not True:
        return "local_ai_disabled"
    if payload.get("ai_configured") is not True:
        return "local_ai_not_configured"
    return "ready"


def _request(component):
    port, path = ENDPOINTS[component]
    try:
        with closing(HTTPConnection(HOST, port, timeout=CHECK_TIMEOUT)) as client:
            # Direct numeric loopback, no proxy, redirect-following, cookies or key headers.
            client.request("GET", path, headers={"Accept": "application/json"})
            response = client.getresponse()
            if response.status != 200:
                return "http_not_ok"
            data = response.read(MAX_BODY + 1)
        if len(data) > MAX_BODY:
            return "oversized_response"
        return _classify(component, json.loads(data))
    except TimeoutError:
        return "timeout"
    except (UnicodeDecodeError, ValueError, RecursionError, HTTPException):
        return "invalid_response"
    except OSError:
        return "listener_unreachable"


def _bounded_request(component):
    result = queue.Queue(maxsize=1)

    def read():
        try:
            code = _request(component)
        except Exception:
            # Explicit signal for unforeseen protocol or worker failure, no raw detail.
            code = "probe_error"
        result.put_nowait(code)

    try:
        threading.Thread(target=read, daemon=True).start()
    except RuntimeError:
        return "probe_error"
    try:
        return result.get(timeout=CHECK_TIMEOUT)
    except queue.Empty:
        # Overall time bound even if a peer trickles bytes between socket timeouts.
        return "timeout"


def _timestamp(epoch):
    return datetime.fromtimestamp(epoch, UTC).isoformat(timespec="seconds")


def _report(now, status, reason, *, checks=None, sample=None):
    return {"schema": 1, "checked_at": _timestamp(now), "status": status,
            "reason": reason, "sample_at": _timestamp(sample) if sample is not None else None,
            "checks": checks or {}, "inference": "not_tested"}


def _safe_node(path, *, directory):
    info = path.lstat()
    valid = stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode)
    if not valid or getattr(info, "st_file_attributes", 0) & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0):
        raise OSError("Unsafe health journal node")
    if os.name == "posix" and directory and (
            info.st_uid != os.getuid() or info.st_mode & 0o077):
        raise OSError("Health journal directory must be private")


class HealthJournal:
    """Atomic, bounded private state: latest probe, assessment and last problem."""

    def __init__(self, directory):
        self.directory = Path(directory)
        self.path = self.directory / DB_NAME

    def _connect(self):
        if os.name == "nt" and self.directory.anchor.startswith("\\\\"):
            raise OSError("UNC health journal is unsupported")
        self.directory.mkdir(exist_ok=True, mode=0o700)
        _safe_node(self.directory, directory=True)
        for suffix in ("", "-journal", "-wal", "-shm"):
            try:
                _safe_node(self.path.with_name(DB_NAME + suffix), directory=False)
            except FileNotFoundError:
                pass
        return sqlite3.connect(self.path, timeout=3, isolation_level=None)

    @staticmethod
    def _save(db, slot, epoch, payload):
        db.execute("INSERT INTO health VALUES(?,?,?) ON CONFLICT(slot) DO UPDATE "
                   "SET observed=excluded.observed, payload=excluded.payload "
                   "WHERE excluded.observed>=health.observed",
                   (slot, epoch, json.dumps(payload, sort_keys=True)))

    def record(self, action):
        checks = {k: _bounded_request(k) for k in ENDPOINTS} if action == "probe" else None
        now = int(time.time())
        with closing(self._connect()) as db, db:
            db.execute("PRAGMA synchronous = FULL")
            db.execute("BEGIN IMMEDIATE")
            db.execute("CREATE TABLE IF NOT EXISTS health "
                       "(slot TEXT NOT NULL PRIMARY KEY, observed INTEGER NOT NULL, payload TEXT NOT NULL)")
            if checks is not None:
                status = "ready" if all(x == "ready" for x in checks.values()) else "not_ready"
                report = _report(now, status, "endpoints_ready" if status == "ready" else
                                 "endpoint_check_failed", checks=checks, sample=now)
                self._save(db, "latest_probe", now, checks)
            else:
                report = self._assess(db, now)
                self._save(db, "latest_assessment", now, report)
            if report["status"] != "ready":
                self._save(db, "last_problem", now, report)
            report["last_problem"] = self._last_problem(db)
            return report

    @staticmethod
    def _last_problem(db):
        row = db.execute("SELECT observed,payload FROM health WHERE slot='last_problem'").fetchone()
        if row is None:
            return None
        try:
            epoch, payload = row
            saved = json.loads(payload)
            reason = saved.get("reason") if isinstance(saved, dict) else None
            if (type(epoch) is not int or not isinstance(reason, str) or reason not in {
                "endpoint_check_failed", "missing_observation", "stale_observation",
                "clock_skew", "invalid_observation",
            }):
                raise ValueError("Invalid problem receipt")
            checks = saved.get("checks")
            if not isinstance(checks, dict):
                raise ValueError("Invalid problem checks")
            return {"checked_at": _timestamp(epoch), "reason": reason,
                    "checks": {key: code for key, code in checks.items()
                               if key in ENDPOINTS and isinstance(code, str) and code in CODES}}
        except (ValueError, TypeError, OverflowError, OSError, RecursionError):
            return {"checked_at": None, "reason": "invalid_problem_receipt", "checks": {}}

    @staticmethod
    def _assess(db, now):
        row = db.execute("SELECT observed,payload FROM health WHERE slot='latest_probe'").fetchone()
        if row is None:
            return _report(now, "unverified", "missing_observation")
        observed, payload = row
        try:
            checks = json.loads(payload)
            if (type(observed) is not int or not 0 <= observed <= 253402300799 or
                    not isinstance(checks, dict) or checks.keys() != ENDPOINTS.keys() or
                    any(not isinstance(code, str) or code not in CODES for code in checks.values())):
                raise ValueError("Invalid observation")
            ready = all(code == "ready" for code in checks.values())
            if observed > now + 5:
                return _report(now, "unverified", "clock_skew", sample=observed)
            if now - observed > FRESH_FOR_SECONDS:
                return _report(now, "unverified", "stale_observation", sample=observed)
            return _report(now, "ready" if ready else "not_ready",
                           "endpoints_ready" if ready else "endpoint_check_failed",
                           checks=checks, sample=observed)
        except (ValueError, TypeError, OverflowError, OSError, RecursionError):
            return _report(now, "unverified", "invalid_observation")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("action", choices=("probe", "status"))
    args = parser.parse_args(argv)
    try:
        report = HealthJournal(Path.home() / ".odin-workstation-health").record(args.action)
    except (OSError, RuntimeError, ValueError, sqlite3.Error):
        report = _report(int(time.time()), "unverified", "journal_or_probe_unavailable")
    print(json.dumps(report, sort_keys=True))
    return {"ready": 0, "not_ready": 1, "unverified": 2}[report["status"]]


if __name__ == "__main__":
    sys.exit(main())
