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
