"""Generate and apply future companion patches only to an empty temporary fixture."""
import subprocess
import sys
from pathlib import Path
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'script'))
import linux_pair as pair


class Pair(unittest.TestCase):
    def setUp(self):
        self.source = pair.files()
        self.version, self.sha, self.tag = pair.pins(self.source)
        major, minor, patch = self.version.split('.')
        self.bump = f'{major}.{minor}.{int(patch) + 1}'
        self.fake = 'd' * 40 if self.sha != 'd' * 40 else 'e' * 40

    def test_release_and_patch(self):
        for version, sha, serial in [(self.version, self.sha, int(self.tag.split('.')[-1]) + 1),
                                     (self.bump, self.fake, 1)]:
            with self.subTest(version=version), tempfile.TemporaryDirectory() as scratch:
                path = Path(scratch)
                patch = pair.generate(self.source, version, sha, '合成变更说明')
                for name, original in self.source.items():
                    dest = path / name
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_text(original, encoding='utf-8')
                subprocess.run(['git', 'apply', '--whitespace=error', '-'], cwd=scratch, input=patch,
                               text=True, check=True)
                result = {name: (path / name).read_text(encoding='utf-8') for name in self.source}
                expected = f'v{version}-linux.{serial}'
                self.assertEqual(pair.pins(result), (version, sha, expected))
                self.assertEqual({k for k in result if k in pair.COUNTS and result[k].count(expected)
                                  == pair.COUNTS[k]}, set(pair.COUNTS))
                for name, text in result.items():
                    self.assertNotIn(self.tag + "'", text)
                    if name.endswith('.py'):
                        compile(text, name, 'exec')
                self.assertIn(version + ' 合成变更说明', result[pair.GUIDE])
                self.assertNotIn('git push', patch)
                self.assertEqual(pair.files(), self.source)

    def test_reject_prefix_match(self):
        for name in pair.COUNTS:
            if name == pair.CHANNEL:
                continue
            for suffix in ('0', '-rc', '.extra'):
                changed = dict(self.source)
                changed[name] = changed[name].replace(self.tag, self.tag + suffix, 1)
                with self.subTest(name=name, suffix=suffix), self.assertRaises(ValueError):
                    pair.generate(changed, self.bump, self.fake, '拒绝错误标签')

    def test_refuse_drift(self):
        for version, sha, note in [(self.version, self.fake, '同版本换源'), ('0.0.0', self.fake, '倒退'),
                                   (self.bump, self.sha, '沿用旧源'), (self.bump, 'main', '分支冒充源码'),
                                   (self.bump, self.fake, '含\n换行'), (self.bump, self.fake, '')]:
            with self.subTest(version=version, note=note), self.assertRaises(ValueError):
                pair.generate(self.source, version, sha, note)
        for file in pair.COUNTS:
            modified = dict(self.source)
            modified[file] = modified[file].replace(self.tag, 'other-tag', 1)
            with self.subTest(file=file), self.assertRaises(ValueError):
                pair.generate(modified, self.bump, self.fake, '漏改一项')


if __name__ == '__main__':
    unittest.main()
