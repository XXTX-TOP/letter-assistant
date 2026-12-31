"""Negative examples for the final .deb audit. Synthetic readelf output only."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]/"packaging/linux"))
from abi import check_providers, inspect, INTERPRETERS


class ELF(unittest.TestCase):
    def record(self, name="GLIBC_2.25", search="$ORIGIN", dep="libc.so.6", arch="amd64"):
        return f"""      [Requesting program interpreter: {INTERPRETERS[arch]}]
 0x0000000000000001 (NEEDED)             Shared library: [{dep}]
 0x000000000000001d (RUNPATH)            Library runpath: [{search}]
Version definition section '.gnu.version_d' contains 1 entry:
  0x0010:   Name: GLIBC_9.99  Flags: none  Version: 99
Version needs section '.gnu.version_r' contains 2 entries:
  0x0030:   Name: {name}  Flags: none  Version: 3
  0x0040:   Name: GLIBC_2.9  Flags: none  Version: 2
"""

    def test_numeric_and_exports(self):
        for arch in INTERPRETERS:
            got = inspect(self.record(arch=arch), arch, set())
            self.assertEqual(got["versions"], {"GLIBC": ["2.9", "2.25"]})
            self.assertEqual(got["needed"], ["libc.so.6"])
        self.assertEqual(inspect(self.record(dep="libfoo.so"), "amd64", {"libfoo.so"})["search"], ["$ORIGIN"])

    def test_loongarch_abis_are_not_interchangeable(self):
        for arch, wrong, floor, above in [('loongarch64','loong64','2.28','2.29'),
                                          ('loong64','loongarch64','2.38','2.39')]:
            with self.subTest(architecture=arch):
                meta = inspect(self.record('GLIBC_'+floor, arch=arch), arch, set())
                self.assertEqual(meta['interpreter'], [INTERPRETERS[arch]])
                with self.assertRaises(ValueError):
                    inspect(self.record('GLIBC_'+floor, arch=wrong), arch, set())
                with self.assertRaises(ValueError):
                    inspect(self.record('GLIBC_'+above, arch=arch), arch, set())

    def test_old_world_pixbuf_provider(self):
        records = {"electron": inspect(self.record(dep="libgdk_pixbuf-2.0.so.0", arch="loongarch64"),
                                       "loongarch64", set())}
        with self.assertRaises(ValueError):
            check_providers(records, "libgtk-3-0")
        self.assertEqual(check_providers(records, "libgtk-3-0, libgdk-pixbuf2.0-0"), ["libgdk-pixbuf2.0-0"])

    def test_direct_provider_required(self):
        records = {"electron": inspect(self.record(dep="libudev.so.1"), "amd64", set())}
        for depends in ["libgtk-3-0", "libudev11", "libudev1 | unknown"]:
            with self.subTest(depends=depends), self.assertRaises(ValueError):
                check_providers(records, depends)
        self.assertEqual(check_providers(records, "libc6 (>= 2.25), libudev1"), ["libudev1"])

    def test_libgcc_for_both_generations(self):
        records = {"electron": inspect(self.record(dep="libgcc_s.so.1"), "amd64", set())}
        for depends in ["libgcc-s1 | unexpected", "libgcc-s1", "libgcc1"]:
            with self.subTest(depends=depends), self.assertRaises(ValueError):
                check_providers(records, depends)
        self.assertEqual(check_providers(records, "libgcc-s1 | libgcc1"), ["libgcc-s1 | libgcc1"])

    def test_raise_floor(self):
        for version in ["GLIBC_2.26", "GLIBC_2.34", "GLIBC_PRIVATE", "GLIBC_ABI_DT_RELR",
                        "GLIBCXX_3.4.30", "CXXABI_1.3.13", "CXXABI_1.3", "GLIBCXX_3.4"]:
            with self.subTest(version=version), self.assertRaises(ValueError):
                inspect(self.record(version), "amd64", set())

    def test_unsafe_path(self):
        for d in ["/opt/build", "/usr/local/lib", "", "lib", "$ORIGIN/../", "$ORIGIN:", "$ORIGIN:/home/build", "."]:
            with self.subTest(d=d), self.assertRaises(ValueError):
                inspect(self.record(search=d), "amd64", set())
        with self.assertRaises(ValueError):
            inspect(self.record().replace("RUNPATH", "RPATH").replace("$ORIGIN", "/tmp/other"), "amd64", set())

    def test_foreign_or_unreviewed(self):
        for dep in ["libssl.so.3", "libicuuc.so.74", "/build/libc.so.6", "libstdc++.so.6", "libunknown.so"]:
            with self.subTest(dep=dep), self.assertRaises(ValueError):
                inspect(self.record(dep=dep), "amd64", set())
        with self.assertRaises(ValueError):
            inspect(self.record(arch="amd64"), "arm64", set())


if __name__ == "__main__":
    unittest.main()
