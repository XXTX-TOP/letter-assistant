import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from prepare import JOB, HERE, batch, render
from runner_route import probe


class ControllerTest(unittest.TestCase):
    def setUp(self):
        self.files = {f: (HERE / f).read_bytes() for f in ('proof.py','lock.json')}
        self.lock = json.loads(self.files['lock.json'])
        self.check = dict(name='letter-mac-arm64', status='online', busy=True,
                          labels=['self-hosted','macOS','ARM64','letter-mac-pool-check'])

    def test_only_missing_pool_goes_hosted(self):
        plan = batch(['metadata','compile39'], self.lock, ([self.check], True))
        self.assertEqual(plan[0][2][-1], 'letter-mac-pool-check')
        self.assertEqual(plan[1][2], ['macos-26'])
        text = render(JOB.read_text(), '1'*40, plan, self.files)
        self.assertIn("labels: '[\"macos-26\"]'", text)
        self.assertIn("github.event.before == '" + '1'*40 + "'", text)
        self.assertIn('github-hosted:macos-26:', text)
        self.assertIn('self-hosted:letter-mac-pool-check:letter-mac-arm64', text)
        self.assertIn("permissions: {}", text)
        self.assertNotIn('actions/checkout', text)
        self.assertEqual(render(text, '1'*40, plan, self.files), text)

    def test_unknown_runner_state_blocks_all(self):
        with self.assertRaises(ValueError):
            batch(['metadata','compile39'], self.lock, ([],False))
        with self.assertRaises(ValueError):
            batch(['metadata'], self.lock, ([dict(self.check,labels=[None])],True))

    def test_reject_invalid_inputs(self):
        for items in ([], ['user-input'], ['metadata','metadata'], ['compile39\nextra']):
            with self.assertRaises(ValueError):
                batch(items,self.lock,([],True))
        for h in ('main', '1'*39, '2'*40+'\n'):
            with self.assertRaises(ValueError):
                render(JOB.read_text(), h, [], self.files)

    def test_reject_duplicate_jobs(self):
        self.lock['compile40'] = self.lock['compile39']
        with self.assertRaises(ValueError):
            batch(['compile40','compile39'],self.lock,([],True))

    def test_partial_or_moving_inventory_never_means_offline(self):
        page = {'total_count': 1, 'runners': [self.check]}
        for rows in ([dict(page,total_count=True)], [dict(page,total_count=2)],
                     [page, {'total_count':0, 'runners':[]}], []):
            with patch('runner_route.subprocess.run', return_value=SimpleNamespace(stdout=json.dumps(rows))):
                self.assertEqual(probe(), ([],False))

    def test_missing_guards(self):
        plan = batch(['metadata'], self.lock, ([], True))
        for token in ("github.ref ==", 'github.run_attempt', 'lock.json\n          PIN', '# reviewed matrix begins'):
            bad = JOB.read_text().replace(token,'')
            self.assertNotEqual(bad, JOB.read_text())
            with self.assertRaises(ValueError):
                render(bad, '1'*40, plan, self.files)
