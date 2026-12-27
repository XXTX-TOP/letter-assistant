"""Offline verifier for a pre-reviewed native fixture source bundle.

This tool deliberately cannot fetch, compile, execute, dispatch, or approve code.
The expected manifest SHA-256 comes from the trusted reviewer independently of
the candidate and its bundle. Use only inside an isolated private QA worker.
"""
import argparse
import hashlib
import json
import os
import re
import stat
from pathlib import Path

REPOSITORY = "XXTX-TOP/letter-assistant"
PROFILES = {
    "spotlight-metadata": ("packaging/NativeSpotlight.swift", "tests/NativeSpotlightTest.swift"),
    "natural-language": ("packaging/NativeLanguage.swift", "tests/NativeLanguageTest.swift"),
    "file-integrity": ("packaging/NativeFileIntegrity.swift", "tests/NativeFileIntegrityTest.swift"),
    "quick-look": ("packaging/NativeQuickLook.swift", "tests/NativeQuickLookTest.swift"),
    "speech-inventory": ("packaging/NativeSpeech.swift", "tests/NativeSpeechTest.swift"),
}
MAX_MANIFEST = 16 * 1024
MAX_FILE = 2 * 1024 * 1024
HEX40 = re.compile(r"[0-9a-f]{40}")
HEX64 = re.compile(r"[0-9a-f]{64}")
DIRECTORY_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
FILE_FLAGS = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK

class Rejected(ValueError):
    """A fixed validation category, not source content or a local path."""

def require(ok, why):
    if not ok:
        raise Rejected(why)

def digest(data):
    return hashlib.sha256(data).hexdigest()

def git_blob(data):
    # Git identity is supplemental to the independent SHA-256.
    return hashlib.sha1(b"blob " + str(len(data)).encode("ascii") + b"\0" + data).hexdigest()

def unique_object(items):
    result = {}
    for key, value in items:
        require(key not in result, "duplicate-key")
        result[key] = value
    return result

def canonical(data):
    return (json.dumps(data, sort_keys=True, separators=(",",":"), ensure_ascii=True) + "\n").encode("ascii")

def reject_constant(_):
    raise Rejected("invalid-json")

def read_bounded(fd, limit):
    info = os.fstat(fd)
    require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1, "not-private-regular-file")
    require(0 <= info.st_size <= limit, "size-limit")
    result = bytearray()
    while len(result) <= limit:
        part = os.read(fd, min(65536, limit + 1 - len(result)))
        if not part:
            break
        result.extend(part)
    require(len(result) == info.st_size and len(result) <= limit, "size-changed")
    return bytes(result)

def private_directory(fd):
    info = os.fstat(fd)
    require(stat.S_ISDIR(info.st_mode) and info.st_uid == os.getuid() and
            (stat.S_IMODE(info.st_mode) & 0o077) == 0, "directory-not-private")

def source_bytes(root_fd, path):
    folder, leaf = path.split("/")
    folder_fd = os.open(folder, DIRECTORY_FLAGS, dir_fd=root_fd)
    try:
        private_directory(folder_fd)
        fd = os.open(leaf, FILE_FLAGS, dir_fd=folder_fd)
        try:
            info = os.fstat(fd)
            require(info.st_uid == os.getuid() and (stat.S_IMODE(info.st_mode) & 0o077) == 0,
                    "source-not-private")
            return read_bounded(fd, MAX_FILE)
        finally:
            os.close(fd)
    finally:
        os.close(folder_fd)

def verify(manifest, approved_sha, expected_commit, expected_profile, source_root):
    require(type(approved_sha) is str and HEX64.fullmatch(approved_sha), "approval-sha")
    require(0 < len(manifest) <= MAX_MANIFEST and digest(manifest) == approved_sha, "unapproved-manifest")
    require(type(expected_commit) is str and HEX40.fullmatch(expected_commit), "commit-sha")
    require(expected_profile in PROFILES, "unknown-profile")
    try:
        data = json.loads(manifest.decode("utf-8"), object_pairs_hook=unique_object,
                          parse_constant=reject_constant)
    except (UnicodeError, json.JSONDecodeError):
        raise Rejected("invalid-json") from None
    require(type(data) is dict and set(data) == {"schema","repository","commit","profile","files"}, "manifest-schema")
    require(canonical(data) == manifest, "noncanonical-manifest")
    require(type(data["schema"]) is int and data["schema"] == 1 and data["repository"] == REPOSITORY,
            "manifest-identity")
    require(data["commit"] == expected_commit and data["profile"] == expected_profile, "wrong-candidate")
    files = data["files"]
    expected_paths = PROFILES[expected_profile]
    require(type(files) is list and len(files) == len(expected_paths), "file-count")
    for entry, path in zip(files, expected_paths):
        require(type(entry) is dict and set(entry) == {"path","size","sha256","git_blob"}, "entry-schema")
        require(entry["path"] == path, "unapproved-path")
        require(type(entry["size"]) is int and 0 < entry["size"] <= MAX_FILE, "entry-size")
        require(type(entry["sha256"]) is str and HEX64.fullmatch(entry["sha256"]) and
                type(entry["git_blob"]) is str and HEX40.fullmatch(entry["git_blob"]), "entry-digest")
    # Do not walk arbitrary directories. Open only the two known private
    # directories and exact source filenames without following symlinks.
    root_fd = os.open(source_root, DIRECTORY_FLAGS)
    try:
        private_directory(root_fd)
        require(set(os.listdir(root_fd)) == {"packaging","tests"}, "unexpected-root-entry")
        for folder in ("packaging","tests"):
            fd = os.open(folder, DIRECTORY_FLAGS, dir_fd=root_fd)
            try:
                private_directory(fd)
                require(set(os.listdir(fd)) == {p.split("/")[1] for p in expected_paths if p.startswith(folder + "/")},
                        "unexpected-source-entry")
            finally:
                os.close(fd)
        for entry in files:
            raw = source_bytes(root_fd, entry["path"])
            require(len(raw) == entry["size"] and digest(raw) == entry["sha256"] and
                    git_blob(raw) == entry["git_blob"], "source-integrity")
    finally:
        os.close(root_fd)
    # No source text, local path or shell command in the receipt.
    return {"schema": 1, "kind": "reviewed-source-verification-only", "repository": REPOSITORY,
            "commit": expected_commit, "profile": expected_profile, "manifest_sha256": approved_sha,
            "verified_files": len(files), "execution_verified": False}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--approved-sha", required=True)
    parser.add_argument("--commit", required=True)
    parser.add_argument("--profile", choices=tuple(PROFILES), required=True)
    parser.add_argument("--source-root", type=Path, required=True)
    args = parser.parse_args()
    try:
        fd = os.open(args.manifest, FILE_FLAGS)
        try:
            manifest = read_bounded(fd, MAX_MANIFEST)
        finally:
            os.close(fd)
        receipt = verify(manifest, args.approved_sha, args.commit, args.profile, args.source_root)
    except Rejected as error:
        print("REJECTED:", error)
        return 1
    except (OSError, ValueError, TypeError, OverflowError, RecursionError):
        print("REJECTED: invalid-or-unavailable-input")
        return 1
    print(json.dumps(receipt, sort_keys=True))
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
