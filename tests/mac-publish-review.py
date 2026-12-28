"""Offline inventory and public download checks. No signing, network or installation."""
import hashlib
import importlib.util
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("gate", ROOT / "script/stable_gate.py")
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)
OLD = "LetterAssistant-Updates.json"
NEW = "LetterAssistant-Mac26-Updates.json"
FROZEN = "8eee77ba3808c6a4eb8f2f49ba9c26a52be153e5b9b4d75d924744171e247a21"


def digest(data):
    return hashlib.sha256(data).hexdigest()


class MacPublishReview(unittest.TestCase):
    def test_sources_cover_each_unsigned_file_once(self):
        for version, count, signed in (("1.6.18", 17, OLD), ("1.6.19", 15, NEW)):
            with self.subTest(version=version):
                names = gate.ASSETS["names"](version)
                self.assertEqual(len(set(names) | {gate.SUMS}), count)
                self.assertEqual(gate.update_name(version), signed)
                sources = [f"LetterAssistant-{version}-{part}"
                           for bundles in gate.origin_bundles(version).values()
                           for parts in bundles.values() for part in parts]
                sources.extend(gate.portable_sources(version))
                sources.append("LICENSE.txt")
                if signed == NEW:
                    self.assertEqual([n for n in sources if n.endswith(".pkg")],
                                     ["LetterAssistant-1.6.19-macOS-arm64-Setup.pkg"])
                    sources.append(OLD)
                self.assertCountEqual(sources + [signed], names)

    def public_check(self, stale=None):
        # Model byte routing only. The separate signature verifier is stubbed.
        version = "1.6.19"
        names = gate.ASSETS["names"](version)
        data = {name: name.encode("ascii") for name in names}
        data[OLD] = (ROOT / "packaging/legacy-updates-1.6.18.json").read_bytes()
        self.assertEqual(digest(data[OLD]), FROZEN)
        data[gate.SUMS] = "".join(f"{digest(data[n])}  {n}\n" for n in names).encode("ascii")
        assets = [dict(id=i, name=n, state="uploaded", size=len(b), digest="sha256:" + digest(b))
                  for i, (n, b) in enumerate(data.items(), 1)]
        originals = {n: dict(size=len(b), sha256=digest(b)) for n, b in data.items()
                     if n not in (NEW, gate.SUMS)}
        gate.validate_files(originals, version)
        sha, parent = "a" * 40, "b" * 40
        current = dict(id=2, tag_name="v" + version, assets=assets)
        previous = dict(id=1, tag_name="v1.6.18", target_commitish=parent, assets=[],
                        draft=False, prerelease=False, name="old", body="")
        site = dict(head="c" * 40, external={})
        base = dict(tag=previous["tag_name"], sha=parent, snapshot=gate.snapshot(previous),
                    linux={}, site=site)
        plan = dict(id=2, version=version, base=base, seal=digest(data[gate.SUMS]),
                    inventory=dict(artifacts=originals, sha=sha))
        root = "https://github.com/XXTX-TOP/letter-assistant/releases/"
        latest = root + "latest/download/"
        responses = {root + "download/v1.6.19/" + n: b for n, b in data.items()}
        responses[gate.SITE + "word/version.json?release=" + site["head"]] = b'{"version":"1.6.19"}'
        for feed in (OLD, NEW):
            responses[latest + feed] = b"stale" if stale == feed else data[feed]
        github = {"releases/latest": current, "releases/tags/v1.6.18": previous}
        refs = {"heads/main": sha, "tags/v1.6.18": parent, "tags/v1.6.19": sha}
        with patch.object(gate, "api", github.__getitem__), patch.object(gate, "ref", refs.__getitem__), \
                patch.object(gate, "public", responses.__getitem__), patch.object(gate, "summary"), \
                patch.object(gate, "site_state", return_value=site), patch.object(gate, "subprocess"):
            gate.verify_files(plan, current, True, {})
            gate.channels(plan, True)

    def test_consistent_public_routes(self):
        self.public_check()

    def test_stale_latest_rejected_even_when_tag_and_id_match(self):
        for feed in (OLD, NEW):
            with self.subTest(feed=feed), self.assertRaises(ValueError):
                self.public_check(stale=feed)


if __name__ == "__main__":
    unittest.main(verbosity=2)
