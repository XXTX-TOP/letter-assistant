"""Read-only workflow coverage must never change the write allowlist."""
from pathlib import Path
import os
import runpy
import unittest
from unittest.mock import patch

HERE = Path(__file__).parent
qa = runpy.run_path(str(HERE / 'queue-manager.py'))
fixture = runpy.run_path(str(HERE / 'test_queue_manager_boundaries.py'))
pr, run, exercise = (fixture[name] for name in ('pr', 'run', 'exercise'))
workflow = '.github/workflows/native-language.yml'


def language(i, owner, **opts):
    return dict(run(i, owner, path=workflow, **opts), workflow_id=8)


@patch.dict(os.environ, GITHUB_REPOSITORY='fixture/editor')
class Visibility(unittest.TestCase):
    def setUp(self):
        self.owner = pr()
        self.ok = run(10, self.owner, conclusion='success')

    def report(self, rows):
        writable = qa['current_checks'](self.owner, rows)
        return qa['workflow_summary'](self.owner, rows, writable)

    def test_native_is_visible_without_retry_rights(self):
        item = language(12, self.owner)
        row, links, pending = self.report([self.ok, item])
        self.assertEqual(row, '| #1 | ready | 2 | 1 | 0 | 1 | 0 | 1 | bound |')
        self.assertTrue(pending)
        self.assertEqual(len(links), 1)
        self.assertIn('native-language.yml', links[0])
        self.assertIn('/actions/runs/12)', links[0])
        self.assertIn('timed_out', links[0])
        self.assertFalse(qa['bound'](self.owner, item))
        self.assertEqual(exercise([self.owner], [self.ok, item], budget=1), [])

    def test_active_and_skipped_are_not_successes(self):
        rows = [self.ok, language(11, self.owner, status='queued', conclusion=None),
                dict(run(12, self.owner, path='.github/workflows/cloud.yaml', conclusion='skipped'), workflow_id=9)]
        row, links, pending = self.report(rows)
        self.assertEqual(row, '| #1 | ready | 3 | 1 | 1 | 0 | 1 | 1 | bound |')
        self.assertTrue(pending)
        self.assertEqual(len(links), 2)

    def test_newer_supersedes_failure_in_both_orders(self):
        rows = [self.ok, language(11, self.owner), language(13, self.owner, conclusion='success')]
        for ordered in [rows, list(reversed(rows))]:
            self.assertEqual(self.report(ordered),
                             ('| #1 | ready | 2 | 2 | 0 | 0 | 0 | 1 | bound |', [], False))

    def test_same_commit_different_branch_does_not_count(self):
        row, links, pending = self.report([self.ok, language(12, pr(2, ref='unrelated'))])
        self.assertEqual(row, '| #1 | ready | 1 | 1 | 0 | 0 | 0 | 1 | bound |')
        self.assertFalse(links or pending)

    def test_unknown_or_ambiguous_records_are_not_proof(self):
        malformed = language(11, self.owner)
        for item in (
                dict(malformed, pull_requests=[]), dict(malformed, head_sha='d'*40),
                dict(malformed, event='workflow_dispatch'), dict(malformed, path='unsafe|[@x](#)'),
                dict(malformed, pull_requests=[self.owner, self.owner]), dict(malformed, workflow_id=None)):
            row, links, pending = self.report([self.ok, item])
            self.assertTrue(pending)
            self.assertTrue(row.endswith('partial |'))
            self.assertEqual(links, [])
        for other in (dict(malformed, workflow_id=87), dict(malformed, path='.github/workflows/different.yml')):
            row, links, pending = self.report([malformed, other])
            self.assertTrue(row.endswith('partial |'))
            self.assertTrue(pending)
            self.assertFalse(links)

    def test_missing_or_manual_checks_do_not_certify_a_pr(self):
        self.assertEqual(self.report([]), ('| #1 | ready | 0 | 0 | 0 | 0 | 0 | 0 | no runs |', [], True))
        self.assertTrue(self.report([dict(self.ok, event='workflow_dispatch')])[-1])

    def test_deterministic_failure_never_creates_work(self):
        self.assertEqual(exercise([self.owner], [run(12, self.owner, conclusion='failure')], budget=1), [])


if __name__ == '__main__':
    unittest.main()
