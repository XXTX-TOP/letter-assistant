"""Offline metadata regression for --verify. No native tools, installation or signing."""
import contextlib
import importlib.util
import io
from pathlib import Path
import plistlib
import struct
import sys
import tempfile
import unittest
from unittest.mock import patch

PATH = Path(__file__).resolve().parents[1] / "packaging/mac-installer.py"
spec = importlib.util.spec_from_file_location("installer", PATH)
installer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)


class InstallerBoundary(unittest.TestCase):
    def verify_pair(self, version, cpu, *, pkg_version=None, ref_version=None, hosts=None, minimum="26.0",
                    setup_only=False, defect=None):
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            component = root / f"LetterAssistant-{version}-macOS-{cpu}.pkg"
            setup = component.with_name(component.stem + "-Setup.pkg")
            welcome = root / "installer-welcome.html"
            for item in (component, setup, welcome):
                item.write_bytes(b"synthetic")
            ident = installer.IDENTIFIER
            title = installer.TITLE

            def expand_core(path):
                path.mkdir()
                (path / "PackageInfo").write_text(
                    f'<pkg-info identifier="{ident}" version="{pkg_version or version}" '
                    'install-location="/Applications"/>', encoding="utf-8")
                for name in ("Payload", "Bom"):
                    (path / name).write_bytes(b"synthetic")

            def expand_payload(payload):
                contents = payload / (title + ".app") / "Contents"
                binaries = contents / "MacOS"
                binaries.mkdir(parents=True)
                (contents / "Info.plist").write_bytes(plistlib.dumps(dict(
                    LSMinimumSystemVersion="26.0", CFBundleIdentifier=ident,
                    CFBundleShortVersionString=version, CFBundleSupportedPlatforms=["MacOSX"],
                    CFBundleExecutable="LetterAssistant")))
                # Only the 64-bit header and a synthetic command. Never run these files.
                header = struct.pack("<8I", 0xfeedfacf, 0x0100000c, 0, 2, 1, 8, 0, 0)
                main, peer = binaries / "LetterAssistant", binaries / "LetterPeer"
                for path in (main, peer):
                    path.write_bytes(header + bytes(8))
                    path.chmod(0o755)
                if defect == "extra":
                    (payload / "other.app").mkdir()
                elif defect == "link":
                    peer.unlink()
                    peer.symlink_to(main.name)
                elif defect == "directory-link":
                    binaries.rename(contents / "Elsewhere")
                    binaries.symlink_to("Elsewhere", target_is_directory=True)
                elif defect == "peer-owner-only":
                    peer.chmod(0o700)
                elif defect == "mode":
                    main.chmod(0o644)
                elif defect == "plist-link":
                    plist = contents / "Info.plist"
                    plist.rename(contents / "Elsewhere.plist")
                    plist.symlink_to("Elsewhere.plist")
                elif defect == "object":
                    peer.write_bytes(header[:12] + struct.pack("<I", 1) + header[16:] + bytes(8))
                elif defect == "truncated":
                    peer.write_bytes(header)

            def system(tool, *args):
                if tool == "/usr/sbin/pkgutil" and args[0] == "--expand":
                    _, pkg, dest = args
                    if pkg == component:
                        expand_core(dest)
                    else:
                        self.assertEqual(pkg, setup)
                        (dest / "Resources").mkdir(parents=True)
                        (dest / "Resources" / welcome.name).write_bytes(welcome.read_bytes())
                        expand_core(dest / component.name)
                        (dest / "Distribution").write_text(
                            f'<installer-gui-script><title>{title}</title><welcome file="{welcome.name}"/>'
                            f'<options hostArchitectures="{hosts or cpu}"/>'
                            f'<volume-check><allowed-os-versions><os-version min="{minimum}"/>'
                            '</allowed-os-versions></volume-check>'
                            f'<pkg-ref id="{ident}" version="{ref_version or version}">#{component.name}'
                            '</pkg-ref></installer-gui-script>', encoding="utf-8")
                    return b""
                if tool == "/usr/sbin/pkgutil" and args[0] == "--expand-full":
                    self.assertEqual(version, "1.6.19")  # Never expand historical executables.
                    _, pkg, dest = args
                    self.assertIn(pkg, (component, setup))
                    expand_payload((dest / component.name if pkg == setup else dest) / "Payload")
                    return b""
                if tool == "/usr/bin/lipo":
                    if defect == "intel" and args[-1].name == "LetterPeer":
                        return b"x86_64"
                    return b"arm64"
                if tool == "/usr/bin/xcrun":
                    if args[-1].name == "LetterPeer":
                        samples = {
                            "peer-too-new": b"platform MACOS\nminos 27.0\n",
                            "peer-minor": b"platform MACOS\nminos 26.0.1\n",
                            "peer-older": b"platform MACOS\nminos 12.0\n",
                            "peer-platform": b"platform IOS\nminos 18.0\n",
                            "peer-empty": b"platform MACOS\n",
                            "peer-duplicate": b"platform MACOS\nminos 26.0\nminos 27.0\n",
                        }
                        if defect in samples:
                            return samples[defect]
                    return b"platform MACOS\nminos 26.0\n"
                if tool == "/usr/sbin/installer" and args == ("-pkg", setup, "-pkginfo", "-plist"):
                    return plistlib.dumps([{"Package": title}])
                raise AssertionError(f"unexpected native call {tool}")

            args = [str(component), "--verify"]
            if setup_only:
                component.unlink()
                args = [str(setup), "--verify-setup"]
            with patch.object(installer, "WELCOME", welcome), patch.object(installer, "run", system), \
                    patch.object(sys, "argv", ["mac-installer.py", *args]), \
                    patch.object(installer.subprocess, "run", side_effect=AssertionError("no host commands")), \
                    contextlib.redirect_stdout(io.StringIO()):
                installer.main()

    def test_payload_before_install(self):
        for setup_only in (False, True):
            self.verify_pair("1.6.19", "arm64", setup_only=setup_only)
            for defect in ("extra", "link", "directory-link", "mode", "object", "truncated",
                           "plist-link", "intel"):
                with self.subTest(setup_only=setup_only, defect=defect), self.assertRaises(ValueError):
                    self.verify_pair("1.6.19", "arm64", setup_only=setup_only, defect=defect)

    def test_peer_usable_on_minimum_system(self):
        self.verify_pair("1.6.19", "arm64", setup_only=True, defect="peer-older")
        for defect in ("peer-owner-only", "peer-too-new", "peer-minor", "peer-platform", "peer-empty", "peer-duplicate"):
            with self.subTest(defect=defect), self.assertRaises(ValueError):
                self.verify_pair("1.6.19", "arm64", setup_only=True, defect=defect)

    def test_metadata_boundary(self):
        for cpu in ("x86_64", "arm64"):
            self.verify_pair("1.6.18", cpu, hosts="x86_64,arm64")
        self.verify_pair("1.6.19", "arm64")
        for version, cpu, change in [
            ("1.6.18", "x86_64", dict(hosts="arm64")),
            ("1.6.19", "arm64", dict(pkg_version="1.6.18")),
            ("1.6.19", "arm64", dict(ref_version="1.6.18")),
            ("1.6.19", "arm64", dict(hosts="x86_64,arm64")),
            ("1.6.19", "arm64", dict(minimum="25.0")),
            ("1.6.19", "arm64", dict(minimum="26.1")),
            ("1.6.19", "arm64", dict(minimum="26.0" + '" max="26.0')),
        ]:
            with self.subTest(version=version, cpu=cpu, change=change):
                with self.assertRaises(ValueError):
                    self.verify_pair(version, cpu, **change)


if __name__ == "__main__":
    unittest.main()
