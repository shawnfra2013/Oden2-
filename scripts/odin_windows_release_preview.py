"""Read-only preview of an exact Windows Workstation file promotion."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import stat
from pathlib import Path, PurePosixPath

FILES = ("app.js", "conversation_store.py", "index.html", "server.py", "style.css")
GIT_HEX = re.compile(r"[a-f0-9]{40}")
COMPONENT = re.compile(r"[A-Za-z0-9_. -]{1,128}")
FILE_LIMIT = 1_048_576
MANIFEST_LIMIT = 8192


def checked_path(root, relative, directory=False):
    """Use the explicit workspace, never a link or a Windows reparse point."""
    if not isinstance(relative, str) or len(relative) > 512:
        raise ValueError("invalid_path")
    parts = PurePosixPath(relative).parts
    if (not parts or "/".join(parts) != relative
            or any(p in {".", ".."} or not COMPONENT.fullmatch(p)
                   or p.endswith((" ", ".")) for p in parts)):
        raise ValueError("invalid_path")
    path = root
    for index, item in enumerate(parts):
        path = path / item
        info = path.lstat()
        if (stat.S_ISLNK(info.st_mode)
                or getattr(info, "st_file_attributes", 0)
                & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400)):
            raise ValueError("linked_path")
        if directory or index < len(parts) - 1:
            if not stat.S_ISDIR(info.st_mode):
                raise ValueError("not_directory")
        elif not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise ValueError("not_private_regular_file")
    return path


def bounded_file(path, limit):
    if path.stat().st_size > limit:
        raise ValueError("oversize")
    with path.open("rb") as stream:
        data = stream.read(limit + 1)
    if len(data) > limit:
        raise ValueError("oversize")
    return data


def manifest_from(root, relative):
    raw = bounded_file(checked_path(root, relative), MANIFEST_LIMIT)
    data = json.loads(raw, object_pairs_hook=unique_object)
    if (not isinstance(data, dict)
            or set(data) != {"version", "base_commit", "candidate_commit", "files"}
            or type(data["version"]) is not int or data["version"] != 1):
        raise ValueError("bad_manifest")
    if not all(isinstance(data[k], str) and GIT_HEX.fullmatch(data[k])
               for k in ("base_commit", "candidate_commit")):
        raise ValueError("bad_commit_id")
    if not isinstance(data["files"], dict) or set(data["files"]) != set(FILES):
        raise ValueError("bad_file_set")
    for refs in data["files"].values():
        if (not isinstance(refs, dict) or set(refs) != {"active", "staged"}
                or not all(isinstance(v, str) and GIT_HEX.fullmatch(v) for v in refs.values())):
            raise ValueError("bad_blob_id")
    return data


def unique_object(pairs):
    items = {}
    for key, value in pairs:
        if key in items:
            raise ValueError("duplicate_key")
        items[key] = value
    return items


def git_blob(data):
    return hashlib.sha1(f"blob {len(data)}\0".encode("ascii") + data,
                        usedforsecurity=False).hexdigest()


def preview(root, active, staged, manifest, active_sha, staged_sha):
    raw_root = Path(root)
    info = raw_root.lstat()
    if (stat.S_ISLNK(info.st_mode)
            or getattr(info, "st_file_attributes", 0)
            & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400)
            or not stat.S_ISDIR(info.st_mode)):
        raise ValueError("bad_workspace")
    root = raw_root.resolve(strict=True)
    active_path = checked_path(root, active, directory=True)
    stage_path = checked_path(root, staged, directory=True)
    if (active_path == stage_path or active_path in stage_path.parents
            or stage_path in active_path.parents):
        raise ValueError("overlapping_releases")
    data = manifest_from(root, manifest)
    if data["base_commit"] != active_sha or data["candidate_commit"] != staged_sha:
        raise ValueError("commit_does_not_match")
    failures = []
    for name in FILES:
        for label, folder in (("active", active), ("staged", staged)):
            try:
                path = checked_path(root, f"{folder}/{name}")
                if git_blob(bounded_file(path, FILE_LIMIT)) != data["files"][name][label]:
                    failures.append({"file": name, "layer": label, "reason": "blob_mismatch"})
            except FileNotFoundError:
                failures.append({"file": name, "layer": label, "reason": "missing"})
            except (OSError, ValueError):
                failures.append({"file": name, "layer": label, "reason": "unsafe_or_unreadable"})
    return {"version": 1, "status": "blocked" if failures else "files_match",
            "base_commit": active_sha, "candidate_commit": staged_sha,
            "files_checked": len(FILES), "failures": failures,
            "verified_ci": False, "modified": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    for name in ("workspace", "active", "staged", "manifest", "expected-base", "expected-candidate"):
        parser.add_argument(f"--{name}", required=True)
    args = parser.parse_args()
    try:
        result = preview(args.workspace, args.active, args.staged, args.manifest,
                         args.expected_base, args.expected_candidate)
    except (OSError, RecursionError, ValueError):
        result = {"version": 1, "status": "blocked",
                  "reason": "invalid_preview_inputs", "modified": False}
    print(json.dumps(result, sort_keys=True))
    return 0 if result["status"] == "files_match" else 1


if __name__ == "__main__":
    raise SystemExit(main())
