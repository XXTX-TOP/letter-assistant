"""Small local changeset check. Only the hosted runner executes full regression."""

import argparse
import ast
import json
import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MODULES = {
    "office/": ("word", "Word/WPS host"),
    "src/": ("editor", "layout and data"),
    "packaging/": ("packaging", "installation and rollback"),
    "windows-native/": ("windows", "installation and rollback"),
    "collab/": ("peer", "real peers"),
    ".github/workflows/": ("ci", "workflow permissions"),
    "tests/": ("qa", "test coverage"),
    "fonts/": ("fonts", "redistribution"),
}


def plan(files: list[str]) -> dict:
    modules: set[str] = set()
    reviews: set[str] = set()
    for name in files:
        if name.endswith("/AGENTS.md") or name in {"AGENTS.md", "docs/delivery.md"}:
            modules.add("guidance")
        elif name == "script/delivery/incremental.py":
            modules.add("build")
            reviews.add("build inputs and output integrity")
        elif name.startswith(("script/delivery/", "tests/delivery/")):
            modules.add("delivery")
        else:
            module, review = next(
                (v for k, v in MODULES.items() if name.startswith(k)), ("other", "unclassified change")
            )
            modules.add(module)
            reviews.add(review)
    return {
        "files": len(files),
        "modules": sorted(modules),
        "review": sorted(reviews),
        "require_full_review": bool(reviews) or not files,
    }


def git(*args: str) -> bytes:
    return subprocess.check_output(["git", *args], cwd=ROOT)


def changes(base: str) -> list[str]:
    sha = git("rev-parse", "--verify", "--end-of-options", base + "^{commit}").decode().strip()
    merge = git("merge-base", sha, "HEAD").decode().strip()
    git("diff", "--check", merge, "--")
    names = git("diff", "--name-only", "--no-renames", "-z", merge, "--")
    names += git("ls-files", "-zo", "--exclude-standard", "--")
    return sorted({os.fsdecode(n) for n in names.split(b"\0") if n})


def verify(files: list[str]) -> None:
    for name in files:
        path = ROOT / name
        if not path.is_file():
            continue
        if not path.resolve().is_relative_to(ROOT) or path.is_symlink():
            raise ValueError("review linked sources separately")
        if name.endswith(".py"):
            ast.parse(path.read_bytes(), filename=name)
        elif name.endswith((".js", ".mjs", ".cjs")):
            # build.py expands placeholders before the browser parses these fragments.
            if b"%%" not in path.read_bytes():
                subprocess.run(["node", "--check", str(path)], check=True)
        elif name.endswith(".json"):
            json.loads(path.read_bytes())


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--base", default="HEAD")
    cli.add_argument("--plan-only", action="store_true")
    args = cli.parse_args()
    selected = changes(args.base)
    print(json.dumps(plan(selected)), flush=True)
    if not args.plan_only:
        verify(selected)
