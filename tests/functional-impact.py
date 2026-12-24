"""Path impact for functional regression; only ordinary PRs can omit a group.

A successful product-contact job still executes its original smoke test.
The remaining checks use explicit GitHub skipped job conclusions, never
synthetic test results. Release receipts are not produced from a PR.
"""
from pathlib import Path
import json
import os
import re
import runpy
import subprocess
import sys
import tempfile
import unittest

GROUPS = ("word-pane", "visual", "regression")
FULL = frozenset(GROUPS)

# Exact paths only: all shared src (including the concatenated editor and
# Word engine), templates/fonts, generators, packaging, release and workflow
# controls, shared test fixtures and newly introduced files are full scope.
DOCS = frozenset({
    "README.md", "GUIDE.md", "TEMPLATES.md", "WORD-IMPORT.md", "ENGINEERING.md",
    "PERFORMANCE.md", "docs/format-research.md", "docs/mac-preview-performance.md",
    "docs/maintenance-editor.png",
})
# Office-specific UI assets: office/package.py and the shared engine are
# intentionally not here. The independent DOCX render / 100-sample visual
# suite reads the offline src engine, not these task-pane assets.
OFFICE_UI = frozenset({
    "office/word/taskpane.html", "office/word/taskpane.css", "office/word/taskpane.js",
    "office/word/commands.html", "office/word/commands.js", "office/word/editing.js",
    "office/word/inspect.js", "office/word/collector.js", "office/word/manifest.xml",
    "office/wps/taskpane.html", "office/wps/taskpane.css", "office/wps/taskpane.js",
    "office/wps/collector.js", "office/wps/main.js", "office/wps/ribbon.xml",
})
# Standalone test entrypoints only. Shared test helpers and laboratory
# orchestration (including all layout sampling scripts) remain full scope.
VISUAL_TEST = frozenset({"tests/visual.py"})
PANE_TEST = frozenset({"tests/layout/word-editor.cjs"})
REGRESSION_TEST = frozenset({
    "tests/assessment-ui.cjs", "tests/daily-entry.cjs", "tests/filing-ui.cjs",
    "tests/import.cjs", "tests/interview-ui.cjs", "tests/marks-ui.cjs",
    "tests/notice-ui.cjs", "tests/project-ui.cjs", "tests/resident-ui.cjs",
    "tests/template-ui.cjs", "tests/vault-ui.cjs",
})


def select(event, paths):
    if event != "pull_request":
        return FULL, "非普通 PR（包括 push、手动、定时、发布），保留全量范围"
    if not paths:
        return FULL, "无法确定完整变更清单或空变更，保留全量范围"
    chosen = set()
    for path in paths:
        if path in DOCS:
            continue
        if path in OFFICE_UI:
            chosen.update(("word-pane", "regression"))
        elif path in VISUAL_TEST:
            chosen.add("visual")
        elif path in PANE_TEST:
            chosen.add("word-pane")
        elif path in REGRESSION_TEST:
            chosen.add("regression")
        else:
            return FULL, "包含共享核心、控制流程或未登记路径，保留全量范围"
    # Do not silently skip a benchmark still required by its independent
    # impact policy, even when no offline functional group was selected.
    # That benchmark lives inside the existing regression job.
    perf = runpy.run_path(str(Path(__file__).with_name("perf-impact.py")))["required"]
    if perf(event, paths)[0]:
        chosen.add("regression")
    return frozenset(chosen), "所有路径均在已核范围内；保留受影响功能组及独立性能门禁"


def pr_paths(event_file):
    event = json.loads(Path(event_file).read_text(encoding="utf-8"))
    pr = event["pull_request"]
    base, head = pr["base"]["sha"], pr["head"]["sha"]
    if not all(isinstance(sha, str) and re.fullmatch(r"[0-9a-f]{40}", sha)
               for sha in (base, head)):
        raise ValueError("invalid PR commit")
    # Do not rely on GitHub's workflow paths (limited file list), the REST
    # 3000-file pagination ceiling, or the last single pushed commit.
    # The checkout is fetch-depth:0 so this compares the real full PR range.
    bases = subprocess.run(["git", "merge-base", "--all", base, head], check=True,
                           capture_output=True, timeout=30).stdout.splitlines()
    if len(bases) != 1:
        raise ValueError("missing or ambiguous merge base")
    raw = subprocess.run(["git", "diff", "--name-only", "--no-ext-diff",
                          "--no-renames", "-z", bases[0].decode("ascii"), head, "--"],
                         check=True, capture_output=True, timeout=30).stdout
    # --no-renames retains both source and destination, including a removed
    # shared source renamed into an otherwise allowed documentation path.
    if raw and not raw.endswith(b"\0"):
        raise ValueError("unterminated diff")
    paths = [p.decode("utf-8", errors="strict") for p in raw.split(b"\0") if p]
    count = pr.get("changed_files")
    if count is not None and (type(count) is not int or count < 0 or len(paths) < count):
        raise ValueError("diff shorter than event changed-file count")
    if len(paths) > 3000 or len(paths) != len(set(paths)):
        raise ValueError("oversized or duplicate path list")
    return paths


def decide():
    event = os.environ.get("GITHUB_EVENT_NAME", "")
    paths = None
    if event == "pull_request":
        try:
            paths = pr_paths(os.environ["GITHUB_EVENT_PATH"])
        except (KeyError, ValueError, TypeError, OSError, subprocess.SubprocessError):
            pass
    selected, reason = select(event, paths)
    print(f"functional-impact: {reason}; paths={len(paths or [])}")
    summary = [
        "## 功能回归范围",
        f"{reason}；已取改动路径数：{len(paths or [])}。",
        "| 功能组 | 范围 |",
        "|---|---|",
        "| product-contact | 执行真实产品联系信息烟测 |",
    ]
    for group in GROUPS:
        run = group in selected
        summary.append(f"| {group} | {'执行' if run else '范围外，不执行（非通过证明）'} |")
        print(f"{group}={'true' if run else 'false'}")
    summary.append("普通 PR 的范围外任务将显示 skipped；不得用于正式发布回执。手动 pane_only 是既有非发布专项诊断。")
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as stream:
        for group in GROUPS:
            stream.write(f"{group}={'true' if group in selected else 'false'}\n")
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as stream:
            stream.write("\n".join(summary) + "\n")


class ImpactTests(unittest.TestCase):
    def test_groups(self):
        cases = [
            (["README.md", "GUIDE.md"], set()),
            (["office/word/taskpane.js"], {"word-pane", "regression"}),
            (["office/wps/taskpane.css"], {"word-pane", "regression"}),
            (["tests/visual.py"], {"visual", "regression"}),
            (["tests/layout/word-editor.cjs"], {"word-pane", "regression"}),
            (["tests/notice-ui.cjs"], {"regression"}),
            (["tests/visual.py", "office/word/taskpane.js"], FULL),
            (["README.md", "src/layout.js"], FULL),
        ]
        for paths, expected in cases:
            with self.subTest(paths=paths):
                self.assertEqual(select("pull_request", paths)[0], expected)

    def test_unknown_and_shared(self):
        for path in ("src/layout.js", "src/preview.js", "src/header.html", "src/handbook.json",
                     "src/word-font-report.js", "fonts/Song.ttf", "build.py", "build_cloud.py",
                     "office/engine.py", "office/package.py", "packaging/main.swift",
                     "tests/layout/samples.py", "tests/layout/word-font-ui.cjs",
                     "tests/perf-impact.py", "tests/functional-impact.py", "tests/hosted-only.cjs",
                     "script/stable_gate.py", ".github/workflows/regression.yml",
                     ".github/actions/npm-test-cache/action.yml", "docs/new.md",
                     "office/new-feature.js", ".gitattributes", "AGENTS.md"):
            with self.subTest(path=path):
                self.assertEqual(select("pull_request", [path])[0], FULL)

    def test_full_non_pr(self):
        for event in ("push", "schedule", "workflow_dispatch", "release", "workflow_call",
                      "pull_request_target", ""):
            self.assertEqual(select(event, ["README.md"])[0], FULL)
        for paths in (None, []):
            self.assertEqual(select("pull_request", paths)[0], FULL)

    def test_cli_real_git_diff(self):
        # Hosted self-test uses actual git commits and the real CLI output,
        # not mock paths or fabricated release evidence.
        with tempfile.TemporaryDirectory(prefix="functional-impact-") as name:
            p = Path(name)
            def git(*args):
                return subprocess.check_output(["git", "-C", str(p), *args],
                                               stderr=subprocess.STDOUT).decode().strip()
            def write(path, text):
                f = p / path
                f.parent.mkdir(parents=True, exist_ok=True)
                f.write_text(text, encoding="utf-8")
            git("init", "-q")
            git("config", "user.email", "synthetic@example.invalid")
            git("config", "user.name", "Synthetic impact proof")
            for path in ("README.md", "src/layout.js", "office/word/taskpane.js",
                         "tests/notice-ui.cjs", "tests/visual.py"):
                write(path, path + "\n")
            git("add", ".")
            git("commit", "-qm", "base")
            base = git("rev-parse", "HEAD")
            event_file, output, summary = p/"event.json", p/"output.txt", p/"summary.md"
            def check(label, event, revision, expected, count=None):
                pr = {"base": {"sha": base}, "head": {"sha": revision}}
                if count is not None:
                    pr["changed_files"] = count
                event_file.write_text(json.dumps({"pull_request": pr}), encoding="utf-8")
                output.write_text("", encoding="utf-8")
                summary.write_text("", encoding="utf-8")
                env = dict(os.environ, GITHUB_EVENT_NAME=event, GITHUB_EVENT_PATH=str(event_file),
                           GITHUB_OUTPUT=str(output), GITHUB_STEP_SUMMARY=str(summary))
                result = subprocess.check_output([sys.executable, str(Path(__file__).resolve())],
                                                 cwd=p, env=env, text=True)
                values = dict(line.split("=") for line in output.read_text().splitlines())
                self.assertEqual(values, {k: "true" if k in expected else "false" for k in GROUPS})
                self.assertIn("product-contact", summary.read_text())
                print(f"Hosted CLI proof [{label}]: {result.strip()}", flush=True)
            def change(path):
                git("reset", "--hard", base)
                write(path, "new text\n")
                git("add", path)
                git("commit", "-qm", path)
                return git("rev-parse", "HEAD")
            docs = change("README.md")
            check("docs only", "pull_request", docs, set(), 1)
            check("partial diff rejected", "pull_request", docs, FULL, 2)
            for event in ("push", "workflow_dispatch", "schedule", "release"):
                check("full " + event, event, docs, FULL)
            office = change("office/word/taskpane.js")
            check("Office only", "pull_request", office, {"word-pane", "regression"}, 1)
            test = change("tests/notice-ui.cjs")
            check("offline test only", "pull_request", test, {"regression"}, 1)
            visual = change("tests/visual.py")
            check("visual test", "pull_request", visual, {"visual", "regression"}, 1)
            layout = change("src/layout.js")
            check("shared layout", "pull_request", layout, FULL, 1)
            check("missing revision", "pull_request", "0"*40, FULL)
            check("empty diff", "pull_request", base, FULL, 0)
            git("reset", "--hard", base)
            (p/"docs").mkdir()
            git("mv", "src/layout.js", "docs/format-research.md")
            git("commit", "-qm", "rename shared source to allowed doc")
            check("rename source", "pull_request", git("rev-parse", "HEAD"), FULL, 1)


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        unittest.main(argv=[sys.argv[0]], verbosity=2)
    elif not sys.argv[1:]:
        decide()
    else:
        raise SystemExit("usage: functional-impact.py [--self-test]")
