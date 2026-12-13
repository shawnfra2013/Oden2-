"""Reconcile an untrusted bridge wake with a freshly read private report."""
from __future__ import annotations

from datetime import UTC, datetime, timedelta
import re

HEX32 = re.compile(r"[a-f0-9]{32}")
HEX40 = re.compile(r"[a-f0-9]{40}")
STAMP = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z")
RUN = re.compile(r"https://github\.com/shawnfra2013/Oden2-/actions/runs/[1-9][0-9]{0,15}")
EVENT_FIELDS = {"schema", "type", "event_id", "job_id", "revision", "phase", "receipt_id", "at"}


def reconcile_notice(event, report, *, job_id, revision, seen=(), now=None):
    """Return only a safe notification candidate; caller must persist delivery separately."""
    if not isinstance(job_id, str) or not HEX32.fullmatch(job_id):
        raise ValueError("Expected an exact job ID")
    if not isinstance(revision, str) or not HEX40.fullmatch(revision):
        raise ValueError("Expected an exact revision")
    if (not isinstance(event, dict) or set(event) != EVENT_FIELDS
            or type(event["schema"]) is not int or event["schema"] != 1
            or event["type"] != "thread.report.terminal"
            or event["event_id"] != job_id + ":terminal"
            or event["job_id"] != job_id or event["revision"] != revision):
        return {"status": "REJECTED", "reason": "event_identity_mismatch"}
    stamp = event["at"]
    current = now if now is not None else datetime.now(UTC)
    try:
        if not isinstance(stamp, str) or not STAMP.fullmatch(stamp):
            raise ValueError("Noncanonical timestamp")
        age = current - datetime.fromisoformat(stamp)
    except (ValueError, TypeError):
        return {"status": "REJECTED", "reason": "invalid_event_time"}
    if not timedelta(0) <= age <= timedelta(hours=36):
        return {"status": "REJECTED", "reason": "event_not_current"}
    if report is None or (isinstance(report, dict) and report.get("phase") == "waiting"):
        return {"status": "UNVERIFIED", "reason": "terminal_receipt_unavailable"}
    if (not isinstance(report, dict) or type(report.get("schema")) is not int or report.get("schema") != 1
            or report.get("job_id") != job_id or report.get("revision") != revision
            or report.get("event") != event or report.get("phase") != event["phase"]):
        return {"status": "REJECTED", "reason": "receipt_identity_mismatch"}

    notice = {"status": "READY", "event_id": event["event_id"], "job_id": job_id, "revision": revision}
    if event["phase"] == "done":
        result, evidence = report.get("result"), report.get("evidence")
        if (not isinstance(result, dict) or not isinstance(evidence, dict)
                or report.get("checkpoint") != job_id + ":evidence"
                or result.get("id") != job_id + ":report" or event["receipt_id"] != result["id"]
                or result.get("revision") != revision or evidence.get("expected_main_revision") != revision
                or result.get("status") not in ("PASS", "FAIL", "PENDING")
                or result["status"] != evidence.get("status")
                or result.get("source_run_url") != evidence.get("run_url")
                or not isinstance(result.get("source_run_url"), str)
                or not RUN.fullmatch(result["source_run_url"])):
            return {"status": "REJECTED", "reason": "invalid_final_report"}
        notice.update(outcome=result["status"], source_run_url=result["source_run_url"])
    elif (event["phase"] == "unverified" and event["receipt_id"] is None and report.get("result") is None
          and report.get("reason") in ("snapshot_not_current", "report_deadline_passed")):
        notice.update(outcome="UNVERIFIED", reason=report["reason"])
    else:
        return {"status": "REJECTED", "reason": "invalid_terminal_state"}
    if event["event_id"] in seen:
        return {"status": "DUPLICATE", "event_id": event["event_id"]}
    return notice
