"""Tests for bounded no-execution coding agent handoff."""
import unittest

from scripts.odin_agent_handoff import handoff, repair_handoff

SHA = "a" * 40


def contract(**changes):
    result = {
        "schema": 1, "issue_number": 97, "base_sha": SHA,
        "allowed_paths": ["scripts/example.py", "tests/test_example.py"],
        "required_tests": ["odin_checks", "ruff"],
        "acceptance_criteria": ["Verify a scoped change independently."],
        "max_review_rounds": 2,
    }
    result.update(changes)
    return result


class HandoffTests(unittest.TestCase):
    def test_ready_is_not_an_attached_agent(self):
        item = handoff(contract(), local_sha=SHA, clean=True)
        self.assertEqual(item["status"], "READY_FOR_OPERATOR_ATTACHED_AGENT")
        self.assertFalse(item["coding_agent_attached_verified"])
        self.assertFalse(item["operator_authorization_verified"])
        self.assertFalse(item["codespace_started"])

    def test_repair_brief_demands_same_base_and_independent_review(self):
        incident = {
            "job_id": "c" * 32, "base_sha": SHA, "stage": "approval_acknowledgment",
            "reason": "acknowledgment_deadline_elapsed", "delivery": "unconfirmed",
        }
        brief = repair_handoff(contract(), incident, local_sha=SHA, clean=True)
        self.assertEqual((brief["role"], brief["next_owner"]), ("builder", "confirmer"))
        self.assertEqual(brief["rulebook"]["revision"], SHA)
        self.assertEqual(brief["builder_card"]["policy_sha"], SHA)
        self.assertEqual(brief["builder_card"]["authorization"], "requirements_only")
        self.assertIn("AGENTS.md", brief["rulebook"]["paths"])
        self.assertTrue(brief["candidate_only"])
        self.assertEqual(brief["launch_status"], "not_started")
        self.assertEqual(brief["launch_requirements"]["notify"], ["owner", "orchestrator"])
        self.assertTrue(brief["launch_requirements"]["included_capacity_must_be_verified"])
        self.assertFalse(brief["launch_requirements"]["paid_fallback"])
        self.assertFalse(brief["learning_record"]["raw_logs"])
        self.assertTrue(brief["learning_record"]["training_requires_review"])
        self.assertTrue(brief["must_preserve_approval_gate"])
        self.assertTrue(brief["must_confirm_original_write_before_retry"])
        self.assertTrue(brief["must_not_apply_recovery_without_owner_decision"])
        self.assertFalse(brief["operator_authorization_verified"])
        self.assertEqual(brief["delivery"], "unconfirmed")
        for change in ({"base_sha": "b" * 40}, {"command": "ignored"}, {"delivery": "guessed"}, {"job_id": "test01"}):
            with self.assertRaises(ValueError):
                repair_handoff(contract(), incident | change, local_sha=SHA, clean=True)
        self.assertEqual(
            repair_handoff(contract(), incident, local_sha=SHA, clean=False)["status"], "BLOCKED",
        )

    def test_stale_or_dirty_checkout_blocks(self):
        self.assertEqual(handoff(contract(), local_sha="b" * 40, clean=True)["status"], "BLOCKED")
        self.assertEqual(handoff(contract(), local_sha=SHA, clean=False)["status"], "BLOCKED")
        self.assertEqual(handoff(contract(), local_sha=SHA, clean=None)["status"], "BLOCKED")

    def test_scope_prevents_arbitrary_command(self):
        with self.assertRaises(ValueError):
            handoff(contract(shell="bash -c bad"), local_sha=SHA, clean=True)

    def test_disallows_unsafe_file_path_and_excess_rounds(self):
        with self.assertRaises(ValueError):
            handoff(contract(allowed_paths=["../private"]), local_sha=SHA, clean=True)
        with self.assertRaises(ValueError):
            handoff(contract(max_review_rounds=3), local_sha=SHA, clean=True)

    def test_required_tests_and_task_identity_preserved(self):
        result = handoff(contract(), local_sha=SHA, clean=True)
        self.assertEqual(result["issue_number"], 97)
        self.assertEqual(result["required_tests"], ["odin_checks", "ruff"])
        self.assertEqual(result["max_review_rounds"], 2)


if __name__ == "__main__":
    unittest.main()
