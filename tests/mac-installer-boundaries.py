"""Offline metadata regression for --verify. No native tools, installation or signing."""
import contextlib
import importlib.util
import io
from pathlib import Path
import plistlib
import sys
import tempfile
import unittest
from unittest.mock import patch

PATH = Path(__file__).resolve().parents[1] / "packaging/mac-installer.py"
spec = importlib.util.spec_from_file_location("installer", PATH)
installer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)


class InstallerBoundary(unittest.TestCase):
    def verify_pair(self, version, cpu, *, pkg_version=None, ref_version=None, hosts=None, minimum="26.0"):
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
                if tool == "/usr/sbin/installer" and args == ("-pkg", setup, "-pkginfo", "-plist"):
                    return plistlib.dumps([{"Package": title}])
                raise AssertionError(f"unexpected native call {tool}")

            with patch.object(installer, "WELCOME", welcome), patch.object(installer, "run", system), \
                    patch.object(sys, "argv", ["mac-installer.py", str(component), "--verify"]), \
                    patch.object(installer.subprocess, "run", side_effect=AssertionError("no host commands")), \
                    contextlib.redirect_stdout(io.StringIO()):
                installer.main()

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
