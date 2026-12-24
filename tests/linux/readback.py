"""Synthetic Linux receipt regressions for the isolated hosted reader."""
from copy import deepcopy
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('audit', Path(__file__).resolve().parents[2]/'packaging/linux/readback.py')
a = importlib.util.module_from_spec(spec)
spec.loader.exec_module(a)
src = a.c.Source(a.SOURCE, a.TREE, a.VERSION, b'readme')
expected = {name: [i, 'sha256:' + str(i)*64]
            for i, name in enumerate([src.deb(arch) for arch in a.c.ARCHES] + [a.c.README, a.c.SUMS], 1)}
release = dict(id=33, tag_name=a.c.TAG, target_commitish=a.SOURCE, prerelease=True, draft=False,
               name='Linux test', body='\n'.join(src.lines(a.BUILD)),
               assets=[dict(id=i, name=n, size=i, digest=d, state='uploaded') for n, (i, d) in expected.items()])


class Receipt(unittest.TestCase):
    def test_frozen(self):
        public = a.record(release)
        receipt = a.verify(src, public, expected, False)
        self.assertEqual(receipt, a.verify(src, {**public, 'draft': True, 'updated_at': 'earlier'}, expected, True))
        for field, other in [('id', 34), ('body', 'changed\n' + release['body']), ('name', 'changed')]:
            with self.subTest(field=field):
                self.assertNotEqual(receipt, a.verify(src, a.record({**release, field: other}), expected, False))
        replacement = deepcopy(release)
        replacement['assets'][2]['id'] = 99
        self.assertNotEqual(receipt, a.verify(src, a.record(replacement), expected, False))

    def test_wrong_channel(self):
        public = a.record(release)
        for field, value in [('prerelease', False), ('draft', True), ('tag_name', a.c.STABLE),
                             ('target_commitish', a.c.STABLE_COMMIT), ('binding', 'f'*64),
                             ('assets', public['assets'][:3])]:
            with self.subTest(field=field), self.assertRaises(ValueError):
                a.verify(src, {**public, field: value}, expected, False)
        for body in [release['body']+'\n'+src.lines(a.BUILD)[0], release['body'].replace(a.BUILD, '99/1'),
                     release['body'].replace(a.TREE, '1'*40), 'missing']:
            with self.assertRaises(ValueError):
                a.record({**release, 'body': body})

    def test_wrong_file(self):
        for field, value in [('size', 6), ('digest', 'sha256:' + 'a'*64), ('id', 2), ('state', 'new'),
                             ('id', False), ('name', '../other'), ('name', release['assets'][2]['name'])]:
            public = a.record(release)
            public['assets'][0][field] = value
            with self.subTest(field=field), self.assertRaises(ValueError):
                a.verify(src, public, expected, False)


if __name__ == '__main__':
    unittest.main()
