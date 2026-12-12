import json
import os
import tempfile
import unittest
from pathlib import Path

from scripts.odin_windows_release_preview import FILES, git_blob, manifest_from, preview


class WindowsReleasePreviewTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.base, self.candidate = "a" * 40, "b" * 40
        self.manifest = {"version": 1, "base_commit": self.base,
                         "candidate_commit": self.candidate, "files": {}}
        for folder in ("old/stage5", "next/stage5"):
            (self.root / folder).mkdir(parents=True)
        for name in FILES:
            active = ("before:" + name).encode()
            staged = ("after:" + name).encode()
            (self.root / "old/stage5" / name).write_bytes(active)
            (self.root / "next/stage5" / name).write_bytes(staged)
            self.manifest["files"][name] = {"active": git_blob(active), "staged": git_blob(staged)}
        self.save_manifest()

    def save_manifest(self):
        (self.root / "reviewed.json").write_text(json.dumps(self.manifest), encoding="utf-8")

    def check(self, **changes):
        args = dict(root=self.root, active="old/stage5", staged="next/stage5",
                    manifest="reviewed.json", active_sha=self.base, staged_sha=self.candidate)
        return preview(**(args | changes))

    def test_known_git_object(self):
        self.assertEqual(git_blob(b"hello\n"), "ce013625030ba8dba906f756967f9e9ca394464a")

    def test_matches_without_modifying_or_claiming_ci(self):
        before = {p.relative_to(self.root): (p.read_bytes(), p.stat().st_mtime_ns)
                  for p in self.root.rglob("*") if p.is_file()}
        result = self.check()
        self.assertEqual(result["status"], "files_match")
        self.assertEqual(result["files_checked"], 5)
        self.assertFalse(result["modified"])
        self.assertFalse(result["verified_ci"])
        after = {p.relative_to(self.root): (p.read_bytes(), p.stat().st_mtime_ns)
                 for p in self.root.rglob("*") if p.is_file()}
        self.assertEqual(before, after)

    def test_hash_drift_and_missing_have_distinct_receipts(self):
        (self.root / "next/stage5/app.js").write_text("drift", encoding="utf-8")
        (self.root / "old/stage5/style.css").unlink()
        result = self.check()
        self.assertEqual(result["status"], "blocked")
        self.assertEqual(result["failures"], [
            {"file": "app.js", "layer": "staged", "reason": "blob_mismatch"},
            {"file": "style.css", "layer": "active", "reason": "missing"},
        ])

    def test_traversal_absolute_and_overlapping_paths_are_rejected(self):
        for path in ("../outside", "/root", "old//stage5", "old/stage5", "old"):
            with self.subTest(path=path), self.assertRaises(ValueError):
                self.check(staged=path)

    def test_untrusted_commit_and_file_name_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "commit_does_not_match"):
            self.check(staged_sha="c" * 40)
        self.manifest["files"]["conversation.sqlite"] = self.manifest["files"]["app.js"]
        self.save_manifest()
        with self.assertRaisesRegex(ValueError, "bad_file_set"):
            self.check()

    def test_duplicate_keys_are_rejected(self):
        (self.root / "reviewed.json").write_text('{"version":1,"version":1}', encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "duplicate_key"):
            manifest_from(self.root, "reviewed.json")

    def test_file_symlink_or_hardlink_is_never_read(self):
        target = self.root / "next/stage5/app.js"
        target.unlink()
        link_to = self.root / "old/stage5/app.js"
        for create in (lambda: target.symlink_to(link_to), lambda: os.link(link_to, target)):
            try:
                create()
            except OSError:
                continue
            try:
                self.assertIn({"file": "app.js", "layer": "staged", "reason": "unsafe_or_unreadable"},
                              self.check()["failures"])
            finally:
                target.unlink()


if __name__ == "__main__":
    unittest.main()
