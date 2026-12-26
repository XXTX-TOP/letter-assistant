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

    def test_negative_paragraph_proofs_are_pinned_to_one_revision_and_check_pool(self):
        cases = ['timingreceipt', 'parityguard']
        lane = ([self.check], True)
        self.assertEqual([row[1] for row in batch(cases, self.lock, lane)],
                         ['letter-mac-pool-check'] * 2)
        path = 'tests/NativeParagraphReport.swift'
        self.assertEqual(self.lock[cases[0]][path], self.lock[cases[1]][path])
        for case in cases:
            self.lock[case][path][0] = '0' * 40
            with self.assertRaisesRegex(ValueError, 'mixed or missing'):
                batch([case], self.lock, lane)

    def test_mac_editor_proofs_pin_each_source_and_never_run_product_gui(self):
        cases = ['palette', 'policytextkit']
        lane = ([self.check], True)
        self.assertEqual([item[1] for item in batch(cases, self.lock, lane)],
                         ['letter-mac-pool-check'] * 2)
        self.assertIn('packaging/NativeBodyBridge.swift', self.lock['compiletextkit'])
        for case in cases:
            self.assertNotIn('packaging/main.swift', self.lock[case])
            next(iter(self.lock[case].values()))[0] = '0' * 40
            with self.assertRaisesRegex(ValueError, 'mixed or missing'):
                batch([case], self.lock, lane)

    def test_missing_build_pool_stops_and_cannot_forge_hosted(self):
        with self.assertRaisesRegex(ValueError,'no_matching_online_runner'):
            batch(['metadata','compile39'], self.lock, ([self.check], True))
        for label in ['macos-15','macos-26','macos-latest','macos-14','self-hosted']:
            with self.assertRaisesRegex(ValueError, 'approved local'):
                render(JOB.read_text(), '1'*40, [('metadata',label,[label],'x')], self.files)
        build=dict(self.check, name='letter-mac-arm64-compile-6',
                   labels=['self-hosted','macOS','ARM64','letter-mac-pool-build'])
        plan = batch(['metadata','compile39'], self.lock, ([self.check,build], True))
        self.assertEqual(plan[0][2][-1], 'letter-mac-pool-check')
        self.assertEqual(plan[1][2], ['self-hosted','macOS','ARM64','letter-mac-pool-build'])
        text = render(JOB.read_text(), '1'*40, plan, self.files)
        self.assertNotIn("macos-26", text)
        self.assertIn("github.event.before == '" + '1'*40 + "'", text)
        self.assertNotIn('github-hosted:', text)
        self.assertIn('self-hosted:letter-mac-pool-check:letter-mac-arm64', text)
        self.assertIn("permissions: {}", text)
        self.assertNotIn('actions/checkout', text)
        self.assertEqual(render(text, '1'*40, plan, self.files), text)

    def test_compiler_alias_and_cross_commit_mix_are_blocked(self):
        build = dict(self.check, name='letter-mac-arm64-compile-6',
                     labels=['self-hosted','macOS','ARM64','letter-mac-pool-build'])
        self.lock['compileother'] = self.lock['compilemain']
        with self.assertRaisesRegex(ValueError, 'repeat identical'):
            batch(['compilemain', 'compileother'], self.lock, ([build], True))
        self.lock['compilemain']['packaging/main.swift'][0] = '0'*40
        with self.assertRaisesRegex(ValueError, 'mixed or missing'):
            batch(['compilemain'], self.lock, ([build], True))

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
        build=dict(self.check, name='letter-mac-arm64-compile-6',
                   labels=['self-hosted','macOS','ARM64','letter-mac-pool-build'])
        with self.assertRaisesRegex(ValueError, 'identical inputs'):
            batch(['compile40','compile39'],self.lock,([build],True))

    def test_partial_or_moving_inventory_never_means_offline(self):
        page = {'total_count': 1, 'runners': [self.check]}
        for rows in ([dict(page,total_count=True)], [dict(page,total_count=2)],
                     [page, {'total_count':0, 'runners':[]}], []):
            with patch('runner_route.subprocess.run', return_value=SimpleNamespace(stdout=json.dumps(rows))):
                self.assertEqual(probe(), ([],False))

    def test_missing_guards(self):
        plan = batch(['metadata'], self.lock, ([self.check], True))
        for token in ("github.ref ==", 'github.run_attempt', 'lock.json\n          PIN', '# reviewed matrix begins'):
            bad = JOB.read_text().replace(token,'')
            self.assertNotEqual(bad, JOB.read_text())
            with self.assertRaises(ValueError):
                render(bad, '1'*40, plan, self.files)
