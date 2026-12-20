"""Index committed code once per blob. Include unsaved worktree paths in overlap warnings."""

from __future__ import annotations

import argparse
import json
import os
import posixpath
import re
import sqlite3
import subprocess
from contextlib import closing
from io import BytesIO
from pathlib import Path

from script.delivery import catalog, checks, handoff, workplan

VERSION = 1
TYPES = ("js", "cjs", "mjs", "py", "swift", "inc", "go", "cpp", "h", "sh", "ps1", "nsi", "yml", "html")
SYMBOL = re.compile(
    r"^\s*(?:(?:export|default|async|private|public|final|static|mutating|fileprivate|internal)\s+)*"
    r"(?:function\*?|def|class|struct|enum|interface|func|protocol|const|let|var|type)\s+([A-Za-z_$]\w*)"
)
REFERENCE = re.compile(
    r"(?<![\w./-])([\w.-][\w./-]{0,252}\.(?:js|mjs|cjs|py|swift|inc|go|h|cpp|sh|ps1|nsi|yml|html|css|json))\b"
)
FROM = re.compile(r"^\s*from script\.delivery import (.+)")
SCHEMA = """CREATE TABLE IF NOT EXISTS code_symbols(
 version INTEGER, oid TEXT, summary TEXT, digest TEXT, PRIMARY KEY(version,oid))"""


def extract(code: str) -> dict:
    symbols = []
    refs: set[str] = set()
    for line_no, line in enumerate(code.splitlines(), 1):
        if match := SYMBOL.match(line):
            symbols.append([match[1], line_no])
        refs.update(REFERENCE.findall(line))
        if imports := FROM.match(line):
            for module in imports[1].split(","):
                name = module.strip().split(" ", 1)[0]
                if name.isidentifier():
                    refs.add(f"script/delivery/{name}.py")
    return {"symbols": symbols, "refs": sorted(refs)}


def eligible(path: str, size: int) -> bool:
    return (
        0 < size <= 300_000
        and "/vendor/" not in "/" + path
        and path.endswith(tuple("." + ext for ext in TYPES))
        and (
            "/" not in path
            or path.startswith(
                (
                    "src/",
                    "tests/",
                    "script/delivery/",
                    "packaging/",
                    "office/",
                    ".github/workflows/",
                    "collab/",
                    "windows-native/",
                )
            )
        )
    )


def blobs(missing: dict[str, int]) -> dict[str, dict]:
    if not missing:
        return {}
    if sum(missing.values()) > 48 * 1024 * 1024:
        raise ValueError("too many new source bytes to index at once")
    data = BytesIO(
        subprocess.check_output(
            ["git", "cat-file", "--batch"],
            input="".join(oid + "\n" for oid in missing).encode(),
            cwd=checks.ROOT,
        )
    )
    out = {}
    for oid, size in missing.items():
        if data.readline() != f"{oid} blob {size}\n".encode():
            raise ValueError("unexpected object")
        body = data.read(size)
        if len(body) != size or data.read(1) != b"\n":
            raise ValueError("short blob")
        out[oid] = extract(body.decode("utf-8", "replace") if b"\0" not in body else "")
    return out


def index(db: sqlite3.Connection, entries: dict[str, tuple[str, int]]) -> tuple[dict, int]:
    db.execute(SCHEMA)
    rows: dict[str, dict] = {}
    missing: dict[str, int] = {}
    for oid, size in set(entries.values()):
        row = db.execute(
            "SELECT summary,digest FROM code_symbols WHERE version=? AND oid=?", (VERSION, oid)
        ).fetchone()
        if row and row[1] == catalog.digest([VERSION, oid, row[0]]):
            rows[oid] = json.loads(row[0])
        else:
            missing[oid] = size
    new = blobs(missing)
    if new:
        with db:
            for oid, value in new.items():
                summary = json.dumps(value, separators=(",", ":"))
                db.execute(
                    "INSERT OR REPLACE INTO code_symbols VALUES (?,?,?,?)",
                    (VERSION, oid, summary, catalog.digest([VERSION, oid, summary])),
                )
    rows.update(new)
    return {path: rows[oid] for path, (oid, _) in entries.items()}, len(new)


def describe(path: str) -> dict:
    modules = sorted(catalog.modules(path))
    owners = sorted({catalog.MODULES[m][0] for m in modules if m in catalog.MODULES})
    return {"modules": modules, "reviewers": owners or ["coord"]}


def graph(items: dict[str, dict], tracked: set[str]) -> dict:
    result = {}
    reverse: dict[str, set[str]] = {}
    for name, item in items.items():
        refs = set()
        roots = [posixpath.dirname(name), ""]
        if name == "build.py":
            roots += ["src"]
        for raw in item["refs"]:
            for root in roots:
                candidate = posixpath.normpath(posixpath.join(root, raw))
                if candidate in tracked and candidate != name:
                    refs.add(candidate)
                    reverse.setdefault(candidate, set()).add(name)
                    break
        result[name] = {**describe(name), "symbols": item["symbols"], "references": sorted(refs)}
    for path, item in result.items():
        item["referenced_by"] = sorted(reverse.get(path, ()))
    return result


def overlap(left: list[str], right: list[str]) -> list[dict]:
    return [
        {"here": a, "peer": b, **describe(a)}
        for a in sorted(set(left))
        for b in sorted(set(right))
        if workplan.overlap([a], [b])
    ]


def resolve(name: str) -> str:
    return checks.git("rev-parse", "--verify", "--end-of-options", name + "^{commit}").decode().strip()


def paths(*args: str) -> list[str]:
    return [os.fsdecode(name) for name in checks.git(*args).split(b"\0") if name]


def scan(db: sqlite3.Connection, find: str = "", peer: str = "", at: str = "") -> dict:
    sha = resolve(at or "HEAD")
    entries = {}
    tracked = set()
    for line in checks.git("ls-tree", "-r", "-l", "-z", sha).split(b"\0"):
        if not line:
            continue
        header, raw = line.split(b"\t", 1)
        mode, kind, oid, size = header.decode().split()
        name = os.fsdecode(raw)
        if kind != "blob" or not mode.startswith("100"):
            continue
        tracked.add(name)
        if eligible(name, int(size)):
            entries[name] = (oid, int(size))
    items, count = index(db, entries)
    mapped = graph(items, tracked)
    output: dict = {
        "sha": sha,
        "indexed": len(items),
        "new_blobs": count,
        "symbols": sum(len(item["symbols"]) for item in items.values()),
        "references": sum(len(item["references"]) for item in mapped.values()),
    }
    if find:
        query = find.casefold()
        hits = {}
        for path, value in mapped.items():
            symbols = [s for s in value["symbols"] if query in s[0].casefold()]
            if query in path.casefold() or symbols:
                hits[path] = {**value, "symbols": symbols}
        output["matches"] = hits
    if peer:
        other = resolve(peer)
        base = checks.git("merge-base", sha, other).decode().strip()
        diff = ("diff", "--name-only", "--no-renames", "-z", base)
        # Do not rely on a clean diff. Overlap warnings should still work mid-edit.
        here = (
            paths(*diff, sha, "--")
            if at
            else sorted(set(paths(*diff, "--") + paths("ls-files", "-zo", "--exclude-standard", "--")))
        )
        there = paths(*diff, other, "--")
        output.update(
            {
                "peer": other,
                "base": base,
                "worktree_included": not at,
                "shared_paths": overlap(here, there),
                "impact": catalog.route(here) if here else None,
            }
        )
    return output


def cli() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--store",
        type=Path,
        default=Path(os.environ.get("LA_DELIVERY_DIR", Path.home() / ".local/state/letter-assistant")),
    )
    parser.add_argument("--find", default="")
    parser.add_argument("--peer", default="")
    parser.add_argument("--at", default="")
    args = parser.parse_args()
    with closing(handoff.open_store(args.store)) as db:
        print(json.dumps(scan(db, args.find, args.peer, args.at), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    cli()
