"""Compare packaged HTML script blocks with exact Git blob bytes. No browser or Word."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

CHECK = "src/layout-check.js"
UI = "src/layout-proof-ui.js"
def require(ok, message):
    if not ok:
        raise SystemExit(message)

def sha(data):
    return hashlib.sha256(data).hexdigest()

def git(repo, rev, name):
    return subprocess.check_output(["git", "-C", repo, "cat-file", "blob", rev + ":" + name])

def inspect(kind, path, repo, old, new, expected, manifest):
    data = path.read_bytes()
    pinned = sha(data)
    require(expected == pinned, kind + " file SHA256 mismatch")
    targets = ([("production", new, CHECK), ("detail", new, UI)] if kind == "offline"
               else [("before", old, CHECK), ("after", new, CHECK)])
    blocks = []
    for key, rev, name in targets:
        src = git(repo, rev, name)
        require(src and data.count(src) == 1, key + " source is missing or not unique")
        blocks.append((key, rev, name, data.index(src), len(src), sha(src)))
    lines = path.with_name(manifest).read_text(encoding="utf-8").splitlines()
    matches = [v.split()[0] for v in lines if v.split()[1:] == [path.name]]
    require(matches == [pinned], kind + " manifest mismatch")
    require(data.count(b"const layoutCheck=") == (1 if kind == "offline" else 2), "unexpected declaration count")
    script = data.rindex(b"<script>", 0, blocks[0][3]) + len(b"<script>")
    end = data.index(b"</script>", script)
    result = {"name": path.name, "bytes": len(data), "sha256": pinned,
              "manifest": manifest, "manifestVerified": True, "blocks": {}}
    def line(i):
        return data.count(b"\n", 0, i) + 1
    for key, rev, name, start, size, expected in blocks:
        stop = start + size
        block = data[start:stop]
        require(script <= start and stop <= end, key + " outside script")
        require(sha(block) == expected and data.count(block) == 1, key + " block hash or count mismatch")
        require(git(repo, rev, name) == block, key + " raw Git bytes differ")
        if kind == "reportCheck":
            head = b"const " + key.encode() + b"=(()=>{\n"
            require(data[start-len(head):start] == head and data.startswith(b"return layoutCheck;})();", stop),
                    key + " wrapper mismatch")
        result["blocks"][key] = dict(commit=rev, source=name, offset=start, bytes=size,
            lines=[line(start), line(stop-1)], sha256=expected, exactCopies=1, comparedToGit=True)
    if kind == "offline":
        calls = [b"layoutCheck.compare(preview,value.report)"]
        if git(repo, old, CHECK) != git(repo, new, CHECK):
            require(git(repo, old, CHECK) not in data, "old checker present")
            result["containsOldChecker"] = False
        if git(repo, old, UI) != git(repo, new, UI):
            require(git(repo, old, UI) not in data, "old detail UI present")
            result["containsOldDetailUI"] = False
    else:
        calls = [b"engine.compare(snapshot,report)", b"prior:pick(before),current:pick(after)"]
    result["staticCallLines"] = {}
    for value in calls:
        require(data.count(value, script, end) == 1, "ambiguous call")
        result["staticCallLines"][value.decode()] = line(data.index(value, script, end))
    return result

if __name__ == "__main__":
    import argparse
    import re
    p = argparse.ArgumentParser(description="Verify exact embedded scripts in an independently built file")
    p.add_argument("kind", choices=("offline", "reportCheck"))
    p.add_argument("file", type=Path)
    p.add_argument("repo", type=Path)
    p.add_argument("old")
    p.add_argument("new")
    p.add_argument("digest")
    p.add_argument("--manifest", default="SHA256SUMS", choices=("SHA256SUMS", "SHA256SUMS.txt"))
    args = p.parse_args()
    require(all(re.fullmatch("[0-9a-f]{40}", ref) for ref in (args.old, args.new)), "full commit SHA required")
    out = inspect(args.kind, args.file, args.repo, args.old, args.new, args.digest, args.manifest)
    out["runtimeTested"] = False
    print(json.dumps(out, ensure_ascii=False, indent=2))
