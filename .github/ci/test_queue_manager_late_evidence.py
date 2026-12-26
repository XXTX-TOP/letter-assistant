"""Additional offline CI116 cases. Only synthetic fixtures and recorded proposals.
Run from the root with python3 -I -B .github/ci/test_queue_manager_late_evidence.py.
Requires test_queue_manager_boundaries.py. Does not run its tests.
"""
import datetime as dt
import os
from pathlib import Path
import runpy
from unittest import TestCase, main
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
fixture = runpy.run_path(str(HERE / 'test_queue_manager_boundaries.py'))
pr, run, queued, exercise = (fixture[k] for k in ('pr', 'run', 'queued', 'exercise'))
ROOT, OTHER = fixture['ROOT'], fixture['OTHER']
owner = pr()
success = run(11, owner, conclusion='success')
timeout = run(11, owner)


def waiting():
    old = queued()
    old['jobs'][0].update(run_id=old['id'], run_attempt=1, conclusion=None, completed_at=None)
    return old


class LateEvidence(TestCase):
    def test_returned_head_with_newer_branch_run(self):
        # A timed out, B started, branch is back at A without a new A check.
        later = run(12, pr(sha=OTHER), status='in_progress', conclusion=None)
        self.assertEqual(exercise([owner], [timeout, later]), [])

    def test_new_success_missing_workflow_id(self):
        new = run(12, owner, conclusion='success')
        del new['workflow_id']
        self.assertEqual(exercise([owner], [timeout], newer=new), [])

    def test_new_failed_replacement_missing_workflow_id(self):
        new = run(12, owner, conclusion='failure')
        del new['workflow_id']
        self.assertEqual(exercise([owner], [waiting(), success], newer=new), [])

    def test_missing_job_binding(self):
        old = waiting()
        del old['jobs'][0]['run_id'], old['jobs'][0]['run_attempt']
        self.assertEqual(exercise([owner], [old, success]), [])

    def test_job_terminal_evidence_even_if_reported_queued(self):
        old = waiting()
        old['jobs'][0]['conclusion'] = 'success'
        self.assertEqual(exercise([owner], [old, success]), [])

    def test_other_pr_shared_revision_release_and_manual_excluded(self):
        other = pr(2, ref='otra', base='delivery', labels=['ci:retry-interrupted'])
        tag = fixture['PATH'] + '@refs/tags/v0.0.1'
        self.assertEqual(exercise([owner, other], [
            run(11, owner, conclusion='cancelled'), run(12, other, path=tag),
            dict(run(13, other), event='pull_request_target'),
            dict(run(14, other), event='workflow_dispatch'),
        ]), [])

    def test_fresh_base_sha_changed_same_branch_and_name(self):
        fresh = pr()
        fresh['base']['sha'] = fixture['PREV']
        self.assertEqual(exercise([owner], [waiting(), success], fresh=fresh), [])

    def test_fresh_job_started(self):
        self.check_timing('in_jobs')

    def test_pr_closed_during_jobs_read(self):
        self.check_timing('closed')

    def test_run_started_during_jobs_read(self):
        self.check_timing('started')

    def check_timing(self, transition):
        old = waiting()
        observed = []
        def response(path, method='GET', *args, **kwargs):
            self.assertEqual(method, 'GET')
            self.assertTrue(path.startswith(ROOT + '/'))
            route = path[len(ROOT):].split('?')[0]
            observed.append(route)
            changed = '/actions/runs/10/jobs' in observed
            if route == '/pulls/1':
                return dict(owner, state='closed') if changed and transition == 'closed' else owner
            if route == '/actions/runs/10':
                if changed and transition == 'started':
                    return dict(old, status='in_progress')
                return old
            if route == '/actions/runs':
                return {'workflow_runs': [success], 'total_count': 1}
            if route == '/actions/runs/10/jobs':
                job = old['jobs'][0]
                if transition == 'in_jobs':
                    job = dict(job, status='in_progress', runner_id=123, started_at=success['created_at'])
                return {'jobs': [job], 'total_count': 1}
            self.fail(route)

        with patch.dict(os.environ, {'GITHUB_REPOSITORY': 'fixture/editor'}, clear=True), \
                patch('socket.socket', side_effect=AssertionError('offline')), \
                patch('urllib.request.urlopen', side_effect=AssertionError('offline')):
            check = runpy.run_path(str(HERE / 'queue-manager.py'))['recheck']
            now = dt.datetime(2026, 1, 2, tzinfo=dt.timezone.utc)
            with patch.dict(check.__globals__, {'api': response}):
                decision = check(ROOT, owner, old, now, cancel=True)
            self.assertFalse(decision, (transition, observed))


if __name__ == '__main__':
    main(verbosity=2)
