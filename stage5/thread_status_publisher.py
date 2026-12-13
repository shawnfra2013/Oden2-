"""One-shot, read-only publisher for the pinned Thread verification pilot."""
import argparse
import json
import os
import re
import tempfile
from datetime import datetime
import time
from pathlib import Path
from urllib.request import HTTPRedirectHandler, Request, build_opener

REPO = "shawnfra2013/Thread-Private-Bridge"
REPO_ID = 1464749309
WORKFLOW_ID = 452421792
WORKFLOW_PATH = ".github/workflows/threader-approved-check.yml"
JOB = "0a3b0a8ec740ca3e9a1f06d27dc1cae3"
SOURCE_HEAD = "139764561664bc1d5ced008a87d733967d85ad5d"
TITLE = "Threader check-only " + JOB
MAX_RESPONSE = 256_000


def numeric(value):
    return isinstance(value, str) and re.fullmatch(r"[1-9][0-9]{0,19}", value) is not None


def build_status(run_id, release_sha, run, receipt, now):
    if (not numeric(run_id) or not isinstance(release_sha, str)
            or not re.fullmatch(r"[a-f0-9]{40}", release_sha) or not isinstance(run, dict)):
        raise ValueError("Invalid approved run inputs")
    if (run.get("id") != int(run_id) or run.get("workflow_id") != WORKFLOW_ID
            or run.get("path") not in (WORKFLOW_PATH, WORKFLOW_PATH + "@main",
                                       WORKFLOW_PATH + "@refs/heads/main")
            or run.get("event") != "workflow_dispatch"
            or run.get("display_title") != TITLE or run.get("head_branch") != "main"
            or run.get("head_sha") != release_sha or run.get("run_attempt") != 1
            or (run.get("actor") or {}).get("login") != "shawnfra2013"
            or (run.get("repository") or {}).get("id") != REPO_ID
            or (run.get("head_repository") or {}).get("id") != REPO_ID):
        raise ValueError("Run does not match approved pilot identity")
    state = {"queued": "queued", "requested": "queued", "pending": "queued",
             "in_progress": "running"}.get(run.get("status"), "blocked")
    log = None
    if run.get("status") == "completed" and isinstance(receipt, dict):
        result = {"success": "PASS", "failure": "FAIL"}.get(run.get("conclusion"))
        marker = f"threader-check-only:v2:{JOB}:{run_id}:{SOURCE_HEAD}:{result}"
        if (result and type(receipt.get("id")) is int and receipt["id"] > 0
                and receipt.get("body") == marker
                and receipt.get("issue_url") == f"https://api.github.com/repos/{REPO}/issues/2"
                and (receipt.get("user") or {}).get("login") == "github-actions[bot]"):
            stamp = receipt.get("created_at")
            if not isinstance(stamp, str) or not re.fullmatch(
                    r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z", stamp):
                raise ValueError("Private receipt time missing")
            seconds = int(datetime.fromisoformat(stamp).timestamp())
            if not 0 < seconds <= now + 5:
                raise ValueError("Private receipt time not verified")
            log = {"id": str(receipt["id"]), "at": seconds, "run_id": run_id}
            state = "completed" if result == "PASS" else "failed"
    return {"schema": 1, "observed_at": now,
            "jobs": [{"id": JOB, "state": state, "run_id": run_id}], "receipt": log}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch_status(token, run_id, receipt_id, release_sha):
    if not token or not numeric(run_id) or (receipt_id is not None and not numeric(receipt_id)):
        raise ValueError("Read credential and exact numeric IDs required")
    base = f"https://api.github.com/repos/{REPO}"
    opener = build_opener(NoRedirect())
    headers = {"Authorization": "Bearer " + token, "Accept": "application/vnd.github+json",
               "User-Agent": "Thread-Workstation-status"}

    def get(path):
        with opener.open(Request(base + path, headers=headers), timeout=5) as response:
            data = response.read(MAX_RESPONSE + 1)
        if len(data) > MAX_RESPONSE:
            raise ValueError("Oversized GitHub reply")
        return json.loads(data)

    repo = get("")
    if repo.get("id") != REPO_ID or repo.get("private") is not True or repo.get("full_name") != REPO:
        raise ValueError("Private repository identity not verified")
    run = get(f"/actions/runs/{run_id}")
    receipt = get(f"/issues/comments/{receipt_id}") if receipt_id is not None else None
    if receipt is not None and receipt.get("id") != int(receipt_id):
        raise ValueError("Private receipt ID mismatch")
    return build_status(run_id, release_sha, run, receipt, int(time.time()))


def write_snapshot(snapshot):
    home = Path.home().resolve(strict=True)
    path = home / ".thread-job-status.json"
    temp_path = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=home,
                                         prefix=".thread-job-status.", delete=False) as file:
            temp_path = Path(file.name)
            json.dump(snapshot, file, separators=(",", ":"))
            file.flush()
            os.fsync(file.fileno())
        temp_path.replace(path)
    finally:
        if temp_path is not None:
            temp_path.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run-id", required=True)
    parser.add_argument("--receipt-id")
    parser.add_argument("--release-sha", required=True, help="Reviewed private workflow commit on main")
    args = parser.parse_args()
    try:
        snapshot = fetch_status(os.environ.get("THREAD_ACTIONS_READ_TOKEN"), args.run_id,
                                args.receipt_id, args.release_sha)
        write_snapshot(snapshot)
    except (ValueError, OSError, TypeError, AttributeError, KeyError):
        print("Thread status not published: private evidence unavailable or did not match.")
        return 1
    print("Published one Thread verification job status.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
