"""Synthetic identity checks. No package installation, network or native binaries."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
from preview_artifact import channel, check, digest


class PreviewUpload(unittest.TestCase):
    def fixture(self, arch):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        output = root / 'debs'
        output.mkdir()
        sha = 'a' * 40
        src = channel.Source(sha, 'b' * 40, channel.STABLE[1:] + '+preview.42.' + sha[:9],
                             ('Preview | ' + channel.TAG + '\n').encode())
        env = dict(GITHUB_SHA=sha, GITHUB_RUN_ID='123', GITHUB_RUN_ATTEMPT='1', GITHUB_RUN_NUMBER='42')
        deb = output / src.deb(arch)
        deb.write_bytes(b'synthetic')
        control = dict(Package=channel.PACKAGE, Architecture=arch, Version=src.version)
        reader = patch('preview_artifact.subprocess.check_output',
                       side_effect=lambda cmd, **kw: control[cmd[-1]] + '\n')
        reader.start()
        self.addCleanup(reader.stop)
        checksum = digest(deb)
        (output / 'SHA256SUMS').write_text(f'{checksum}  {deb.name}\n')
        abi = dict(arch=arch, commit=sha, sha256=checksum)
        evidence = root if arch in channel.LOONG else root / 'linux-evidence'
        evidence.mkdir(exist_ok=True)
        (evidence / 'abi.json').write_text(json.dumps(abi))
        if arch in channel.LOONG:
            (output / 'loong.json').write_text(json.dumps(dict(abi, version=src.version)))
        else:
            app = dict(name=channel.PACKAGE, version=src.version, properties=[
                dict(name='letter:arch', value=arch), dict(name='letter:commit', value=sha)])
            (evidence / 'sbom.json').write_text(json.dumps(dict(metadata=dict(component=app))))
            (evidence / 'preflight.txt').write_text(f'arch={arch}\npackage_version={src.version}\n')
        check(root, arch, src, env, 'bind')
        return root, src, env, control

    def test_preview_identity(self):
        for arch in channel.ARCHES:
            with self.subTest(arch=arch):
                root, src, env, control = self.fixture(arch)

                def verify(context=env):
                    return check(root, arch, src, context, 'verify')

                self.assertEqual(verify()['version'], src.version)
                for k in env:
                    with self.assertRaises(ValueError):
                        verify({**env, k: '99' if k != 'GITHUB_SHA' else 'c' * 40})
                for k in control:
                    with patch.dict(control, {k: control[k] + '.old'}), self.assertRaises(ValueError):
                        verify()
                with self.assertRaisesRegex(ValueError, 'instructions'):
                    check(root, arch, src._replace(readme=b'Preview | stale'), env, 'verify')
                with self.assertRaisesRegex(ValueError, 'build or attempt'):
                    check(root, arch, src._replace(version=src.version+'.old'), env, 'verify')
                extra = root / 'debs' / 'old.deb'
                extra.write_bytes(b'synthetic')
                with self.assertRaisesRegex(ValueError, 'upload contents'):
                    verify()
                extra.unlink()
                deb = root / 'debs' / src.deb(arch)
                sums = root / 'debs/SHA256SUMS'
                original = sums.read_bytes()
                deb.write_bytes(b'replaced')
                with self.assertRaisesRegex(ValueError, 'checksum'):
                    verify()
                sums.write_text(f'{digest(deb)}  {deb.name}\n')
                with self.assertRaisesRegex(ValueError, 'audited binary'):
                    verify()
                deb.write_bytes(b'synthetic')
                sums.write_bytes(original)
                installed = (root / 'debs/loong.json' if arch in channel.LOONG
                             else root / 'linux-evidence/sbom.json')
                installed.write_text(installed.read_text().replace(src.version, src.version + '.old'))
                with self.assertRaisesRegex(ValueError, 'VM build|installed build'):
                    verify()


if __name__ == '__main__':
    unittest.main()
