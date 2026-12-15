"""Offline cross-check of the desktop, Mac update and Word add-in release identities.

Run with Python and the signer's cryptography dependency. No real package,
private key, additional fonts, Office installation or network is used.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
import runpy
import sys
from tempfile import TemporaryDirectory
from urllib.parse import parse_qs, urlsplit
from xml.etree import ElementTree


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def check_word(root, version):
    sys.path.insert(0, str(root / "office"))
    try:
        word = runpy.run_path(str(root / "office/package.py"))
    finally:
        sys.path.pop(0)
    data = word["manifest"]("https://example.invalid/word")
    xml = ElementTree.fromstring(data)
    revision = xml.findtext("{*}Version", "")
    require(re.fullmatch(re.escape(version) + r"\.[0-9]+", revision),
            "Word manifest and desktop versions disagree")
    icons = xml.findall(".//{*}Image[@DefaultValue]")
    pane = xml.find(".//{*}Url[@id='Pane.Url']")
    require(icons and pane is not None, "Word ribbon URLs missing")
    for node, key in [(icon, "v") for icon in icons] + [(pane, "rev")]:
        url = urlsplit(node.attrib["DefaultValue"])
        require(url.netloc == "example.invalid" and url.path.startswith("/word/")
                and parse_qs(url.query).get(key) == [revision],
                "Stale Word resource " + node.get("id", ""))
    return revision


def check_mac(folder, version, assets, payload):
    # Keep both installers present. They must never satisfy a component update.
    expected = {}
    components = []
    for i, arch in enumerate(("arm64", "x86_64")):
        stem = f"LetterAssistant-{version}-macOS-{arch}"
        for suffix in (".pkg", "-Setup.pkg"):
            name = stem + suffix
            require(name in assets, f"Missing Mac asset {name}")
            content = name.encode("ascii").ljust(1_000_000 + i + len(suffix), b".")
            (folder / name).write_bytes(content)
            if suffix == ".pkg":
                components.append(folder / name)
                expected[arch] = {"bytes": len(content), "sha256": sha256(content).hexdigest()}
    index = json.loads(payload(version, folder))
    require(index == {"app": "com.xxtx.letter-assistant", "schema": 1,
                      "version": version, "files": expected},
            "Mac update metadata disagrees with the flat packages")
    components[0].unlink()
    try:
        payload(version, folder)
    except (FileNotFoundError, ValueError):
        return
    raise ValueError("An installer replaced a missing update component")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument("--expected-version", help="Require the intended GA version")
    args = parser.parse_args()
    root = args.source.resolve()
    version = json.loads((root / ".codex-plugin/plugin.json").read_text(encoding="utf-8"))["version"]
    require(re.fullmatch(r"(?:0|[1-9][0-9]{0,5})(?:\.(?:0|[1-9][0-9]{0,5})){2}", version),
            "Expected a canonical three-part GA version accepted by the Mac updater")
    if args.expected_version is not None:
        require(version == args.expected_version, "Unexpected source version " + version)
    inventory = runpy.run_path(str(root / "packaging/release_assets.py"))
    assets = inventory["names"](version)
    require(assets.count("LetterAssistant-Updates.json") == 1, "Update manifest missing or repeated")
    require(len(assets) == len(set(assets)), "Duplicate release asset")
    if tuple(map(int, version.split("."))) >= (1, 6, 12):
        require(not any("Win7-8" in name for name in assets), "Retired installer in GA inventory")
    sign = runpy.run_path(str(root / "packaging/sign_updates.py"))
    with TemporaryDirectory() as tmp:
        check_mac(Path(tmp), version, assets, sign["payload"])
    revision = check_word(root, version)
    print(f"OK desktop={version} assets={len(assets) + 1} mac=2 flat packages word={revision}")


if __name__ == "__main__":
    main()
