"""Synthetic release contract, with no service calls or installed packages."""
from copy import deepcopy
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "packaging"))
from release_assets import SUMS, checksums, names, sha, verify_release

assert len(names("1.6.9")) == 14
version = "1.6.10"
with TemporaryDirectory() as tmp:
    root = Path(tmp)
    for name in names(version):
        (root / name).write_bytes(name.encode())
    (root / "draft.tmp").write_text("local-only")
    contents = checksums(root, version)
    assert b"draft.tmp" not in contents
    (root / SUMS).write_bytes(contents)
    assets = [{"name": n, "size": (root / n).stat().st_size, "digest": "sha256:" + sha(root / n),
               "state": "uploaded"} for n in names(version) + [SUMS]]
    assert len(assets) == 16 and any(a["name"].endswith("LayoutLab.zip") for a in assets)
    release = {"tagName": "v" + version, "assets": assets}
    verify_release(release, contents, version)
    for label in ("missing", "unexpected", "duplicate", "partial", "damaged", "stale", "extra-line", "wrong-tag"):
        bad = deepcopy(release)
        data, rows = contents, bad["assets"]
        if label == "missing":
            rows.pop()
        elif label == "unexpected":
            rows.append(dict(rows[0], name="draft.tmp"))
        elif label == "duplicate":
            rows[-1] = rows[0]
        elif label == "partial":
            rows[0]["state"] = "starter"
        elif label == "damaged":
            rows[0]["digest"] = "sha256:" + "0" * 64
        elif label == "stale":
            rows[-1]["digest"] = rows[0]["digest"]
        elif label == "extra-line":
            data += contents.splitlines(keepends=True)[0]
        elif label == "wrong-tag":
            bad["tagName"] = "v1.6.8"
        try:
            verify_release(bad, data, version)
        except ValueError:
            continue
        raise AssertionError(label)
print("Release inventory checked with 16 files and 8 rejection cases")
