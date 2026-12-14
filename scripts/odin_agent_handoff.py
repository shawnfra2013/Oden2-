"""Read-only scoped task handoff for an actually attached coding agent.

This validates a proposed source-only contract, not task authorization.
It does not launch Codespaces, prompt a model, execute untrusted commands,
create a branch, or edit the handheld.
"""
from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path

from scripts.odin_codespace import ROOT, sha_at
from scripts.odin_task_contract import role_card, validate_contract

MAX_BYTES = 16000


def tracked_clean(root: Path = ROOT) -> bool | None:
    try:
        result = subprocess.run(
            ["git", "status", "--porcelain", "--untracked-files=no"],
            cwd=root, capture_output=True, text=True, timeout=5, check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    if result.returncode != 0:
        return None
    return not result.stdout.strip()


def handoff(contract: dict, *, local_sha: str | None,
            clean: bool | None) -> dict:
    checked = validate_contract(contract)
    matches = local_sha == checked["base_sha"]
    ready = matches and clean is True
    return {
        "status": "READY_FOR_OPERATOR_ATTACHED_AGENT" if ready else "BLOCKED",
        "issue_number": checked["issue_number"],
        "expected_base_sha": checked["base_sha"],
        "observed_local_sha": local_sha,
        "revision_matches": matches,
        "tracked_clean": clean,
        "allowed_paths": checked["allowed_paths"],
        "required_tests": checked["required_tests"],
        "acceptance_criteria": checked["acceptance_criteria"],
        "max_review_rounds": checked["max_review_rounds"],
        "source_only": True,
        "operator_authorization_verified": False,
        "coding_agent_attached_verified": False,
        "device_connection": "not_checked",
        "codespace_started": False,
    }


def repair_handoff(contract: dict, failure: dict, *, local_sha: str | None,
                   clean: bool | None) -> dict:
    """Prepare one candidate-only repair brief from trusted incident metadata."""
    checked = handoff(contract, local_sha=local_sha, clean=clean)
    allowed = {"job_id", "base_sha", "stage", "reason", "delivery"}
    if (not isinstance(failure, dict) or set(failure) != allowed
            or failure["base_sha"] != checked["expected_base_sha"]
            or failure["stage"] != "approval_acknowledgment"
            or failure["reason"] != "acknowledgment_deadline_elapsed"
            or failure["delivery"] not in ("confirmed", "unconfirmed")):
        raise ValueError("Invalid or mismatched repair incident")
    # The canonical rules travel by pinned reference, not a duplicated prompt.
    card = role_card(contract, role="B", job_id=failure["job_id"],
                     attempt=1, policy_sha=checked["expected_base_sha"])
    return {
        **checked,
        "role": "builder",
        "builder_card": card,
        "rulebook": {
            "revision": card["policy_sha"],
            "paths": ["AGENTS.md","docs/WORK_WITH_ODIN.md","ODIN_WORKFLOW.md","docs/COLLABORATION_FRAMEWORK.md"],
        },
        "job_id": failure["job_id"],
        "failure_stage": failure["stage"],
        "failure_reason": failure["reason"],
        "delivery": failure["delivery"],
        "next_owner": "confirmer",
        "candidate_only": True,
        "launch_status": "not_started",
        "launch_requirements": {
            "included_capacity_must_be_verified": True,
            "paid_fallback": False,
            "expected_proof": "matching_codex_session_started",
            "notify": ["owner", "orchestrator"],
            "notify_once_per_confirmed_session": True,
        },
        "learning_record": {
            "destination": "private_review_queue",
            "include": ["job_id", "failure_stage", "failure_reason", "delivery",
                        "launch_reason", "outcome", "next_decision"],
            "training_requires_review": True,
            "raw_logs": False,
        },
        "must_preserve_approval_gate": True,
        "must_confirm_original_write_before_retry": True,
        "require_fail_then_pass_regression": True,
        "must_not_apply_recovery_without_owner_decision": True,
    }


def read_contract(file: Path) -> dict:
    if file.is_symlink() or not file.is_file() or not 0 < file.stat().st_size <= MAX_BYTES:
        raise ValueError("Unsafe contract file")
    return json.loads(file.read_text(encoding="utf-8"))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--contract", type=Path, required=True)
    parser.add_argument("--failure", type=Path, help="Trusted private incident metadata; no raw logs")
    args = parser.parse_args()
    try:
        contract = read_contract(args.contract)
        checkout = {"local_sha": sha_at(), "clean": tracked_clean()}
        result = (repair_handoff(contract, read_contract(args.failure), **checkout)
                  if args.failure else handoff(contract, **checkout))
    except (ValueError, OSError, TypeError):
        result = {
            "status": "BLOCKED", "reason": "invalid_contract_or_source",
            "coding_agent_attached_verified": False,
            "operator_authorization_verified": False,
            "device_connection": "not_checked",
            "codespace_started": False,
        }
    print(json.dumps(result, sort_keys=True))
    return 0 if result["status"] == "READY_FOR_OPERATOR_ATTACHED_AGENT" else 2


if __name__ == "__main__":
    raise SystemExit(main())
