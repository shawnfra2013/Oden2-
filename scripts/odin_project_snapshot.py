"""Read-only public GitHub source status and handoff; no private mailbox reads."""
from __future__ import annotations

import argparse
import json
import os
import re
from datetime import UTC, datetime, timedelta
from pathlib import Path
from urllib.request import Request, urlopen

REPOSITORY = "shawnfra2013/Oden2-"
API = "https://api.github.com/repos/" + REPOSITORY
CHECKS = "Odin Checks"
WORKFLOW = "odin-project-snapshot.yml"
MAX_EVIDENCE_AGE = timedelta(hours=36)
SHA = re.compile(r"^[0-9a-f]{40}$")
ISSUE_URL = "https://github.com/shawnfra2013/Oden2-/issues"


def fetch_json(url: str):
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "Odin-public-project-snapshot",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    token = os.environ.get("GITHUB_TOKEN")
    if token and url.startswith(API + "/"):
        headers["Authorization"] = "Bearer " + token
    with urlopen(Request(url, headers=headers), timeout=10) as response:
        return json.load(response)


def collect(fetch=fetch_json, now=None) -> dict:
    observed = now or datetime.now(UTC)
    state = {
        "observed_at": observed.isoformat(timespec="seconds").replace("+00:00", "Z"),
        "main_sha": None, "source_ci": "unverified", "source_run": None, "issues": [], "errors": [],
        "device": "not checked: private mailbox excluded from public artifacts",
        "phone": "not verified by source CI; real cellular test required",
    }
    try:
        branch = fetch(API + "/branches/main")
        value = branch.get("commit", {}).get("sha")
        if not isinstance(value, str) or not SHA.fullmatch(value):
            raise ValueError("unexpected main SHA")
        state["main_sha"] = value
    except (ValueError, TypeError, KeyError, OSError, TimeoutError) as exc:
        state["errors"].append("main unavailable: " + type(exc).__name__)
    if state["main_sha"]:
        try:
            runs = fetch(API + "/actions/runs?branch=main&per_page=40").get("workflow_runs", [])
            matches = [r for r in runs if r.get("head_sha") == state["main_sha"]
                       and r.get("event") == "push" and r.get("name") == CHECKS]
            if matches:
                latest = sorted(matches, key=lambda r: r.get("created_at") or "", reverse=True)[0]
                conclusion = latest.get("conclusion")
                run_id, started = latest.get("id"), latest.get("created_at")
                if type(run_id) is int and 0 < run_id < 2**53 and isinstance(started, str):
                    status = latest.get("status")
                    state["source_run"] = {
                        "id": run_id, "revision": state["main_sha"], "created_at_utc": started,
                        "status": status if status in ("queued", "in_progress", "completed") else "unknown",
                        "conclusion": conclusion if conclusion in (
                            "success", "failure", "cancelled", "timed_out", "skipped",
                            "neutral", "action_required", "startup_failure", "stale"
                        ) else None,
                    }
                state["source_ci"] = (
                    "passed exact main SHA" if latest.get("status") == "completed"
                    and conclusion == "success"
                    else "not passed: " + str(conclusion or latest.get("status") or "unknown")
                )
            else:
                state["source_ci"] = "no matching completed push check found"
        except (ValueError, TypeError, KeyError, OSError, TimeoutError) as exc:
            state["errors"].append("CI unavailable: " + type(exc).__name__)
    try:
        issues = fetch(API + "/issues?state=open&per_page=100")
        if not isinstance(issues, list):
            raise ValueError("unexpected issue response")
        for entry in issues:
            if "pull_request" in entry:
                continue
            number = entry.get("number")
            title = entry.get("title")
            if isinstance(number, int) and isinstance(title, str):
                state["issues"].append({"number": number, "title": title[:140]})
    except (ValueError, TypeError, KeyError, OSError, TimeoutError) as exc:
        state["errors"].append("issues unavailable: " + type(exc).__name__)
    return state


def public_evidence(state: dict) -> dict:
    """Export evidence only: no free-form errors, issue content or device state."""
    return {
        "schema_version": 1, "repository": REPOSITORY, "workflow": WORKFLOW,
        "observed_at_utc": state["observed_at"], "revision": state["main_sha"],
        "source_run": state["source_run"],
    }


def _utc_timestamp(value):
    if not isinstance(value, str) or len(value) != 20 or not value.endswith("Z"):
        raise ValueError("Expected seconds-precision UTC timestamp")
    parsed = datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=UTC)
    if parsed.strftime("%Y-%m-%dT%H:%M:%SZ") != value:
        raise ValueError("Noncanonical timestamp")
    return parsed


def evaluate_evidence(evidence, expected_sha: str, *, now=None) -> dict:
    """Grade downloaded evidence. Caller must verify GitHub artifact provenance separately."""
    if not isinstance(expected_sha, str) or not SHA.fullmatch(expected_sha):
        raise ValueError("Expected an exact commit SHA")

    def unverified(reason):
        return {"status": "UNVERIFIED", "reason": reason}

    if (not isinstance(evidence, dict) or type(evidence.get("schema_version")) is not int
            or evidence["schema_version"] != 1 or evidence.get("repository") != REPOSITORY
            or evidence.get("workflow") != WORKFLOW):
        return unverified("unexpected_source_or_schema")
    if evidence.get("revision") != expected_sha:
        return unverified("revision_unavailable" if evidence.get("revision") is None else "revision_mismatch")
    current = now or datetime.now(UTC)
    if current.tzinfo is None:
        raise ValueError("Current time must specify a timezone")
    try:
        observed = _utc_timestamp(evidence.get("observed_at_utc"))
    except ValueError:
        return unverified("invalid_observed_time")
    if not timedelta(0) <= current - observed <= MAX_EVIDENCE_AGE:
        return unverified("future_snapshot" if observed > current else "stale_snapshot")
    run = evidence.get("source_run")
    if (not isinstance(run, dict) or run.get("revision") != expected_sha
            or type(run.get("id")) is not int or not 0 < run["id"] < 2**53):
        return unverified("missing_matching_run")
    try:
        if _utc_timestamp(run.get("created_at_utc")) > observed:
            return unverified("run_after_observation")
    except ValueError:
        return unverified("invalid_run_time")
    link = f"https://github.com/{REPOSITORY}/actions/runs/{run['id']}"
    if run.get("status") in ("queued", "in_progress"):
        return {"status": "PENDING", "reason": "exact_run_not_complete", "run_url": link}
    if run.get("status") != "completed":
        return unverified("unknown_run_status")
    if run.get("conclusion") == "success":
        return {"status": "PASS", "reason": "exact_source_check_passed", "run_url": link}
    if run.get("conclusion") in ("failure", "cancelled", "timed_out", "startup_failure"):
        return {"status": "FAIL", "reason": "exact_source_check_failed", "run_url": link}
    return unverified("check_not_passed")


def render_status(state: dict) -> str:
    sha = state["main_sha"] or "unavailable"
    issues = state["issues"]
    lines = [
        "# Odin public project status — time-stamped snapshot", "",
        f"Observed (UTC): **{state['observed_at']}**", "",
        "- GitHub main SHA: " + chr(96) + sha + chr(96),
        f"- Source CI: **{state['source_ci']}**",
        f"- Physical Odin: **{state['device']}**",
        f"- iPhone viewer: **{state['phone']}**",
        f"- Open issues reported: **{len(issues)}**",
    ]
    lines += ["", "## Open task links", ""]
    for issue in issues:
        label = issue["title"].replace("\n", " ").replace("]", "")
        lines.append(f"- [#{issue['number']} — {label}]({ISSUE_URL}/{issue['number']})")
    if not issues:
        lines.append("No issue data was returned; an empty result is not proof of completion.")
    if state["errors"]:
        lines += ["", "## Data unavailable", ""]
        lines += ["- " + item for item in state["errors"]]
    lines += ["", "Source checks do not verify installed code, a private device response, Tailscale, or cellular chat.",
              "See docs/RELEASE_GATES.md and docs/ODIN_RUNTIME.md.", ""]
    return "\n".join(lines)


def render_handoff(state: dict) -> str:
    sha = state["main_sha"] or "unavailable"
    lines = [
        "# Odin session handoff — generated public checkpoint", "",
        f"Generated (UTC): **{state['observed_at']}**", "",
        "- Last observed public main SHA: " + chr(96) + sha + chr(96),
        f"- Source checks on that SHA: {state['source_ci']}",
        "- Private Odin receipt: not checked in public artifact; submit a fresh private request to verify.",
        "- Tailscale route: not confirmed by this artifact.",
        "- iPhone cellular viewer: not tested by this artifact.",
        "", "## Resume at these tasks", "",
    ]
    for issue in state["issues"]:
        lines.append(f"- [Issue #{issue['number']}]({ISSUE_URL}/{issue['number']}) — {issue['title'].replace(chr(10), ' ')}")
    if not state["issues"]:
        lines.append("- Check the open GitHub issue tracker directly.")
    lines += ["", "## Next required evidence", "",
              "1. Check exact-SHA GitHub source CI.",
              "2. Match a new private device request with a complete time-stamped receipt.",
              "3. Test the approved HTTPS viewer on a real iPhone over cellular, including reopen and encrypted reply.",
              "4. Update the linked issue and docs/HANDOFF.md with device and phone results.", ""]
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output-dir", type=Path, default=Path("build/odin-project-snapshot"))
    args = parser.parse_args()
    state = collect()
    args.output_dir.mkdir(parents=True, exist_ok=True)
    (args.output_dir / "status.md").write_text(render_status(state), encoding="utf-8")
    (args.output_dir / "handoff.md").write_text(render_handoff(state), encoding="utf-8")
    (args.output_dir / "evidence-v1.json").write_text(
        json.dumps(public_evidence(state), indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )
    print("Wrote public status, handoff and evidence; private device and phone verification remain separate")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
