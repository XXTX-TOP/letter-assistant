"""Single synthetic installer extraction. Nothing here invokes an installer or helper."""
import argparse
import base64
import plistlib
import struct
import zlib
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from artwork import ROOT, digest
from package_review import (VENDORS, check_resources, compressed_font, embedded_objects, font_name,
                            missing_texts, regular_tree, review)


class PackageTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.workspace = Path(folder.name)
        self.root = self.workspace / "extraction"
        self.root.mkdir()
        self.package = self.workspace / "sample.msi"
        self.package.write_bytes(b"synthetic envelope for inspection only")
        self.editor = self.root / "LetterAssistant.html"
        self.editor.write_bytes(b"<p>Example</p>")
        (self.root / "LetterAssistant.exe").write_bytes(b"synthetic stub")
        self.notice = self.root / "Licenses.txt"
        self.requirements = [ROOT / "LICENSE"] + [
            ROOT / "src/vendor" / (vendor + "-LICENSE.txt") for vendor in VENDORS
        ]
        self.notice.write_bytes(b"\r\n".join(f.read_bytes() for f in self.requirements))
        self.args = argparse.Namespace(kind="windows-web", package=self.package, tree=self.root,
                                       reference=ROOT, terms=None, allow_ofl=False,
                                       expected=digest(self.package.read_bytes()),
                                       editor_sha256=digest(self.editor.read_bytes()))

    def test_disclosures_and_old_binding(self):
        self.assertEqual(review(self.args)["status"], "manual-review")
        self.notice.write_bytes(self.notice.read_bytes() + b"\nOffline HTML SHA-256  " + b"0" * 64)
        self.assertEqual(review(self.args)["status"], "hold")
        self.notice.write_bytes(self.requirements[0].read_bytes())
        self.assertEqual(review(self.args)["missing_texts"], sorted(VENDORS))
        self.assertEqual(missing_texts(["short"], {"project": ROOT / "LICENSE"}), ["project"])

    def test_wrong_envelope_or_editor(self):
        self.args.expected = "0" * 64
        with self.assertRaisesRegex(ValueError, "package digest"):
            review(self.args)
        self.args.expected = digest(self.package.read_bytes())
        self.editor.write_bytes(b"changed")
        with self.assertRaisesRegex(ValueError, "editor digest"):
            review(self.args)

    def test_unexpected_material(self):
        (self.root / "extra.txt").write_bytes(base64.b64encode(b"arbitrary" * 46))
        result = review(self.args)
        self.assertEqual(result["status"], "hold")
        self.assertEqual(result["blocks"][0][0], "extra.txt")
        with self.assertRaisesRegex(ValueError, "no-font"):
            font_name(b"anything", False)
        with self.assertRaisesRegex(ValueError, "Unrecognized"):
            font_name(b"anything", True)
        data = b"content" * 50
        found = embedded_objects(base64.b64encode(data), {digest(data): "fixture"}, False)
        self.assertEqual(found[0]["kind"], "fixture")

    def test_resource_binding(self):
        for idx, data in ((100, b"script"), (113, b"help")):
            (self.root / f"resource{idx}.bin").write_bytes(data)
        with self.assertRaisesRegex(ValueError, "absent"):
            check_resources(self.root, b"only script", False)
        self.assertEqual(len(check_resources(self.root, b"script and help", False)), 2)
        with self.assertRaisesRegex(ValueError, "Missing resource"):
            check_resources(self.root, b"script and help", True)

    def test_macos_identity_and_go_notice(self):
        self.args.kind = "mac"
        self.args.version = "2.0.0"
        self.args.mac_preview = True
        self.args.package = self.package.with_suffix(".pkg")
        self.package.rename(self.args.package)
        contents = self.root / "Example.app/Contents"
        resources = contents / "Resources"
        book = resources / "Example.help/Contents"
        book.mkdir(parents=True)
        (book / "Info.plist").write_bytes(plistlib.dumps({"CFBundlePackageType": "BNDL"}))
        (contents / "MacOS").mkdir()
        (self.root / "LetterAssistant.exe").rename(contents / "MacOS/LetterPreview")
        self.editor.rename(resources / self.editor.name)
        self.notice.rename(resources / self.notice.name)
        (contents / "Info.plist").write_bytes(plistlib.dumps({
            "CFBundleExecutable": "LetterPreview", "CFBundleShortVersionString": "2.0.0",
            "CFBundleIdentifier": "com.xxtx.letter-assistant.preview", "CFBundlePackageType": "APPL",
            "CFBundleSupportedPlatforms": ["MacOSX"]}))
        (contents / "MacOS/LetterPeer").write_bytes(b"synthetic helper")
        (resources / "Letter.icns").write_bytes(b"synthetic icon")
        self.args.go_notice = self.workspace / "build-notice"
        self.args.go_notice.write_bytes(b"example toolchain notice " * 8)
        self.assertEqual(review(self.args)["missing_texts"], ["go"])
        (self.root / "Go-LICENSE.txt").write_bytes(self.args.go_notice.read_bytes())
        self.assertEqual(review(self.args)["missing_texts"], ["go"])
        (self.root / "Go-LICENSE.txt").rename(resources / "Go-LICENSE.txt")
        self.assertEqual(review(self.args)["status"], "manual-review")
        self.args.mac_preview = False
        with self.assertRaisesRegex(ValueError, "identity"):
            review(self.args)
        self.args.mac_preview = True
        (resources / "update-ed25519.pub").write_bytes(b"unexpected")
        with self.assertRaisesRegex(ValueError, "Stable update"):
            review(self.args)
        self.args.version = "1.0.0"
        with self.assertRaisesRegex(ValueError, "Bundle version"):
            review(self.args)

        self.args.version = "2.0.0"
        self.args.mac_preview = False
        (contents / "MacOS/LetterPreview").rename(contents / "MacOS/LetterAssistant")
        plist = contents / "Info.plist"
        info = plistlib.loads(plist.read_bytes())
        info.update(CFBundleExecutable="LetterAssistant", CFBundleIdentifier="com.xxtx.letter-assistant")
        plist.write_bytes(plistlib.dumps(info))
        with self.assertRaisesRegex(ValueError, "updater public reference"):
            review(self.args)
        (resources / "update-ed25519.pub").write_bytes((ROOT / "packaging/update-ed25519.pub").read_bytes())
        self.assertEqual(review(self.args)["status"], "manual-review")

        self.args.go_notice = resources / "Go-LICENSE.txt"
        with self.assertRaisesRegex(ValueError, "independent build source"):
            review(self.args)

    def test_internal_profile_separates_comments_from_installed_notices(self):
        self.args.kind = "mac"
        self.args.version = "2.0.0"
        self.args.mac_preview = False
        self.args.mac_rc2 = True
        self.args.package = self.package.with_suffix(".pkg")
        self.package.rename(self.args.package)
        contents = self.root / "Example.app/Contents"
        res = contents / "Resources"
        res.mkdir(parents=True)
        (contents / "MacOS").mkdir()
        (self.root / "LetterAssistant.exe").rename(contents / "MacOS/LetterAssistantRC2")
        (res / "Letter.icns").write_bytes(b"sample icon")
        meta = {"CFBundleExecutable": "LetterAssistantRC2",
                "CFBundleShortVersionString": self.args.version,
                "LetterCandidateVersion": self.args.version + "-rc.2",
                "CFBundleIdentifier": "com.xxtx.letter-assistant.rc2",
                "CFBundlePackageType": "APPL", "CFBundleSupportedPlatforms": ["MacOSX"]}
        (contents / "Info.plist").write_bytes(plistlib.dumps(meta))
        self.editor.write_bytes(b"<!--" + self.notice.read_bytes() + b"-->")
        self.args.editor_sha256 = digest(self.editor.read_bytes())
        self.editor.rename(res / self.editor.name)
        result = review(self.args)
        self.assertIn("project", result["in_editor_comments"])
        self.assertEqual(result["status"], "hold")
        self.notice.rename(res / self.notice.name)
        self.assertEqual(review(self.args)["status"], "manual-review")
        (contents / "MacOS/LetterPeer").write_bytes(b"unexpected helper")
        with self.assertRaisesRegex(ValueError, "Unexpected integration"):
            review(self.args)

    def test_packed_font_is_not_trusted_by_name(self):
        path = self.root / "resource101.bin"
        plain = b"fixture" * 10
        enc = zlib.compressobj(wbits=-15)
        body = enc.compress(plain) + enc.flush()
        path.write_bytes(struct.pack("<4sIII16s", b"FDF1", len(plain), zlib.crc32(plain),
                                     zlib.crc32(body), bytes(16)) + body)
        with self.assertRaisesRegex(ValueError, "no-font"):
            compressed_font(path, False)
        with self.assertRaisesRegex(ValueError, "font header"):
            compressed_font(path, True)

    def test_no_links(self):
        try:
            (self.root / "alias").symlink_to(self.package)
        except (NotImplementedError, OSError):
            self.skipTest("Symlink creation unavailable")
        with self.assertRaisesRegex(ValueError, "Linked"):
            regular_tree(self.root)


if __name__ == "__main__":
    unittest.main()
