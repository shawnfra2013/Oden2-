"""Fixture tests; no real GitHub API or device requests."""
import hashlib
import json
import tempfile
import unittest
from datetime import UTC, datetime, timedelta
from io import BytesIO
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

from scripts import check_active_docs, odin_project_snapshot as snapshot

SHA = "a" * 40


class SnapshotTests(unittest.TestCase):
    def fake(self, url):
        if url.endswith("/branches/main"):
            return {"commit": {"sha": SHA}}
        if "/actions/runs?" in url:
            return {"workflow_runs": [
                {"head_sha": "b" * 40, "event": "push", "name": "Odin Checks", "workflow_id": 381339502,
                 "created_at": "2026-11-22T21:00:00Z", "status": "completed",
                 "conclusion": "success"},
                {"head_sha": SHA, "event": "push", "name": "Odin Checks", "workflow_id": 381339502,
                 "id": 42, "created_at": "2026-11-22T21:01:00Z", "status": "completed",
                 "conclusion": "success"},
            ]}
        if "/issues?" in url:
            return [{"number": 69, "title": "Cellular test"},
                    {"number": 70, "title": "Tailscale routing"},
                    {"number": 1000, "title": "PR", "pull_request": {}}]
        raise AssertionError(url)

    def test_exact_sha_and_privacy(self):
        state = snapshot.collect(self.fake, datetime(2026, 11, 22, 22, 0, tzinfo=UTC))
        self.assertEqual(state["main_sha"], SHA)
        self.assertEqual(state["source_ci"], "passed exact main SHA")
        self.assertEqual(len(state["issues"]), 2)
        report = snapshot.render_status(state)
        self.assertIn("2026-11-22T22:00:00Z", report)
        self.assertIn("private mailbox excluded", report)
        self.assertIn("#69", snapshot.render_handoff(state))

    def test_wrong_sha_cannot_pass(self):
        def fetch(url):
            response = self.fake(url)
            if "/actions/runs?" in url:
                response["workflow_runs"] = [response["workflow_runs"][0]]
            return response
        self.assertNotIn("passed exact", snapshot.collect(fetch)["source_ci"])

    def test_same_named_source_workflow_is_not_evidence(self):
        def fetch(url):
            response = self.fake(url)
            if "/actions/runs?" in url:
                response["workflow_runs"][-1]["workflow_id"] = 1
            return response
        self.assertIsNone(snapshot.collect(fetch)["source_run"])

    def test_unavailable_source_is_not_success(self):
        def fail(_url):
            raise OSError("offline")
        state = snapshot.collect(fail)
        self.assertIsNone(state["main_sha"])
        self.assertEqual(state["source_ci"], "unverified")
        self.assertEqual(len(state["errors"]), 2)

    def test_manifest_has_exact_link_and_no_untrusted_text(self):
        now = datetime(2026, 11, 22, 22, tzinfo=UTC)
        state = snapshot.collect(self.fake, now)
        state["errors"].append("must not be copied to machine output")
        evidence = snapshot.public_evidence(state)
        self.assertEqual(set(evidence), {
            "schema_version", "repository", "workflow", "observed_at_utc", "revision", "source_run",
        })
        self.assertNotIn("Cellular test", json.dumps(evidence))
        self.assertNotIn("must not be copied", json.dumps(evidence))
        evidence["source_run"]["url"] = "https://invalid.example/untrusted"
        result = snapshot.evaluate_evidence(evidence, SHA, now=now)
        self.assertEqual(result["status"], "PASS")
        self.assertEqual(result["run_url"], "https://github.com/shawnfra2013/Oden2-/actions/runs/42")

    def test_generated_artifact_is_additive(self):
        now = datetime(2026, 11, 22, 22, tzinfo=UTC)
        with (
            tempfile.TemporaryDirectory() as directory,
            patch("sys.argv", ["snapshot", "--output-dir", directory]),
            patch.object(snapshot, "collect", return_value=snapshot.collect(self.fake, now)),
        ):
            self.assertEqual(snapshot.main(), 0)
            root = Path(directory)
            self.assertTrue((root / "status.md").is_file())
            self.assertTrue((root / "handoff.md").is_file())
            evidence = json.loads((root / "evidence-v1.json").read_text(encoding="utf-8"))
            self.assertEqual(snapshot.evaluate_evidence(evidence, SHA, now=now)["status"], "PASS")

    def test_freshness_and_identity_fail_closed(self):
        now = datetime(2026, 11, 22, 22, tzinfo=UTC)
        evidence = snapshot.public_evidence(snapshot.collect(self.fake, now))
        for data, expected, clock, reason in (
            (evidence, "b" * 40, now, "revision_mismatch"),
            ({**evidence, "repository": "other/repo"}, SHA, now, "unexpected_source_or_schema"),
            ({**evidence, "schema_version": True}, SHA, now, "unexpected_source_or_schema"),
            (evidence, SHA, now + timedelta(hours=36, seconds=1), "stale_snapshot"),
            (evidence, SHA, now - timedelta(seconds=1), "future_snapshot"),
            ({**evidence, "source_run": None}, SHA, now, "missing_matching_run"),
            ({**evidence, "observed_at_utc": "yesterday"}, SHA, now, "invalid_observed_time"),
        ):
            with self.subTest(reason=reason):
                self.assertEqual(snapshot.evaluate_evidence(data, expected, now=clock),
                                 {"status": "UNVERIFIED", "reason": reason})

    def test_not_green_when_latest_run_is_pending_failed_or_skipped(self):
        now = datetime(2026, 11, 22, 22, tzinfo=UTC)
        for status, conclusion, expected in (
            ("in_progress", None, "PENDING"), ("completed", "failure", "FAIL"),
            ("completed", "skipped", "UNVERIFIED"), ("completed", "cancelled", "FAIL"),
        ):
            def fetch(url):
                response = self.fake(url)
                if "/actions/runs?" in url:
                    response["workflow_runs"].append({
                        **response["workflow_runs"][-1], "id": 43, "status": status,
                        "conclusion": conclusion, "created_at": "2026-11-22T21:05:00Z",
                    })
                return response
            with self.subTest(status=status, conclusion=conclusion):
                evidence = snapshot.public_evidence(snapshot.collect(fetch, now))
                self.assertEqual(evidence["source_run"]["id"], 43)
                self.assertEqual(snapshot.evaluate_evidence(evidence, SHA, now=now)["status"], expected)

    def test_intake_pins_the_producer_and_described_revision_separately(self):
        now = datetime(2026, 11, 22, 22, tzinfo=UTC)
        producer = "d" * 40
        evidence = snapshot.public_evidence(snapshot.collect(self.fake, now))

        def package(content):
            out = BytesIO()
            with ZipFile(out, "w") as archive:
                archive.writestr("evidence-v1.json", content)
            return out.getvalue()

        def metadata(archive):
            return {
                "id": 7, "name": "odin-project-snapshot-draft", "expired": False,
                "size_in_bytes": len(archive), "digest": "sha256:" + hashlib.sha256(archive).hexdigest(),
                "workflow_run": {
                    "id": 24, "head_sha": producer, "repository_id": 1414399089,
                    "head_repository_id": 1414399089,
                },
            }

        archive = package(json.dumps(evidence))
        artifact = metadata(archive)
        run = {"id": 24, "name": "Odin Project Snapshot", "workflow_id": 427445819,
               "status": "completed", "conclusion": "success"}

        def verify(payload=archive, meta=artifact, source=run, intended=producer, current=SHA):
            return snapshot.verify_snapshot_artifact(
                payload, meta, source, producer_sha=intended, expected_main_sha=current, draft=True, now=now,
            )

        ok = verify()
        self.assertEqual(ok["status"], "PASS")
        self.assertEqual(ok["producer_revision"], producer)
        self.assertEqual(ok["expected_main_revision"], SHA)
        self.assertEqual(ok["snapshot_run_url"], "https://github.com/shawnfra2013/Oden2-/actions/runs/24")
        self.assertEqual(ok["run_url"], "https://github.com/shawnfra2013/Oden2-/actions/runs/42")
        self.assertEqual(verify(intended=SHA)["reason"], "artifact_provenance_mismatch")
        self.assertEqual(verify(current=producer)["reason"], "revision_mismatch")
        self.assertEqual(verify(meta={**artifact, "expired": True})["reason"], "wrong_or_expired_artifact")
        self.assertEqual(
            verify(meta={**artifact, "workflow_run": {**artifact["workflow_run"], "head_repository_id": 5}})["reason"],
            "artifact_provenance_mismatch",
        )
        self.assertEqual(verify(source={**run, "conclusion": "failure"})["reason"], "artifact_provenance_mismatch")
        self.assertEqual(verify(source={**run, "workflow_id": 1})["reason"], "artifact_provenance_mismatch")
        self.assertEqual(verify(source={k: v for k, v in run.items() if k != "workflow_id"})["reason"],
                         "artifact_provenance_mismatch")
        different = bytes([archive[0] ^ 1]) + archive[1:]
        self.assertEqual(verify(payload=different)["reason"], "archive_digest_mismatch")
        oversized = package(" " * 16_385)
        self.assertEqual(verify(payload=oversized, meta=metadata(oversized))["reason"], "missing_or_oversized_manifest")
        duplicate = package(json.dumps(evidence)[:-1] + ', "revision": "' + producer + '"}')
        self.assertEqual(verify(payload=duplicate, meta=metadata(duplicate))["reason"], "unreadable_manifest")

    def test_guard_rejects_obsolete_active_text_and_allows_archive(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for rel in check_active_docs.REQUIRED:
                p = root / rel
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text("Odin Local Workstation\n", encoding="utf-8")
            archive = root / "docs/archive/older.md"
            archive.parent.mkdir(parents=True, exist_ok=True)
            archive.write_text("historical Vercel endpoint", encoding="utf-8")
            self.assertEqual(check_active_docs.check(root), [])
            (root / "README.md").write_text("Use Vercel now", encoding="utf-8")
            self.assertTrue(any("retired host" in x for x in check_active_docs.check(root)))
            (root / "README.md").write_text("Open Stage 5", encoding="utf-8")
            self.assertTrue(any("obsolete phase" in x for x in check_active_docs.check(root)))


if __name__ == "__main__":
    unittest.main()
