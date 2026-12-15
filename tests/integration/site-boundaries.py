"""Exercise the Word site guard against a throwaway local Git index.

Use --source for the checkout and --guard for a separately staged guard.
All site data is synthetic. No existing Git worktree, remote or site is used.
"""
import argparse
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys
from tempfile import TemporaryDirectory


def exercise(root, sandbox, guard):
    if not guard.is_file():
        raise ValueError("Word site guard missing in selected source")
    ribbon = runpy.run_path(str(root / "office/ribbon.py"))
    names = set(("Fluent-LICENSE.txt LICENSE.txt collector.js commands.html commands.js "
                 "editing.js engine.js fflate-LICENSE.txt inspect.js manifest.xml rules.js "
                 "taskpane.css taskpane.html taskpane.js version.json icons/app32.png "
                 "icons/app64.png").split())
    names.update(f"icons/{key}{n}.png" for key in ribbon["ICONS"] for n in ribbon["SIZES"])
    target, source = sandbox / "checkout", sandbox / "input"
    protected = {"index.html": b"landing", "editor/index.html": b"editor",
                 "LICENSE.txt": b"terms", ".nojekyll": b""}
    for folder in (target, source):
        (folder / "word/icons").mkdir(parents=True)
        (folder / ".nojekyll").write_bytes(b"")
        for name in names:
            (folder / "word" / name).write_text("mock " + name, encoding="ascii")
    (target / "editor").mkdir()
    for name, content in protected.items():
        (target / name).write_bytes(content)

    # Equal timestamps and sizes force comparison by content.
    for folder, content in ((target, b"old"), (source, b"new")):
        item = folder / "word/version.json"
        item.write_bytes(content)
        os.utime(item, (1700000000, 1700000000))

    env = {k: v for k, v in os.environ.items() if k in ("PATH", "SYSTEMROOT", "LANG")}
    env.update(HOME=str(sandbox), GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull,
               GIT_ALLOW_PROTOCOL="file", GIT_TERMINAL_PROMPT="0")

    def run(*args, refuse=None):
        result = subprocess.run(args, env=env, cwd=target, capture_output=True,
                                text=True, timeout=15)
        if refuse is None:
            result.check_returncode()
        elif result.returncode == 0 or "ValueError: " + refuse not in result.stderr:
            raise ValueError(f"Expected rejection for {refuse}, got {result.stderr[-150:]}")
        return result.stdout.strip()

    git = ("git", "-c", "core.hooksPath=" + os.devnull, "-c", "core.autocrlf=false")
    run(*git, "init", "--quiet", "--template=", "--object-format=sha1")
    run(*git, "add", "-A", "--", ".")
    run(*git, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
        "commit", "-qm", "Synthetic site")
    check = (sys.executable, "-IB", guard, source)
    plan = run(*check, "before")
    if not re.fullmatch("[0-9a-f]{64}", plan):
        raise ValueError("Missing preflight plan")
    run("rsync", "-ac", "--delete", str(source / "word") + "/", "word/")
    run(*git, "add", "-A", "--", "word/")
    run(*check, "staged", plan)
    changed = run(*git, "diff", "--cached", "--name-only")
    if changed != "word/version.json" or run(*git, "show", ":word/version.json") != "new":
        raise ValueError("Stale or unexpected staged asset")
    if any((target / path).read_bytes() != content for path, content in protected.items()):
        raise ValueError("Non-Word site content changed")
    run(*check, "staged", "0" * 64, refuse="checkout or release changed during sync")
    (target / "index.html").write_bytes(b"unexpected")
    run(*git, "add", "--", "index.html")
    run(*check, "staged", plan, refuse="unexpected index, worktree, or non-Word change")
    (target / "index.html").write_bytes(protected["index.html"])
    run(*git, "add", "--", "index.html")
    (target / ".nojekyll.bak").write_bytes(b"unexpected")
    run(*check, "staged", plan, refuse="unexpected disk paths")
    print(f"OK Word paths={len(names)} staged={changed} protected={len(protected)} refusals=3")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument("--guard", type=Path, help="Trusted local check_word_pages.py")
    args = parser.parse_args()
    root = args.source.resolve()
    guard = args.guard.resolve() if args.guard else root / "script/check_word_pages.py"
    with TemporaryDirectory() as tmp:
        exercise(root, Path(tmp).resolve(), guard)


if __name__ == "__main__":
    main()
