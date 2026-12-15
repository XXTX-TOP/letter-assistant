"""Verify a signed desktop update receipt offline using only the public key.

Supply a saved release metadata file (tagName and assets), its downloaded
update JSON and optional downloaded component packages. This does not create
signatures or verify platform code signing, a channel or a complete release.
"""
import argparse
from base64 import b64decode
import json
from pathlib import Path
import re
import sys

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

from artwork import ROOT, digest, read_file
from package_review import require, sha

ARCHES = ("arm64", "x86_64")
UPDATES = "LetterAssistant-Updates.json"


def unique(items):
    result = {}
    for key, value in items:
        require(key not in result, "Duplicate JSON field")
        result[key] = value
    return result


def unpack(data):
    envelope = json.loads(data, object_pairs_hook=unique)
    require(isinstance(envelope, dict) and set(envelope) == {"payload", "signature"},
            "Unexpected envelope")
    signature = b64decode(envelope["signature"], validate=True)
    payload = b64decode(envelope["payload"], validate=True)
    key = read_file(ROOT / "packaging/update-ed25519.pub").strip()
    Ed25519PublicKey.from_public_bytes(b64decode(key, validate=True)).verify(signature, payload)
    return json.loads(payload, object_pairs_hook=unique)


def compare(metadata, manifest, signed, directory=None):
    """Correlate signed bytes with metadata. No guessed URLs or inferred downloads."""
    assets = unique((asset["name"], asset) for asset in metadata["assets"])
    entry = assets[UPDATES]
    require(entry["size"] == len(manifest) and entry["digest"] == "sha256:" + digest(manifest),
            "Manifest and recorded release disagree")
    version = signed["version"]
    require(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version)
            and metadata["tagName"] == "v" + version, "Tag mismatch")
    require(signed["app"] == "com.xxtx.letter-assistant" and type(signed["schema"]) is int
            and signed["schema"] == 1 and set(signed["files"]) == set(ARCHES),
            "Wrong application, schema or platforms")
    if directory is not None:
        require(not directory.is_symlink() and directory.is_dir(), "Expected component directory")
    for arch in ARCHES:
        name = f"LetterAssistant-{version}-macOS-{arch}.pkg"
        receipt = signed["files"][arch]
        record = assets[name]
        require(type(receipt["bytes"]) is int and 1000000 <= receipt["bytes"] <= 100000000
                and re.fullmatch("[a-f0-9]{64}", receipt["sha256"])
                and record["size"] == receipt["bytes"]
                and record["digest"] == "sha256:" + receipt["sha256"], "Component metadata mismatch")
        if directory is not None:
            path = directory / name
            require(sha(path) == receipt["sha256"] and path.stat().st_size == receipt["bytes"],
                    "Downloaded component mismatch")
    return {"tag": metadata["tagName"], "manifest_sha256": digest(manifest),
            "matched_records": list(ARCHES), "component_bytes_checked": directory is not None,
            "platform_signature_checked": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--release", type=Path, required=True, help="saved tagName/assets JSON")
    parser.add_argument("--updates", type=Path, required=True, help="signed update envelope")
    parser.add_argument("--components", type=Path, help="directory containing both flat Mac packages")
    args = parser.parse_args()
    try:
        metadata = json.loads(read_file(args.release), object_pairs_hook=unique)
        manifest = read_file(args.updates)
        result = compare(metadata, manifest, unpack(manifest), args.components)
    except (InvalidSignature, ValueError, TypeError, KeyError, OSError) as exc:
        print(json.dumps({"status": "hold", "reason": type(exc).__name__}))
        return 2
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
