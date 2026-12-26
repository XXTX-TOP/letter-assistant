import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import native_order as orders

SHA = 'a' * 40
FILE = 'native-language.yml'
HEAD = dict(ref='refs/heads/' + orders.REF, object=dict(type='commit', sha=SHA))
MAC = dict(name='letter-mac-arm64-compile-8', busy=False, status='online',
           labels=['self-hosted', 'ARM64', 'macOS', 'letter-mac-pool-build'])


class Orders(unittest.TestCase):
    def plan(self, rows=None, ok=True, runs=None, count=None, head=None):
        rows = [MAC] if rows is None else rows
        runs = runs or []
        listing = dict(total_count=len(runs) if count is None else count, workflow_runs=runs)
        with patch.object(orders, 'validate', return_value=FILE), \
                patch.object(orders, 'repository', side_effect=[head or HEAD, listing]), \
                patch.object(orders, 'probe', return_value=(rows, ok)) as probe:
            result = orders.preflight('language', SHA)
            if runs:
                probe.assert_not_called()
            return result

    def test_reviewed_pr_is_bound_to_one_exact_commit(self):
        target = orders.profile(orders.FUNCTION_SHA)
        self.assertEqual(target.manifest, 'native46.json')
        self.assertNotEqual(target.branch, orders.REF)
        self.assertIs(orders.profile(SHA), orders.INTEGRATION)
        self.assertNotEqual(target.workflows['language'], orders.WORKFLOWS['language'])
        with patch.object(orders, 'validate', return_value=FILE), \
                patch.object(orders, 'repository', return_value=HEAD), \
                patch.object(orders, 'probe') as probe:
            with self.assertRaisesRegex(ValueError, 'moved'):
                orders.preflight('language', orders.FUNCTION_SHA)
            probe.assert_not_called()

    def test_previous_pr_run_also_blocks_a_duplicate_manual_order(self):
        sha = orders.FUNCTION_SHA
        ref = dict(ref='refs/heads/' + orders.FUNCTION.branch, object=dict(type='commit', sha=sha))
        listing = dict(total_count=1, workflow_runs=[dict(id=222, head_sha=sha, event='pull_request',
                       status='queued', path='.github/workflows/' + FILE)])
        with patch.object(orders, 'validate', return_value=FILE), \
                patch.object(orders, 'repository', side_effect=[ref, listing]), \
                patch.object(orders, 'probe') as probe:
            result = orders.preflight('language', sha)
            self.assertEqual(orders.submit(result)['decision'], 'keep_existing')
            probe.assert_not_called()

    def test_forged_profile_does_not_dispatch(self):
        forged = dict(self.plan(), branch=orders.FUNCTION.branch)
        with patch.object(orders, 'call', return_value=b'{"login":"XXTX-TOP","id":69441812}') as cmd:
            with self.assertRaisesRegex(ValueError, 'target mismatch'):
                orders.submit(forged)
            self.assertEqual(cmd.call_count, 1)

    def test_busy_runner_routes_locally(self):
        self.assertEqual(self.plan([dict(MAC, busy=True)])['decision'], 'self_hosted')

    def test_offline_always_holds(self):
        self.assertEqual(self.plan([dict(MAC, status='offline')])['decision'], 'hold')
        self.assertEqual(self.plan([], False)['decision'], 'hold')
        self.assertEqual(self.plan([MAC, MAC])['decision'], 'hold')
        self.assertEqual(self.plan([dict(MAC, busy=None)])['decision'], 'hold')

    def test_changed_ref_and_partial_inventory(self):
        with self.assertRaisesRegex(ValueError, 'moved'):
            self.plan(head=dict(HEAD, object=dict(type='commit', sha='b'*40)))
        with self.assertRaisesRegex(ValueError, 'incomplete'):
            self.plan(count=1)

    def test_no_repeat_on_any_prior_run(self):
        for status in ('queued', 'in_progress', 'success', 'failure', 'cancelled', 'skipped'):
            prior = dict(head_sha=SHA, path='.github/workflows/' + FILE, id=12, status=status)
            result = self.plan(runs=[prior])
            with patch.object(orders, 'call') as cmd:
                self.assertEqual(orders.submit(result)['decision'], 'keep_existing')
                cmd.assert_not_called()

    def test_wrong_run(self):
        with self.assertRaisesRegex(ValueError, 'ambiguous'):
            self.plan(runs=[dict(head_sha=SHA, path='.github/workflows/other.yml', id=42)])

    def test_reject_changed_script_before_fetching_candidate_sources(self):
        with patch.object(orders, 'call'), patch.object(orders, 'source', return_value=b'other'):
            with self.assertRaisesRegex(ValueError, 'workflow changed'):
                orders.validate('language', SHA)

    def test_short_commit_never_queries(self):
        with patch.object(orders, 'call') as cmd:
            with self.assertRaisesRegex(ValueError, 'invalid target'):
                orders.validate('language', 'abc123')
            cmd.assert_not_called()

    def test_non_owner(self):
        with patch.object(orders, 'call', return_value=b'{"login":"unreviewed","id":123}'):
            with self.assertRaisesRegex(ValueError, 'operator'):
                orders.submit(self.plan())

    def test_provisional_request_idempotent_after_disconnect(self):
        plan = self.plan()
        with TemporaryDirectory() as root:
            requests = []

            def call(*args):
                if args == ('gh','api','user'):
                    return json.dumps(dict(id=69441812, login='XXTX-TOP')).encode()
                if args[0:2] == ('git','rev-parse'):
                    return root.encode()
                self.assertEqual(args[:4], ('gh','workflow','run',FILE))
                self.assertIn('arm64_route=self-hosted', args)
                self.assertIn('reviewed_sha=' + SHA, args)
                requests.append(args)
                raise TimeoutError

            with patch.object(orders, 'call', side_effect=call), \
                    patch.object(orders, 'preflight', return_value=plan):
                with self.assertRaises(TimeoutError):
                    orders.submit(plan)
                with self.assertRaises(FileExistsError):
                    orders.submit(plan)
            self.assertEqual(len(requests), 1)
            self.assertEqual(len(list(Path(root).rglob('*.json'))), 1)

    def test_reject_even_forged_hosted_order(self):
        plan = dict(self.plan(), decision='hosted')
        with patch.object(orders, 'call') as cmd:
            with self.assertRaisesRegex(ValueError, 'verified local Mac'):
                orders.submit(plan)
            cmd.assert_not_called()

    def test_latest_route_changed(self):
        plan = self.plan()
        with TemporaryDirectory() as root, patch.object(orders, 'call', side_effect=[
                b'{"login":"XXTX-TOP","id":69441812}',root.encode()]), \
                patch.object(orders, 'preflight', return_value=dict(plan, decision='hosted')):
            with self.assertRaisesRegex(ValueError, 'route changed'):
                orders.submit(plan)
            self.assertFalse(list(Path(root).rglob('*.json')))


if __name__ == '__main__':
    unittest.main()
