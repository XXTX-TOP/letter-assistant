"""Conservative impact filter for the offline editor performance comparison.

Only a pull request whose entire change set is known not to feed the offline
editor/runtime or this benchmark can skip the expensive cross-version timing.
Functional tests and specialized native/Office checks are not filtered here.
"""
from pathlib import Path
import json
import os
import re
import subprocess
import sys
import unittest

# These documents are not incorporated by build.py. Never allow an arbitrary
# .md path: a template/fixture or script input may happen to use that extension.
DOCS = frozenset({
    "README.md", "GUIDE.md", "TEMPLATES.md", "WORD-IMPORT.md",
    "ENGINEERING.md", "PERFORMANCE.md",
    "docs/format-research.md", "docs/mac-preview-performance.md",
    "docs/stable-release.md", "docs/maintenance-editor.png",
})

# These are separate Go/Windows native build/test steps. They do not build
# the HTML exercised by regression.yml's Chromium offline comparison.
# Keep exact paths; changes to any new/shared/regression workflow run the gate.
INDEPENDENT_NATIVE = frozenset({
    ".github/actions/go-build-cache/action.yml",
    ".github/actions/windows-native-cache/action.yml",
    ".github/workflows/peer.yml", ".github/workflows/win-native.yml",
    ".github/workflows/win-pair.yml", ".github/workflows/platforms.yml",
    "windows-native/build.cmd", "windows-native/vendor.py",
})


def required(event, paths):
    """Fail closed: an unknown event, empty/missing diff or path needs timing."""
    if event != "pull_request":
        return True, "非 PR 运行，保留完整性能门禁"
    if not paths:
        return True, "改动范围缺失或为空，保守运行完整性能门禁"
    unknown = sorted(set(paths) - DOCS - INDEPENDENT_NATIVE)
    if unknown:
        return True, "包含离线性能相关或未知路径，保守运行完整性能门禁"
    return False, "全部改动仅涉及已知独立文档或 native/Go 构建测试入口"


def pr_paths(event_file):
    """Compare the actual PR merge base to head, including both rename sides."""
    event = json.loads(Path(event_file).read_text(encoding="utf-8"))
    pr = event["pull_request"]
    base, head = pr["base"]["sha"], pr["head"]["sha"]
    if not all(isinstance(sha, str) and re.fullmatch(r"[0-9a-f]{40}", sha)
               for sha in (base, head)):
        raise ValueError("invalid PR commit")
    # Fetch-depth:0 in the regression checkout. Missing commits, malformed
    # paths and an empty diff fail closed. No shell expansion or PR text.
    result = subprocess.run(
        ["git", "diff", "--name-only", "--no-renames", "-z", base + "..." + head, "--"],
        check=True, capture_output=True
    )
    return [name.decode("utf-8", errors="strict")
            for name in result.stdout.split(b"\0") if name]


def decide():
    event = os.environ.get("GITHUB_EVENT_NAME", "")
    paths = None
    if event == "pull_request":
        try:
            paths = pr_paths(os.environ["GITHUB_EVENT_PATH"])
        except (KeyError, ValueError, TypeError, OSError, subprocess.SubprocessError):
            pass
    needed, reason = required(event, paths)
    value = str(needed).lower()
    print(f"offline-performance required={value}; {reason}; paths={len(paths or [])}")
    outcome = f"离线跨版本性能比较：{'执行' if needed else '跳过（仅 PR）'}。{reason}。功能回归不受影响。\n"
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as f:
        f.write(f"required={value}\n")
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f:
            f.write(outcome)


class ImpactTests(unittest.TestCase):
    def test_pr8_cache_only(self):
        self.assertFalse(required("pull_request", [
            ".github/actions/go-build-cache/action.yml",
            ".github/actions/windows-native-cache/action.yml",
            ".github/workflows/peer.yml", ".github/workflows/win-native.yml",
        ])[0])

    def test_docs(self):
        self.assertFalse(required("pull_request", ["README.md", "GUIDE.md"])[0])
        self.assertTrue(required("pull_request", ["src/header.html"])[0])

    def test_runtime_and_unknown(self):
        for name in ("src/preview.js", "src/layout.js", "fonts/Song.ttf",
                     "src/docx.js", "build.py", "packaging/font_payload.py",
                     ".github/workflows/regression.yml", "tests/perf.cjs",
                     "tests/layout-paired-perf.cjs", "tests/compare.py",
                     "tests/perf-impact.py", "tests/fixtures/synthetic.md",
                     ".github/actions/new/action.yml", "new-file"):
            with self.subTest(name=name):
                self.assertTrue(required("pull_request", [name])[0])
                self.assertTrue(required("pull_request", ["README.md", name])[0])

    def test_fail_closed_and_non_pr(self):
        for event in ("push", "workflow_dispatch", "schedule", "release", "",
                      "pull_request_target"):
            self.assertTrue(required(event, ["README.md"])[0])
        self.assertTrue(required("pull_request", None)[0])
        self.assertTrue(required("pull_request", [])[0])

    def test_rename_deleted_source_forces_gate(self):
        # git diff --no-renames emits the old and new paths independently.
        self.assertTrue(required("pull_request", ["src/preview.js", "README.md"])[0])


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        unittest.main(argv=[sys.argv[0]])
    elif not sys.argv[1:]:
        decide()
    else:
        raise SystemExit("usage: perf-impact.py [--self-test]")
