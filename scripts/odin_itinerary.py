"""Operator-only local itinerary pilot; fixed probes and private SQLite receipts."""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sqlite3
import stat
import sys
from contextlib import closing, contextmanager
from datetime import UTC, datetime
from pathlib import Path

PLAN = "local-readiness-v1"
STEPS = ("runtime", "capacity", "receipt_integrity")
MAX_JOBS = 1000
ID = re.compile(r"[0-9a-f]{32}\Z")
DB_NAME = "itinerary.sqlite3"
SCHEMA = """
    CREATE TABLE IF NOT EXISTS itinerary_jobs (
        id TEXT PRIMARY KEY NOT NULL,
        plan TEXT NOT NULL,
        created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS itinerary_receipts (
        job_id TEXT NOT NULL REFERENCES itinerary_jobs(id),
        ordinal INTEGER NOT NULL CHECK(ordinal BETWEEN 0 AND 2),
        step TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('passed', 'failed')),
        evidence TEXT NOT NULL,
        recorded_at TEXT NOT NULL,
        PRIMARY KEY(job_id, ordinal),
        UNIQUE(job_id, step)
    );
"""


def utc_now():
    return datetime.now(UTC).isoformat(timespec="seconds")


def _safe_state_node(path, *, directory):
    info = path.lstat()
    valid_type = stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode)
    if (not valid_type or getattr(info, "st_file_attributes", 0) &
            getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0)):
        raise OSError("Unsafe itinerary state node")
    if os.name == "posix" and directory and (
            info.st_uid != os.getuid() or info.st_mode & 0o077):
        raise OSError("Itinerary directory must be private")


class Itinerary:
    """One versioned, immutable plan; no handlers supplied by a job."""

    def __init__(self, directory):
        self.directory = Path(directory)
        self.path = self.directory / DB_NAME

    def _check_nodes(self, create=False):
        if os.name == "nt" and self.directory.anchor.startswith("\\\\"):
            raise OSError("UNC itinerary state is unsupported")
        if create:
            self.directory.mkdir(mode=0o700, exist_ok=True)
        _safe_state_node(self.directory, directory=True)
        for suffix in ("", "-journal", "-wal", "-shm"):
            node = self.path.with_name(DB_NAME + suffix)
            try:
                _safe_state_node(node, directory=False)
            except FileNotFoundError:
                if not suffix and not create:
                    raise

    @contextmanager
    def _transaction(self, *, write=False, create=False):
        self._check_nodes(create)
        mode = "rwc" if create else ("rw" if write else "ro")
        with closing(sqlite3.connect(self.path.absolute().as_uri() + "?mode=" + mode,
                                     uri=True, timeout=5, isolation_level=None)) as db:
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA foreign_keys = ON")
            if write:
                db.execute("PRAGMA synchronous = FULL")
            if create:
                db.executescript(SCHEMA)
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            try:
                yield db
                db.commit()
            except BaseException:
                db.rollback()
                raise

    @staticmethod
    def _job_id(job_id):
        if not isinstance(job_id, str) or not ID.fullmatch(job_id):
            raise ValueError("Job ID must be 32 lowercase hexadecimal characters")

    @staticmethod
    def _snapshot(db, job_id):
        job = db.execute("SELECT * FROM itinerary_jobs WHERE id=?", (job_id,)).fetchone()
        if job is None:
            raise KeyError("Itinerary not found")
        if job["plan"] != PLAN:
            raise ValueError("Unknown itinerary version")
        rows = db.execute("SELECT ordinal,step,state,evidence,recorded_at FROM itinerary_receipts "
                          "WHERE job_id=? ORDER BY ordinal", (job_id,)).fetchall()
        for i, row in enumerate(rows):
            if row["ordinal"] != i or row["step"] != STEPS[i] or (
                    row["state"] == "failed" and i != len(rows) - 1):
                raise ValueError("Invalid itinerary receipt order")
        receipts = [{**dict(row), "evidence": json.loads(row["evidence"])} for row in rows]
        state = ("failed" if receipts and receipts[-1]["state"] == "failed" else
                 "complete" if len(receipts) == len(STEPS) else "pending")
        return {"schema": 1, "job_id": job_id, "plan": PLAN, "state": state,
                "created_at": job["created_at"], "steps": list(STEPS), "receipts": receipts,
                "inference_used": False}

    def enqueue(self, job_id):
        self._job_id(job_id)
        with self._transaction(write=True, create=True) as db:
            if db.execute("SELECT 1 FROM itinerary_jobs WHERE id=?", (job_id,)).fetchone() is None:
                if db.execute("SELECT count(*) FROM itinerary_jobs").fetchone()[0] >= MAX_JOBS:
                    raise ValueError("Itinerary journal limit reached")
                db.execute("INSERT INTO itinerary_jobs VALUES(?,?,?)", (job_id, PLAN, utc_now()))
            return self._snapshot(db, job_id)

    def status(self, job_id):
        self._job_id(job_id)
        with self._transaction() as db:
            return self._snapshot(db, job_id)

    def _probe(self, step, prior_receipts):
        if step == "runtime":
            return {"os_family": os.name, "python": list(sys.version_info[:3]),
                    "sqlite": list(sqlite3.sqlite_version_info)}
        if step == "capacity":
            disk = shutil.disk_usage(self.directory)
            return {"total_mib": disk.total // (1024 ** 2),
                    "free_mib": disk.free // (1024 ** 2), "logical_cpus": os.cpu_count()}
        if step == "receipt_integrity":
            # This is local structural evidence, not external attestation.
            return {"ordered_prior_receipts": len(prior_receipts),
                    "prior_checks_passed": all(row["state"] == "passed" for row in prior_receipts)}
        raise ValueError("Unexpected itinerary step")

    def advance(self, job_id):
        """Execute at most one quick probe and commit its receipt atomically."""
        self._job_id(job_id)
        with self._transaction(write=True) as db:
            current = self._snapshot(db, job_id)
            if current["state"] != "pending":
                return current
            ordinal = len(current["receipts"])
            step = STEPS[ordinal]
            try:
                evidence = self._probe(step, current["receipts"])
                state = "passed"
            except OSError:
                # No exception text, paths, command output or secrets in receipts.
                evidence = {"reason": "local_probe_unavailable"}
                state = "failed"
            db.execute("INSERT INTO itinerary_receipts VALUES(?,?,?,?,?,?)",
                       (job_id, ordinal, step, state, json.dumps(evidence, sort_keys=True), utc_now()))
            return self._snapshot(db, job_id)

    def run(self, job_id):
        for _ in STEPS:
            current = self.advance(job_id)
            if current["state"] != "pending":
                return current
        return current


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("action", choices=("enqueue", "status", "step", "run"))
    parser.add_argument("job_id", help="32 lowercase hexadecimal characters; reuse to resume")
    args = parser.parse_args(argv)
    try:
        journal = Itinerary(Path.home() / ".odin-workstation-itinerary")
        operations = {"enqueue": journal.enqueue, "status": journal.status,
                      "step": journal.advance, "run": journal.run}
        result = operations[args.action](args.job_id)
    except (OSError, ValueError, KeyError, sqlite3.Error):
        print("Itinerary unavailable or invalid request.", file=sys.stderr)
        return 2
    print(json.dumps(result, sort_keys=True))
    return 1 if result["state"] == "failed" else 0


if __name__ == "__main__":
    raise SystemExit(main())
