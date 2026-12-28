"""Synthetic release contract, with no service calls or installed packages."""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "packaging"))
from release_assets import LEGACY_MANIFEST, MAC26_MANIFEST, SUMS, checksums, mac_arches, names, sha, verify_release
import sign_updates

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


# Fingerprints were recorded at 3b6aeb3 with each synthetic file containing
# just its own name. This also checks ordering and the exact historical bytes.
pinned = {
    "1.6.9": "16a9cacbbcf0c525f3da2b788f471c6756f261c79e8d47e7b7d93c4814e260a1",
    "1.6.10": "3bb5cc6c303fa6899afd51bd37b8c7aab1720624dc5d060a51760cebf068add9",
    "1.6.11": "1d570396ee72fea73eb4b0ec7119ac1c2b7d459d2ad7d86343bfce5028564bd1",
}

def reject(function, label):
    try:
        function()
    except ValueError:
        return
    raise AssertionError(label)


def mac_contract(version, arches):
    # Check signing inputs without invoking the signer, loading any key or using real packages.
    assert mac_arches(version) == sign_updates.mac_arches(version) == arches
    prefix = f"LetterAssistant-{version}-macOS-"
    modern = arches == ("arm64",)
    suffixes = ("-Setup.pkg",) if modern else (".pkg", "-Setup.pkg")
    packages = [prefix + arch + suffix for suffix in suffixes for arch in arches]
    assert (MAC26_MANIFEST in names(version)) == modern and LEGACY_MANIFEST in names(version)
    assert [name for name in names(version) if name.endswith(".pkg")] == packages
    with TemporaryDirectory() as tmp:
        folder = Path(tmp)
        files = {}
        for i, arch in enumerate(arches):
            data = bytes([42+i]) * (1_000_000+i)
            (folder/(prefix + arch + suffixes[0])).write_bytes(data)
            files[arch] = {"bytes":len(data), "sha256":hashlib.sha256(data).hexdigest()}
        info = {"app":"com.xxtx.letter-assistant", "schema":1, "version":version, "files":files}
        if modern:
            info.update(schema=2, minimumSystemVersion="26.0")
            (folder/(prefix + "arm64.pkg")).write_bytes(b"not the public package")
        expected = json.dumps(info, separators=(",", ":"), sort_keys=True).encode("ascii")
        assert sign_updates.payload(version, folder) == expected
        if "x86_64" not in arches:
            (folder/(prefix + "x86_64.pkg")).write_bytes(b"stale")
            assert sign_updates.payload(version, folder) == expected
        for arch in arches:
            component = folder/(prefix + arch + suffixes[0])
            data = component.read_bytes()
            component.unlink()
            reject(lambda: sign_updates.payload(version, folder), "missing component " + arch)
            component.write_bytes(data)


def windows_contract(version, legacy, count):
    prefix = "LetterAssistant-" + version + "-"
    old = prefix + "Win7-8-Setup.exe"
    normal = prefix + "Win10-11-Setup.exe"
    arm = prefix + "Win10-11-ARM64.msi"
    native = {prefix + "Native-Windows-" + a + "-Setup.exe" for a in ("x86", "x64", "arm64")}
    inventory = names(version)
    assert (old in inventory) == legacy, "Windows support boundary " + version
    assert {normal, arm, *native}.issubset(inventory)
    assert len(inventory) == len(set(inventory))
    assert len(inventory) + 1 == count
    with TemporaryDirectory() as tmp:
        folder = Path(tmp)
        for item in inventory:
            if item == LEGACY_MANIFEST and MAC26_MANIFEST in inventory:
                (folder/item).write_bytes(b"incorrect 1.6.18 feed")
            else:
                (folder/item).write_bytes(item.encode("ascii"))
        if MAC26_MANIFEST in inventory:
            reject(lambda: checksums(folder, version), "legacy update bytes must be pinned")
            (folder/LEGACY_MANIFEST).write_bytes((Path(__file__).resolve().parents[1]/
                                                 "packaging"/"legacy-updates-1.6.18.json").read_bytes())
        body = checksums(folder, version)
        if legacy:
            assert hashlib.sha256(body).hexdigest() == pinned[version]
        else:
            assert old.encode() not in body
            # Never pick up a retired package left in the staging directory.
            (folder/old).write_bytes(b"left by another build")
            assert checksums(folder, version) == body

        def asset(name, data):
            return {"name":name, "size":len(data), "state":"uploaded",
                    "digest":"sha256:" + hashlib.sha256(data).hexdigest()}

        def remote(extra, data):
            response = {"tagName":"v" + version, "assets":extra + [asset(SUMS, data)]}
            verify_release(response, data, version)

        good = [asset(n, (folder/n).read_bytes()) for n in inventory]
        remote(good, body)
        if MAC26_MANIFEST in inventory:
            bad = b"changed but rehashed old feed"
            altered = [asset(gate_name, bad) if (gate_name := x["name"]) == LEGACY_MANIFEST else x for x in good]
            new_body = body.replace(sha(folder/LEGACY_MANIFEST).encode(), hashlib.sha256(bad).hexdigest().encode())
            reject(lambda: remote(altered, new_body), "replaced legacy Mac manifest")
            raw = prefix + "macOS-arm64.pkg"
            reject(lambda: remote(good+[asset(raw,bad)], body+(hashlib.sha256(bad).hexdigest()+"  "+raw+"\n").encode()),
                   "flat component cannot be a public download")
        # Reject even coordinated changes to the Mac assets and the corresponding checksums.
        for suffix in (".pkg", "-Setup.pkg"):
            key = prefix + "macOS-x86_64" + suffix
            if key in inventory:
                rows = [a for a in good if a["name"] != key]
                changed = b"".join(line for line in body.splitlines(keepends=True)
                                   if not line.endswith(key.encode("ascii") + b"\n"))
            else:
                (folder/key).write_bytes(b"retired")
                assert checksums(folder, version) == body
                rows = good + [asset(key, b"retired")]
                changed = body + (sha(folder/key) + "  " + key + "\n").encode("ascii")
            reject(lambda: remote(rows, changed), "wrong Intel asset policy " + key)
        # Even a rehashed checksum file must not change which files belong to a version.
        old_line = (sha(folder/old) + "  " + old + "\n").encode("ascii")
        if legacy:
            rows = [a for a in good if a["name"] != old]
            changed = body.replace(old_line, b"")
        else:
            rows = good + [asset(old, (folder/old).read_bytes())]
            changed = body + old_line
        reject(lambda: remote(rows, body), "wrong old asset count")
        reject(lambda: remote(rows, changed), "wrong old asset with matching sums")
        reject(lambda: remote(good, changed), "wrong legacy check line")
        for key in (normal, arm, *sorted(native)):
            reject(lambda: remote([a for a in good if a["name"] != key], body), key)
        wrong = deepcopy(good)
        next(a for a in wrong if a["name"] == (old if legacy else normal))["digest"] = "sha256:" + "0"*64
        reject(lambda: remote(wrong, body), "wrong Windows package digest")
        (folder/(old if legacy else normal)).unlink()
        reject(lambda: checksums(folder, version), "missing required local package")
        print(version, len(good)+1, "files, 10 Windows rejections, legacy required:", legacy)


for previous in pinned:
    windows_contract(previous, True, 15 if previous == "1.6.9" else 18)
for previous in ("1.6.12", "1.6.18"):
    windows_contract(previous, False, 17)
    mac_contract(previous, ("arm64", "x86_64"))
for future in ("1.6.19", "1.6.100", "1.7.0", "2.0.0"):
    windows_contract(future, False, 15)
    mac_contract(future, ("arm64",))
for bad_version in ("1.6", "1.6.011", "v1.6.12", "1.6.11-rc1", "1.6.12/..", "1.6.019", "1000000.0.0"):
    reject(lambda: names(bad_version), "invalid " + bad_version)
    reject(lambda: sign_updates.mac_arches(bad_version), "invalid update " + bad_version)
