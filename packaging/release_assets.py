"""Create or check the fixed public release inventory. Never glob a developer's dist/."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
SUMS = "SHA256SUMS.txt"
LAST_LEGACY_WINDOWS = (1, 6, 11)
FIRST_ARM_ONLY_MAC = (1, 6, 19)
LEGACY_MANIFEST = "LetterAssistant-Updates.json"
LEGACY_SHA = "8eee77ba3808c6a4eb8f2f49ba9c26a52be153e5b9b4d75d924744171e247a21"
MAC26_MANIFEST = "LetterAssistant-Mac26-Updates.json"


def update_name(version):
    return MAC26_MANIFEST if mac_arches(version) == ("arm64",) else LEGACY_MANIFEST


def mac_arches(version):
    if not isinstance(version, str) or not re.fullmatch(r"(?:0|[1-9][0-9]{0,5})(?:\.(?:0|[1-9][0-9]{0,5})){2}", version):
        raise ValueError("无效的正式版号")
    if tuple(map(int, version.split("."))) < FIRST_ARM_ONLY_MAC:
        return ("arm64", "x86_64")
    return ("arm64",)


def names(version):
    arches = mac_arches(version)
    parts = tuple(map(int, version.split(".")))
    # Never expose a flat component to Finder: it has no Distribution
    # volume check. The verified component remains inside Setup.pkg.
    modern = parts >= FIRST_ARM_ONLY_MAC
    packages = [] if modern else [f"macOS-{arch}.pkg" for arch in arches]
    packages.extend(["Win10-11-ARM64.msi", "Win10-11-Setup.exe"])
    # Keep published checksum files byte-for-byte reproducible, including order.
    if parts <= LAST_LEGACY_WINDOWS:
        packages.append("Win7-8-Setup.exe")
    packages.extend([
        "Daily.html", "Offline.html", "Dot.zip", "Native-Windows-x86-Setup.exe",
        "Native-Windows-x64-Setup.exe", "Native-Windows-arm64-Setup.exe", "Assessment.html",
    ])
    if parts >= (1, 6, 10):
        # Pre-26 clients consumed the flat package. New clients verify Setup itself.
        packages.append("LayoutLab.zip")
        packages.extend(f"macOS-{arch}-Setup.pkg" for arch in arches)
    updates = [LEGACY_MANIFEST, MAC26_MANIFEST] if modern else [LEGACY_MANIFEST]
    return [f"LetterAssistant-{version}-{s}" for s in packages] + updates + ["LICENSE.txt"]


def sha(path):
    if path.is_symlink() or not path.is_file() or not path.stat().st_size:
        raise ValueError(f"缺少有效文件 {path.name}")
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def checksums(folder, version):
    if update_name(version) == MAC26_MANIFEST and sha(folder / LEGACY_MANIFEST) != LEGACY_SHA:
        raise ValueError("旧版更新入口必须保持 1.6.18 原始签名清单")
    return "".join(f"{sha(folder / name)}  {name}\n" for name in names(version)).encode("ascii")


def verify_release(release, manifest, version):
    """Compare with gh release view --json tagName,assets even on a download-only machine."""
    if release["tagName"] != "v" + version:
        raise ValueError("GitHub 标签与版本不符")
    expected = {}
    allowed = set(names(version))
    for line in manifest.decode("ascii").splitlines():
        digest, sep, name = line.partition("  ")
        if not sep or name not in allowed or name in expected or not re.fullmatch("[0-9a-f]{64}", digest):
            raise ValueError("校验表包含未知文件、重复项或无效摘要")
        if name == LEGACY_MANIFEST and MAC26_MANIFEST in allowed and digest != LEGACY_SHA:
            raise ValueError("旧版更新清单与 1.6.18 签名原件不符")
        expected[name] = digest
    if expected.keys() != allowed:
        raise ValueError("校验表缺少正式文件")
    expected[SUMS] = hashlib.sha256(manifest).hexdigest()
    for item in release["assets"]:
        name = item["name"]
        digest = expected.pop(name, None)
        if not digest or item["state"].lower() != "uploaded" or item["size"] <= 0 or item.get("digest") != "sha256:" + digest:
            raise ValueError(f"发布附件重复、未完成、未列入清单或校验不符 {name}")
    if expected:
        raise ValueError("缺少附件 " + ", ".join(sorted(expected)))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dir", type=Path, default=ROOT / "dist")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--write", action="store_true", help="核对正式文件后生成新的校验表，不覆盖已有清单")
    modes.add_argument("--remote", action="store_true", help="从标准输入核对 GitHub 附件及本地校验表")
    parser.add_argument("--version", help="仅核验历史清单时指定三段正式版号")
    options = parser.parse_args()
    if options.version is not None and options.write:
        parser.error("生成清单时必须使用当前项目版本")
    version = json.loads((ROOT / ".codex-plugin/plugin.json").read_text(encoding="utf-8"))["version"]
    if options.version is not None:
        version = options.version
    path = options.dir / SUMS
    if options.remote:
        verify_release(json.load(sys.stdin), path.read_bytes(), version)
    else:
        content = checksums(options.dir, version)
        if options.write and not path.exists():
            with path.open("xb") as dest:
                dest.write(content)
        if path.is_symlink() or path.read_bytes() != content:
            raise ValueError("本机文件与原校验表不符，请检查版本和安装包")
    print("Verified", version, len(names(version)) + 1, "release files including", SUMS)


if __name__ == "__main__":
    main()
