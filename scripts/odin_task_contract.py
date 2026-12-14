"""Deterministic task-scope and acceptance checks; no model or device access.

A proposed coding change must match its task-specific contract. This validator
does not authorize a new task or grant file-write permissions.
"""
from __future__ import annotations

import argparse
from hashlib import sha256
import json
import re
from pathlib import PurePosixPath, Path

HEX_SHA = re.compile(r"[0-9a-f]{40}\Z")
ALLOWED_TESTS = frozenset({
    "odin_checks", "offline_browser", "ruff", "python_unittest",
    "stage5_unittest", "node_tests", "secret_scan", "preflight_source",
})
CONTRACT_KEYS = frozenset({
    "schema", "issue_number", "base_sha", "allowed_paths", "required_tests",
    "acceptance_criteria", "max_review_rounds",
})
RESULT_KEYS = frozenset({
    "issue_number", "base_sha", "head_sha", "changed_paths",
    "tests", "review_round",
})


def _safe_path(value):
    """Require exact relative tracked-style file paths, no wildcards or traversal."""
    if not isinstance(value, str) or not 1 <= len(value) <= 180:
        return False
    if "\\" in value or "*" in value or "?" in value or value.startswith("/"):
        return False
    parts = PurePosixPath(value).parts
    return bool(parts) and all(part not in ("", ".", "..") for part in parts) and "/".join(parts) == value


def validate_contract(contract):
    if not isinstance(contract, dict) or set(contract) != CONTRACT_KEYS:
        raise ValueError("Unknown or missing task contract fields")
    if contract["schema"] != 1 or type(contract["issue_number"]) is not int or contract["issue_number"] < 1:
        raise ValueError("Invalid contract schema or issue")
    if not isinstance(contract["base_sha"], str) or not HEX_SHA.fullmatch(contract["base_sha"]):
        raise ValueError("Invalid approved base SHA")
    paths = contract["allowed_paths"]
    if not isinstance(paths, list) or not 1 <= len(paths) <= 50 or any(not _safe_path(x) for x in paths) or len(paths) != len(set(paths)):
        raise ValueError("Invalid allowed file paths")
    tests = contract["required_tests"]
    if not isinstance(tests, list) or not 1 <= len(tests) <= len(ALLOWED_TESTS) or any(x not in ALLOWED_TESTS for x in tests) or len(tests) != len(set(tests)):
        raise ValueError("Invalid required source tests")
    criteria = contract["acceptance_criteria"]
    if not isinstance(criteria, list) or not 1 <= len(criteria) <= 12 or any(not isinstance(x, str) or not 8 <= len(x) <= 300 for x in criteria):
        raise ValueError("Missing or invalid acceptance criteria")
    if type(contract["max_review_rounds"]) is not int or not 0 <= contract["max_review_rounds"] <= 2:
        raise ValueError("Unsafe revision budget")
    return contract


def evaluate_contract(contract, observed):
    """PASS only when expected paths and all required exact-SHA checks pass.

    The checks supplied as observed evidence must be independently verified by
    GitHub. This function's pure result is not proof of the evidence's origin.
    """
    contract = validate_contract(contract)
    reasons = []
    if not isinstance(observed, dict) or set(observed) != RESULT_KEYS:
        raise ValueError("Unknown or missing observed result fields")
    if type(observed["issue_number"]) is not int or observed["issue_number"] != contract["issue_number"]:
        reasons.append("issue_mismatch")
    if observed["base_sha"] != contract["base_sha"]:
        reasons.append("base_sha_mismatch")
    if not isinstance(observed["head_sha"], str) or not HEX_SHA.fullmatch(observed["head_sha"]):
        reasons.append("invalid_head_sha")
    paths = observed["changed_paths"]
    if not isinstance(paths, list) or not paths or any(not _safe_path(x) for x in paths):
        reasons.append("invalid_changed_paths")
    elif set(paths) - set(contract["allowed_paths"]):
        reasons.append("out_of_scope_paths")
    if type(observed["review_round"]) is not int or observed["review_round"] > contract["max_review_rounds"] or observed["review_round"] < 0:
        reasons.append("review_budget_exceeded")
    tests = observed["tests"]
    if not isinstance(tests, dict) or any(type(k) is not str or type(v) is not bool for k, v in tests.items()):
        reasons.append("invalid_test_evidence")
    else:
        for name in contract["required_tests"]:
            if name not in tests:
                reasons.append("missing_test:" + name)
            elif tests[name] is not True:
                reasons.append("failed_test:" + name)
    return {"status": "PASS" if not reasons else "FAIL",
            "issue_number": contract["issue_number"],
            "head_sha": observed["head_sha"],
            "reasons": reasons,
            "evidence_authenticated": False,
            "device_verified": False}


ROLE_CODES = ("O", "B", "C")
JOB_ID = re.compile(r"[0-9a-f]{32}\Z")


def role_card(contract, *, role, job_id, attempt, policy_sha, candidate_sha=None):
    """Project a caller-authenticated contract into the minimum role context.

    This validates shape, not provenance. The caller verifies job approval and
    the policy checkout, and must enforce permissions outside the model prompt.
    """
    contract = validate_contract(contract)
    if role not in ROLE_CODES:
        raise ValueError("Unknown supervised role")
    if not isinstance(job_id, str) or not JOB_ID.fullmatch(job_id):
        raise ValueError("Invalid job ID")
    if type(attempt) is not int or not 1 <= attempt <= contract["max_review_rounds"] + 1:
        raise ValueError("Attempt exceeds the approved budget")
    if not isinstance(policy_sha, str) or not HEX_SHA.fullmatch(policy_sha):
        raise ValueError("Missing exact rulebook revision")
    if role == "C":
        if (not isinstance(candidate_sha, str) or not HEX_SHA.fullmatch(candidate_sha)
                or candidate_sha == contract["base_sha"]):
            raise ValueError("Confirmer needs the exact candidate SHA")
    elif candidate_sha is not None:
        raise ValueError("Unexpected candidate revision for this role")
    encoded = json.dumps(contract, ensure_ascii=True, sort_keys=True, separators=(",", ":")).encode("ascii")
    result = {
        "schema": 1,
        "role": role,
        "job_id": job_id,
        "attempt": attempt,
        "issue_number": contract["issue_number"],
        "policy_sha": policy_sha,
        "approved_contract_digest": sha256(encoded).hexdigest(),
        "approved_base_sha": contract["base_sha"],
        "authorization": "requirements_only",
    }
    if role == "O":
        result["handoff"] = {
            "next_roles": ["B", "C"],
            "max_review_rounds": contract["max_review_rounds"],
            "required_checks": list(contract["required_tests"]),
            "rule": "Require exact evidence. Ping the next owner or report a blocker. Never widen scope or change the verdict.",
        }
    else:
        result["task_requirements"] = {
            "required_checks": list(contract["required_tests"]),
            "acceptance_criteria": list(contract["acceptance_criteria"]),
        }
        if role == "B":
            result["candidate_scope"] = list(contract["allowed_paths"])
            result["handoff"] = {
                "next_role": "C",
                "rule": "Stay in scope; never edit independent checks or approve your own patch. Send the candidate SHA and evidence.",
            }
        else:
            result["candidate_sha"] = candidate_sha
            result["expected_changed_paths"] = list(contract["allowed_paths"])
            result["handoff"] = {
                "next_role": "O",
                "rule": "Verify the exact candidate independently; never edit it. Missing, skipped, or stale evidence cannot pass.",
            }
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--contract", type=Path, required=True)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--evidence", type=Path)
    mode.add_argument("--role", choices=ROLE_CODES)
    parser.add_argument("--job-id")
    parser.add_argument("--attempt", type=int)
    parser.add_argument("--policy-sha")
    parser.add_argument("--candidate-sha")
    args = parser.parse_args()
    contract = json.loads(args.contract.read_text(encoding="utf-8"))
    if args.role:
        result = role_card(contract, role=args.role, job_id=args.job_id, attempt=args.attempt,
                           policy_sha=args.policy_sha, candidate_sha=args.candidate_sha)
        print(json.dumps(result, sort_keys=True, indent=2))
        return 0
    if any(x is not None for x in (args.job_id, args.attempt, args.policy_sha, args.candidate_sha)):
        parser.error("Role fields require --role")
    evidence = json.loads(args.evidence.read_text(encoding="utf-8"))
    result = evaluate_contract(contract, evidence)
    print(json.dumps(result, sort_keys=True, indent=2))
    return 0 if result["status"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
