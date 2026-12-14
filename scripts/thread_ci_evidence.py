"""Correlate Actions evidence already authenticated by the calling transport.

Each pinned workflow is tied to the admitted run ID and attempt, not just its
display name. This adapter does not fetch records, grant trust, or start work.
"""
import re
from datetime import datetime, timezone


def _positive(value):
    return type(value) is int and value > 0


def _utc(value):
    if not isinstance(value, str) or not re.fullmatch(
            r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", value):
        raise ValueError("invalid UTC timestamp")
    return datetime.fromisoformat(value[:-1]).replace(tzinfo=timezone.utc)


def evaluate_ci(*, repo_id, pr, head, admitted_at, observed_at, expected, runs):
    """expected: {workflow_id: (run_id, attempt)}; runs: authenticated REST objects.

    Invalid evidence raises ValueError; an incomplete collection is pending.
    A trusted collector must bind the PR association and fetch the current
    attempt; cached data alone cannot prove that an attempt was not superseded.
    """
    if (not _positive(repo_id) or not _positive(pr)
            or not isinstance(head, str) or not re.fullmatch(r"[0-9a-f]{40}", head)
            or not isinstance(expected, dict) or not 1 <= len(expected) <= 20
            or not isinstance(runs, list) or len(runs) > len(expected)):
        raise ValueError("invalid evidence scope")
    for workflow, key in expected.items():
        if (not _positive(workflow) or not isinstance(key, tuple)
                or len(key) != 2 or not all(map(_positive, key))):
            raise ValueError("invalid workflow pin")
    if len({key[0] for key in expected.values()}) != len(expected):
        raise ValueError("duplicate run pins")
    start, end = _utc(admitted_at), _utc(observed_at)
    if start > end:
        raise ValueError("invalid observation window")
    states = {}
    for run in runs:
        if not isinstance(run, dict):
            raise ValueError("invalid run record")
        workflow, run_id, attempt = (run.get(k) for k in ("workflow_id", "id", "run_attempt"))
        if (not all(map(_positive, (workflow, run_id, attempt)))
                or workflow in states or expected.get(workflow) != (run_id, attempt)
                or run.get("head_sha") != head or run.get("event") != "pull_request"
                or any(not isinstance(run.get(k), dict) or not _positive(run[k].get("id"))
                       or run[k]["id"] != repo_id for k in ("repository", "head_repository"))):
            raise ValueError("foreign, stale, or duplicate run")
        pulls = run.get("pull_requests")
        if not isinstance(pulls, list) or len(pulls) != 1:
            raise ValueError("missing or ambiguous PR association")
        item = pulls[0]
        if (not isinstance(item, dict) or not _positive(item.get("number"))
                or item["number"] != pr):
            raise ValueError("wrong PR association")
        created, updated = (_utc(run.get(k)) for k in ("created_at", "updated_at"))
        if not start <= created <= updated <= end:
            raise ValueError("run outside evidence window")
        status, result = run.get("status"), run.get("conclusion")
        if status in ("queued", "requested", "pending", "waiting", "in_progress") and result is None:
            states[workflow] = "pending"
        elif status == "completed" and result == "success":
            states[workflow] = "pass"
        elif status == "completed" and result in (
                "failure", "cancelled", "timed_out", "action_required", "startup_failure", "stale"):
            states[workflow] = "fail"
        else:
            raise ValueError("skipped, neutral, or malformed run")
    if "fail" in states.values():
        return "fail"
    return "pass" if len(states) == len(expected) and set(states.values()) == {"pass"} else "pending"
