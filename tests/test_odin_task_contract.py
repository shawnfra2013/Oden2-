"""Offline task contract tests: exact scope, missing tests, and unsafe expansions."""
import copy
import unittest
from scripts import odin_task_contract as task


class OdinTaskContractTests(unittest.TestCase):
    def setUp(self):
        self.contract = {
            "schema": 1,
            "issue_number": 98,
            "base_sha": "a" * 40,
            "allowed_paths": ["scripts/example.py", "tests/test_example.py"],
            "required_tests": ["odin_checks", "ruff"],
            "acceptance_criteria": ["One bounded change with a regression test."],
            "max_review_rounds": 2,
        }
        self.observed = {
            "issue_number": 98,
            "base_sha": "a" * 40,
            "head_sha": "b" * 40,
            "changed_paths": ["scripts/example.py", "tests/test_example.py"],
            "tests": {"odin_checks": True, "ruff": True},
            "review_round": 1,
        }

    def evaluate(self):
        return task.evaluate_contract(self.contract, self.observed)

    def test_complete_scope_is_source_candidate_not_authentication(self):
        result = self.evaluate()
        self.assertEqual(result["status"], "PASS")
        self.assertFalse(result["evidence_authenticated"])
        self.assertFalse(result["device_verified"])

    def test_missing_required_test_fails(self):
        self.observed["tests"].pop("ruff")
        result = self.evaluate()
        self.assertEqual(result["status"], "FAIL")
        self.assertIn("missing_test:ruff", result["reasons"])

    def test_failed_required_test_fails(self):
        self.observed["tests"]["odin_checks"] = False
        self.assertIn("failed_test:odin_checks", self.evaluate()["reasons"])

    def test_unapproved_path_fails(self):
        self.observed["changed_paths"].append("secrets/local.env")
        self.assertIn("out_of_scope_paths", self.evaluate()["reasons"])

    def test_extra_path_in_contract_must_be_approved_not_wildcard(self):
        for path in ("../outside", "scripts/../bad.py", "/absolute", "a/*.py", "a\\b"):
            with self.subTest(path=path):
                self.contract["allowed_paths"] = [path]
                with self.assertRaises(ValueError):
                    self.evaluate()

    def test_wrong_issue_or_revision_fails(self):
        self.observed["issue_number"] = 99
        self.observed["base_sha"] = "c" * 40
        self.assertIn("issue_mismatch", self.evaluate()["reasons"])
        self.assertIn("base_sha_mismatch", self.evaluate()["reasons"])

    def test_review_round_budget_fails(self):
        self.observed["review_round"] = 3
        self.assertIn("review_budget_exceeded", self.evaluate()["reasons"])

    def test_malformed_or_broad_contract_rejected(self):
        self.contract["max_review_rounds"] = 9
        with self.assertRaises(ValueError):
            self.evaluate()
        self.contract["max_review_rounds"] = 2
        self.contract["shell_command"] = "bash"
        with self.assertRaises(ValueError):
            self.evaluate()

    def test_unknown_evidence_field_is_rejected(self):
        self.observed["device_verified"] = True
        with self.assertRaises(ValueError):
            self.evaluate()

    def test_empty_changed_paths_does_not_pass(self):
        self.observed["changed_paths"] = []
        self.assertEqual(self.evaluate()["status"], "FAIL")

    def test_unexpected_evidence_shapes_fail_closed(self):
        examples = ({"odin_checks": "pass", "ruff": True}, [],
                    {"odin_checks": 1, "ruff": True})
        for case in examples:
            with self.subTest(case=case):
                self.observed["tests"] = copy.deepcopy(case)
                self.assertEqual(self.evaluate()["status"], "FAIL")


    def test_role_cards_share_a_revision_but_only_include_role_requirements(self):
        keys = {"job_id": "1" * 32, "attempt": 1, "policy_sha": "c" * 40}
        o = task.role_card(self.contract, role="O", **keys)
        b = task.role_card(self.contract, role="B", **keys)
        c = task.role_card(self.contract, role="C", candidate_sha="b" * 40, **keys)
        self.assertEqual(o["handoff"]["next_roles"], ["B", "C"])
        self.assertEqual(o["handoff"]["required_checks"], self.contract["required_tests"])
        self.assertIsNot(o["handoff"]["required_checks"], self.contract["required_tests"])
        self.assertNotIn("candidate_scope", o)
        self.assertNotIn("task_requirements", o)
        self.assertEqual(b["candidate_scope"], self.contract["allowed_paths"])
        self.assertNotIn("candidate_sha", b)
        self.assertNotIn("candidate_scope", c)
        self.assertEqual(c["candidate_sha"], "b" * 40)
        self.assertEqual(c["task_requirements"]["required_checks"], self.contract["required_tests"])
        self.assertEqual({x["authorization"] for x in (o, b, c)}, {"requirements_only"})
        self.assertEqual(len({x["approved_contract_digest"] for x in (o, b, c)}), 1)
        b["candidate_scope"].clear()
        self.assertTrue(self.contract["allowed_paths"])

    def test_role_cards_reject_missing_identity_scope_or_candidate(self):
        keys = {"job_id": "1" * 32, "attempt": 1, "policy_sha": "c" * 40}
        cases = [
            {"role": "admin"},
            {"role": "B", "attempt": 4},
            {"role": "O", "job_id": "someone-else"},
            {"role": "O", "policy_sha": "main"},
            {"role": "C"},
            {"role": "C", "candidate_sha": "a" * 40},
        ]
        for override in cases:
            with self.subTest(override=override), self.assertRaises(ValueError):
                task.role_card(self.contract, **{**keys, **override})


if __name__ == "__main__":
    unittest.main()
