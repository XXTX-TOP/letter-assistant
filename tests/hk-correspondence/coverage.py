"""Offline audit of a chosen system font face against an external HKSCS 2016 dataset."""
import json
import subprocess
import sys
from pathlib import Path

def query(fmt):
    return subprocess.check_output(["fc-query", "--index", str(int(sys.argv[3])), "-f", fmt,
                                    str(Path(sys.argv[2]).resolve())], text=True).strip()

table = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8-sig"))
points = {int(row["codepoint"], 16) for row in table}
if len(table) != 5033 or len(points) != 5033:
    raise ValueError("Expected 5033 distinct entries in the 2016 release")
missing = points.copy()
for token in query("%{charset}").split():
    bounds = [int(s, 16) for s in token.split("-")]
    missing.difference_update(range(bounds[0], bounds[-1] + 1))
print(query("%{family}"), len(points)-len(missing), "/", len(points), "missing", len(missing),
      " ".join(f"U+{c:04X}" for c in sorted(missing)[:12]))
sys.exit(1 if missing else 0)
