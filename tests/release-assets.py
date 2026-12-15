"""Synthetic release contract, with no service calls or installed packages."""
from copy import deepcopy
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "packaging"))
from release_assets import SUMS, checksums, names, sha, verify_release

def mac_files(version, guided):
    suffixes = [".pkg", "-Setup.pkg"] if guided else [".pkg"]
    return {f"LetterAssistant-{version}-macOS-{arch}{suffix}"
            for arch in ("arm64", "x86_64") for suffix in suffixes}


old = names("1.6.9")
assert len(old) == 14 and {n for n in old if n.endswith(".pkg")} == mac_files("1.6.9", False)
version = "1.6.10"
expected = mac_files(version, True)
assert {n for n in names(version) if n.endswith(".pkg")} == expected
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
    assert len(assets) == 18 and any(a["name"].endswith("LayoutLab.zip") for a in assets)
    for arch in ("arm64", "x86_64"):
        component, = root.glob(f"*-macOS-{arch}.pkg")
        setup, = root.glob(f"*-macOS-{arch}-Setup.pkg")
        assert component != setup and setup.stem == component.stem + "-Setup"
        assert component.name.encode() in contents and setup.name.encode() in contents
    release = {"tagName": "v" + version, "assets": assets}
    verify_release(release, contents, version)
    cases = ("missing", "unexpected", "duplicate", "partial", "damaged", "stale", "extra-line", "wrong-tag",
             "missing-component", "missing-setup", "swapped-mac", "setup-omitted-from-sums")
    for label in cases:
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
        elif label == "missing-component":
            rows[:] = [a for a in rows if not a["name"].endswith("-macOS-arm64.pkg")]
        elif label == "missing-setup":
            rows[:] = [a for a in rows if not a["name"].endswith("-macOS-x86_64-Setup.pkg")]
        elif label == "swapped-mac":
            flat = next(a for a in rows if a["name"].endswith("-macOS-x86_64.pkg"))
            guided = next(a for a in rows if a["name"].endswith("-macOS-x86_64-Setup.pkg"))
            flat["digest"], guided["digest"] = guided["digest"], flat["digest"]
        elif label == "setup-omitted-from-sums":
            data = b"".join(row for row in contents.splitlines(keepends=True) if not row.endswith(b"-Setup.pkg\n"))
        try:
            verify_release(bad, data, version)
        except ValueError:
            continue
        raise AssertionError(label)
print(f"Release inventory checked with {len(assets)} files and {len(cases)} rejection cases")
