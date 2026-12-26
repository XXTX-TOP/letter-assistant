"""Offline companion for the 13 unchanged CI116 fixtures. Run in the patched root."""
import datetime as dt
import os
import runpy
from urllib.parse import parse_qs, urlsplit
from unittest import TestCase, main
from unittest.mock import patch
from pathlib import Path

fixture = runpy.run_path(str(Path('.github/ci/test_queue_manager_boundaries.py')))
pr, run, queued, exercise = (fixture[k] for k in ('pr', 'run', 'queued', 'exercise'))
owner = pr()
success = run(11, owner, conclusion='success')
timeout = run(11, owner)
cancel = [('POST', '/actions/runs/10/cancel')]
retry = [('POST', '/actions/runs/11/rerun-failed-jobs')]


class Extra(TestCase):
    def test_legacy_workflow_cannot_retry_mac_or_unknown(self):
        job = timeout['jobs'][0]
        for labels in (['macos-15'], ['macos-26'], ['macos-latest'], ['macos-15-intel'],
                       ['self-hosted', 'macOS', 'ARM64'], [], None):
            with self.subTest(labels=labels):
                other = dict(job, id=2001, labels=labels)
                self.assertEqual(exercise([owner], [dict(timeout, jobs=[job, other])]), [])
        for jobs in ([], [job, job], [dict(job, run_id=2)], [dict(job, run_attempt=2)]):
            self.assertEqual(exercise([owner], [dict(timeout, jobs=jobs)]), [])

    def test_valid_cancel(self):
        self.assertEqual(exercise([owner], [queued(), success]), cancel)
        self.assertEqual(exercise([owner], [queued(), queued(11, owner)]), cancel)

    def test_valid_timeout_and_interrupted(self):
        self.assertEqual(exercise([owner], [timeout]), retry)
        p = pr(labels=['ci:retry-interrupted'])
        self.assertEqual(exercise([p], [run(11, p, conclusion='cancelled')]), retry)

    def test_active_or_failed_replacement(self):
        self.assertEqual(exercise([owner], [timeout], newer=queued(12, owner)), [])
        self.assertEqual(exercise([owner], [queued(), success], newer=run(12, owner, conclusion='failure')), [])

    def test_signed_and_deploy_jobs_excluded(self):
        for name in ('release', 'deploy', 'sign', 'publish', 'unknown', 'cloud'):
            path = '.github/workflows/' + name + '.yml'
            self.assertEqual(exercise([owner], [dict(timeout, path=path)]), [])
            self.assertEqual(exercise([owner], [queued(path=path), dict(success, path=path)]), [])

    def test_empty_mixed_started_or_assigned_jobs(self):
        job = queued()['jobs'][0]
        for jobs in ([], [job, job], [dict(job, runner_id=1)], [dict(job, runner_name='taken')],
                     [dict(job, started_at='2025-01-01T00:10:00Z')], [dict(job, steps=[{}])],
                     [dict(job, run_attempt=2)], [dict(job, run_id=777)],
                     [job, dict(job, id=120, status='in_progress')], [dict(id=140, status='queued')]):
            self.assertEqual(exercise([owner], [queued(jobs=jobs), success]), [])

    def test_closed_changed_or_unknown_before_action(self):
        for fresh in (dict(owner, state='closed'), pr(sha=fixture['OTHER']), pr(ref='changed'),
                      pr(base='changed'), dict(owner, mergeable=None), dict(owner, mergeable=False)):
            self.assertEqual(exercise([owner], [queued(), success], fresh=fresh), [])
            self.assertEqual(exercise([owner], [timeout], fresh=fresh), [])

    def test_ambiguous_ownership_or_external(self):
        fork = dict(owner, head=dict(owner['head'], repo={'id': 88, 'full_name': 'fork/editor'}))
        self.assertEqual(exercise([fork], [run(11, fork)]), [])
        for patch in (dict(pull_requests=[owner, pr(2)]), dict(head_repository={'id': 88}),
                      dict(repository={'id': 77, 'full_name': 'other/main'}), dict(pull_requests=[])):
            self.assertEqual(exercise([owner], [dict(timeout, **patch)]), [])
            self.assertEqual(exercise([owner], [dict(queued(), **patch), success]), [])

    def test_bad_age_attempt_or_order(self):
        for change in (dict(updated_at='invalid'), dict(run_attempt=2), dict(conclusion='failure')):
            self.assertEqual(exercise([owner], [dict(timeout, **change)]), [])
        for change in (dict(created_at=success['created_at']), dict(run_number=12), dict(run_attempt=2)):
            self.assertEqual(exercise([owner], [dict(queued(), **change), success]), [])

    def test_duplicate_read_never_writes_twice(self):
        self.assertEqual(exercise([owner, owner], [timeout]), retry)

    def test_incomplete_evidence(self):
        mod = runpy.run_path('.github/ci/queue-manager.py')
        with patch.dict(mod['unassigned'].__globals__, {'api': lambda *_: {'jobs': queued()['jobs'], 'total_count': 2}}):
            self.assertFalse(mod['unassigned']('/fixture', 10))
        with patch.dict(mod['pages'].__globals__, {'api': lambda *_: {'workflow_runs': [timeout], 'total_count': 2}}):
            with self.assertRaisesRegex(RuntimeError, 'Incomplete'):
                mod['head_runs']('/fixture', owner)

    def test_job_evidence_must_be_explicit(self):
        old = queued()
        for key in ('run_id', 'run_attempt', 'conclusion', 'completed_at', 'runner_id',
                    'runner_name', 'started_at', 'steps'):
            with self.subTest(missing=key):
                job = dict(old['jobs'][0])
                del job[key]
                self.assertEqual(exercise([owner], [queued(jobs=[job]), success]), [])

    def test_new_check_cannot_hide_behind_another_key(self):
        for change in (dict(workflow_id=None), dict(workflow_id=8), dict(pull_requests=[]),
                       dict(head_sha=fixture['HEAD'], head_repository=None)):
            latest = dict(run(12, owner, conclusion='success'), **change)
            self.assertEqual(exercise([owner], [timeout], newer=latest), [])
            self.assertEqual(exercise([owner], [queued(), success], newer=latest), [])

    def test_different_branch_activity_does_not_block(self):
        other = pr(2, ref='other', sha=fixture['OTHER'])
        self.assertEqual(exercise([owner], [timeout, queued(12, other)]), retry)

    def test_retry_refreshes_cross_revision_activity_and_label(self):
        now = dt.datetime(2026, 1, 2, tzinfo=dt.timezone.utc)
        labelled = pr(labels=['ci:retry-interrupted'])
        target = run(11, labelled, conclusion='cancelled')
        check = runpy.run_path('.github/ci/queue-manager.py')['recheck']
        for change in ('active', 'revoked', 'clear'):
            seen = []

            def read(path, method='GET'):
                self.assertEqual(method, 'GET')
                route = urlsplit(path)
                seen.append(route.path)
                if route.path.endswith('/pulls/1'):
                    return owner if change == 'revoked' and fixture['ROOT'] + '/actions/runs/11' in seen else labelled
                if route.path.endswith('/runs/11'):
                    return target
                self.assertEqual(route.path, fixture['ROOT'] + '/actions/runs')
                query = parse_qs(route.query)
                rows = [target] if 'head_sha' in query else []
                if change == 'active' and query.get('status') == ['queued']:
                    rows = [queued(12)]
                return dict(workflow_runs=rows, total_count=len(rows))

            with patch.dict(os.environ, {'GITHUB_REPOSITORY': 'fixture/editor'}, clear=True), \
                    patch.dict(check.__globals__, {'api': read}), \
                    patch('socket.socket', side_effect=AssertionError('offline')):
                self.assertEqual(check(fixture['ROOT'], labelled, target, now), change == 'clear')

    def test_audit_keeps_positive_targets(self):
        self.assertEqual(exercise([owner], [timeout], apply=False), [])
        self.assertEqual(exercise([owner], [queued(), success], apply=False), [])


if __name__ == '__main__':
    main(verbosity=2)
