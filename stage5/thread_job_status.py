"""Read one bounded snapshot from a trusted local Thread status publisher.

This view never starts work or treats a completion ping as progress evidence.
"""
import json
import re
import stat
import time
from pathlib import Path

STATES = ("queued", "running", "blocked", "failed", "completed")
MAX_AGE = 45
MAX_BYTES = 16000


def validate_snapshot(raw, now):
    if (not isinstance(raw, dict) or set(raw) not in ({"schema", "observed_at", "jobs"},
                                                   {"schema", "observed_at", "jobs", "receipt"})
            or type(raw["schema"]) is not int or raw["schema"] != 1
            or type(raw["observed_at"]) is not int
            or not isinstance(raw["jobs"], list) or len(raw["jobs"]) > 20):
        raise ValueError("Invalid status snapshot")
    age = now - raw["observed_at"]
    if age < -5:
        return {"state": "unavailable"}
    counts = dict.fromkeys(STATES, 0)
    seen = set()
    jobs = []
    for job in raw["jobs"]:
        if (not isinstance(job, dict) or set(job) != {"id", "state", "run_id"}
                or not isinstance(job["id"], str) or not re.fullmatch(r"[a-f0-9]{32}", job["id"])
                or job["id"] in seen or job["state"] not in STATES
                or (job["run_id"] is not None and (
                    not isinstance(job["run_id"], str)
                    or not re.fullmatch(r"[1-9][0-9]{0,19}", job["run_id"])))
                or (job["state"] in {"running", "failed", "completed"} and job["run_id"] is None)):
            raise ValueError("Invalid job status")
        seen.add(job["id"])
        counts[job["state"]] += 1
        jobs.append(job)
    receipt = raw.get("receipt")
    if receipt is not None:
        if (not isinstance(receipt, dict) or set(receipt) != {"id", "at", "run_id"}
                or not isinstance(receipt["id"], str)
                or not re.fullmatch(r"[1-9][0-9]{0,19}", receipt["id"])
                or type(receipt["at"]) is not int or not 0 < receipt["at"] <= raw["observed_at"] + 5
                or not isinstance(receipt["run_id"], str)):
            raise ValueError("Invalid activity receipt")
        matched = [job for job in jobs if job["run_id"] == receipt["run_id"]]
        if len(matched) != 1 or matched[0]["state"] not in {"completed", "failed"}:
            raise ValueError("Activity receipt must match exactly one job in a terminal state")
    if age > MAX_AGE:
        # A past receipt proves historical evidence, never current queue counts.
        return {"state": "stale", "observed_at": raw["observed_at"], "receipt": receipt}
    return {"state": "fresh", "observed_at": raw["observed_at"], "counts": counts,
            "jobs": jobs, "receipt": receipt}


def read_status():
    path = Path.home() / ".thread-job-status.json"
    try:
        info = path.lstat()
        if (not stat.S_ISREG(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400
                or info.st_nlink != 1 or not 0 < info.st_size <= MAX_BYTES):
            return {"state": "unavailable"}
        with path.open("rb") as file:
            data = file.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            return {"state": "unavailable"}
        return validate_snapshot(json.loads(data), int(time.time()))
    except (OSError, ValueError, TypeError):
        return {"state": "unavailable"}


BENCHMARK_BASE = "39a72c1603e80fafa94229bc7689da392c648324"
BENCHMARK_PATH = "index.html"
PLAN_KEYS = {"id", "issue", "base", "path", "repairs"}
EVENT_KEYS = {"seq", "job", "at", "actor", "kind", "run", "digest", "receipt"}
ACTORS = {
    "queued": "O", "claimed": "B", "candidate": "B", "revision": "O",
    "changes_requested": "C", "passed": "C", "failed": "C", "blocked": "O",
}


def _matches(value, pattern):
    return isinstance(value, str) and re.fullmatch(pattern, value) is not None


def project_benchmark(plan, events, now):
    """Project trusted #222 events only; the caller authenticates the records.

    This function starts no job, opens no database, and writes no snapshot.
    """
    if (not isinstance(plan, dict) or set(plan) != PLAN_KEYS
            or not _matches(plan["id"], r"[a-f0-9]{32}")
            or type(plan["issue"]) is not int or plan["issue"] != 222
            or plan["base"] != BENCHMARK_BASE or plan["path"] != BENCHMARK_PATH
            or type(plan["repairs"]) is not int or plan["repairs"] != 1):
        raise ValueError("Not the fixed benchmark plan")
    if type(now) is not int or not isinstance(events, list) or not 1 <= len(events) <= 24:
        raise ValueError("Missing or oversized event history")
    phase, run, digest, receipt, last = None, None, None, None, 0
    saved = {}
    revised = False
    for event in events:
        if (not isinstance(event, dict) or set(event) != EVENT_KEYS
                or event["job"] != plan["id"] or type(event["seq"]) is not int
                or type(event["at"]) is not int or not 0 < event["at"] <= now + 5
                or not isinstance(event["kind"], str) or event["kind"] not in ACTORS
                or event["actor"] != ACTORS[event["kind"]]):
            raise ValueError("Unmatched benchmark event")
        seq, at, kind = event["seq"], event["at"], event["kind"]
        if seq in saved:
            if saved[seq] != event:
                raise ValueError("Conflicting event replay")
            continue
        if seq != len(saved) + 1 or at < last:
            raise ValueError("Out-of-order benchmark event")
        new_run, new_digest, receipt_id = event["run"], event["digest"], event["receipt"]
        if kind not in {"passed", "failed"} and receipt_id is not None:
            raise ValueError("Unexpected completion receipt")
        if kind == "queued" and phase is None and new_run is None and new_digest is None:
            phase = "queued"
        elif (kind == "claimed" and phase == "queued" and new_digest is None
              and _matches(new_run, r"[1-9][0-9]{0,19}")):
            phase, run = "building", new_run
        elif (kind == "candidate" and phase == "building" and new_run == run
              and _matches(new_digest, r"[a-f0-9]{64}") and new_digest != digest):
            phase, digest = "review", new_digest
        elif (kind == "changes_requested" and phase == "review" and not revised
              and new_run == run and new_digest == digest):
            phase = "revision_requested"
        elif (kind == "revision" and phase == "revision_requested" and not revised
              and new_run == run and new_digest == digest):
            phase, revised = "building", True
        elif (kind in {"passed", "failed"} and phase == "review"
              and new_run == run and new_digest == digest
              and _matches(receipt_id, r"[1-9][0-9]{0,19}")):
            phase = "completed" if kind == "passed" else "failed"
            receipt = {"id": receipt_id, "at": at, "run_id": run}
        elif (kind == "blocked" and phase in {"queued", "building", "review", "revision_requested"}
              and new_run == run and new_digest == digest):
            phase = "blocked"
        else:
            raise ValueError("Invalid role, transition or evidence binding")
        last = at
        saved[seq] = event.copy()
    status = "running" if phase in {"building", "review", "revision_requested"} else phase
    raw = {"schema": 1, "observed_at": last,
           "jobs": [{"id": plan["id"], "state": status, "run_id": run}]}
    if receipt is not None:
        raw["receipt"] = receipt
    return validate_snapshot(raw, now)
