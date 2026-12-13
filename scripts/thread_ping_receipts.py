"""Bounded, transport-independent Thread ping ingest.

The caller must authenticate and reconcile the canonical job before using this
ledger. This module neither sends pings nor starts user or model work.
"""
import hashlib
import json
import re
import sqlite3

LANES = frozenset(("dev", "runner", "cloud", "model"))
STEPS = frozenset(("waiting", "ready", "blocked", "finished"))
OBSERVATIONS = frozenset(("sent", "delivered", "acted", "skipped"))


def _match(value, pattern):
    return isinstance(value, str) and re.fullmatch(pattern, value) is not None


def _time(value):
    if type(value) is not int or not 0 < value <= 253402300799:
        raise ValueError("Invalid observation time")
    return value


def open_ledger(path):
    db = sqlite3.connect(path, isolation_level=None)
    db.executescript("""
        PRAGMA foreign_keys=ON;
        CREATE TABLE IF NOT EXISTS thread_ping (
            id TEXT PRIMARY KEY, meta TEXT NOT NULL, created INTEGER NOT NULL,
            deadline INTEGER NOT NULL, action_due INTEGER NOT NULL,
            CHECK(deadline > created)
        );
        CREATE TABLE IF NOT EXISTS thread_ping_event (
            id TEXT NOT NULL REFERENCES thread_ping(id),
            kind TEXT NOT NULL, at INTEGER NOT NULL, evidence TEXT NOT NULL,
            PRIMARY KEY (id, kind)
        );
    """)
    return db


def expect(db, *, job, revision, attempt, sender, recipient, step,
           started, deadline, action_due=False):
    if (not _match(job, r"[a-f0-9]{32}") or not _match(revision, r"[a-f0-9]{40}")
            or type(attempt) is not int or not 1 <= attempt <= 16
            or not isinstance(sender, str) or not isinstance(recipient, str)
            or sender not in LANES or recipient not in LANES
            or not isinstance(step, str) or step not in STEPS
            or type(action_due) is not bool):
        raise ValueError("Invalid ping scope")
    identity = json.dumps([job, revision, attempt, sender, recipient, step],
                          separators=(",", ":"))
    ping_id = hashlib.sha256(identity.encode()).hexdigest()[:32]
    row = (ping_id, identity, _time(started), _time(deadline), int(action_due))
    if not 0 < deadline - started <= 3600:
        raise ValueError("Invalid deadline")
    db.execute("BEGIN IMMEDIATE")
    try:
        old = db.execute("SELECT * FROM thread_ping WHERE id=?", (ping_id,)).fetchone()
        if old is not None and old != row:
            raise ValueError("Conflicting replay")
        if old is None:
            db.execute("INSERT INTO thread_ping VALUES (?,?,?,?,?)", row)
        db.commit()
    except BaseException:
        db.rollback()
        raise
    return ping_id


def observe(db, ping_id, kind, observed_at, evidence):
    now = _time(observed_at)
    if (not _match(ping_id, r"[a-f0-9]{32}") or not isinstance(kind, str)
            or kind not in OBSERVATIONS or not _match(evidence, r"[a-f0-9]{32,64}")):
        raise ValueError("Invalid observation")
    db.execute("BEGIN IMMEDIATE")
    try:
        item = db.execute("SELECT created FROM thread_ping WHERE id=?", (ping_id,)).fetchone()
        events = dict((k, (t, e)) for k, t, e in db.execute(
            "SELECT kind,at,evidence FROM thread_ping_event WHERE id=?", (ping_id,)))
        if not item or now < item[0]:
            raise ValueError("Unknown or premature observation")
        old = events.get(kind)
        if old:
            if old[1] != evidence:
                raise ValueError("Conflicting evidence")
            now = old[0]
        else:
            prior = {"delivered": "sent", "acted": "delivered"}.get(kind)
            if (prior and (prior not in events or now < events[prior][0])
                    or "skipped" in events or kind == "skipped" and "sent" in events):
                raise ValueError("Out-of-order observation")
            db.execute("INSERT INTO thread_ping_event VALUES (?,?,?,?)",
                       (ping_id, kind, now, evidence))
        db.commit()
    except BaseException:
        db.rollback()
        raise
    return {"ping_id": ping_id, "kind": kind, "recorded_at": now, "evidence": evidence}


def check_deadline(db, ping_id, observed_at):
    """Record one actionable incident, preserving later matching evidence."""
    now = _time(observed_at)
    if not _match(ping_id, r"[a-f0-9]{32}"):
        raise ValueError("Invalid ping")
    db.execute("BEGIN IMMEDIATE")
    try:
        item = db.execute(
            "SELECT deadline,action_due FROM thread_ping WHERE id=?", (ping_id,)).fetchone()
        if not item:
            raise ValueError("Unknown ping")
        deadline, action_due = item
        events = dict(db.execute("SELECT kind,at FROM thread_ping_event WHERE id=?", (ping_id,)))
        incident = next((k for k in ("not_sent", "missing_delivery", "missing_action")
                         if k in events), None)
        if not incident and now >= deadline and "skipped" not in events:
            if events.get("sent", deadline + 1) > deadline:
                incident = "not_sent"
            elif events.get("delivered", deadline + 1) > deadline:
                incident = "missing_delivery"
            elif action_due and events.get("acted", deadline + 1) > deadline:
                incident = "missing_action"
            if incident:
                db.execute("INSERT INTO thread_ping_event VALUES (?,?,?,?)",
                           (ping_id, incident, now, ""))
        db.commit()
    except BaseException:
        db.rollback()
        raise
    return incident
