import unittest
from unittest.mock import Mock

from stage5.thread_public_build import (
    BuildRateLimited, BuildUnavailable, PublicBuildWatch, verified_public_run,
)


def payload(run=49175962670, state="in_progress", conclusion=None):
    repo = {"id": 1414399089, "private": False, "full_name": "shawnfra2013/Thread"}
    return {"id": run, "head_sha": "a" * 40, "status": state,
            "conclusion": conclusion, "run_attempt": 1,
            "repository": dict(repo), "head_repository": dict(repo)}


class PublicBuildWatchTests(unittest.TestCase):
    def test_queued_running_and_terminal(self):
        for status, conclusion in (("queued", None), ("in_progress", None),
                                   ("completed", "success"), ("completed", "failure")):
            with self.subTest(status=status, conclusion=conclusion):
                got = verified_public_run("49175962670", payload(state=status, conclusion=conclusion))
                self.assertEqual((got["status"], got["conclusion"]), (status, conclusion))
                self.assertEqual(got["run_id"], "49175962670")

    def test_wrong_private_fork_or_unverified_payload(self):
        cases = [payload(run=7), payload(state="completed"), payload(state="in_progress", conclusion="success")]
        private = payload()
        private["repository"]["private"] = True
        fork = payload()
        fork["head_repository"]["id"] = 1
        missing = payload()
        missing.pop("head_repository")
        for obj in [*cases, private, fork, missing]:
            with self.assertRaises(BuildUnavailable):
                verified_public_run("49175962670", obj)

    def test_bad_id_never_attempts_network(self):
        fetch = Mock()
        watch = PublicBuildWatch(fetch)
        for value in ("0", "123/../../other", "https://github.com", "000001", 42, "9" * 19):
            with self.assertRaises(ValueError):
                watch.read(value)
        fetch.assert_not_called()

    def test_limited_polls_and_no_stale_result_for_a_failure(self):
        now = [0]
        fetch = Mock(side_effect=[payload(), BuildUnavailable()])
        watch = PublicBuildWatch(fetch, lambda: now[0])
        self.assertEqual(watch.read("49175962670")["status"], "in_progress")
        self.assertEqual(watch.read("49175962670")["status"], "in_progress")
        with self.assertRaises(BuildRateLimited):
            watch.read("123")
        now[0] = 6
        with self.assertRaises(BuildUnavailable):
            watch.read("49175962670")
        with self.assertRaises(BuildRateLimited):
            watch.read("49175962670")
        self.assertEqual(fetch.call_count, 2)
