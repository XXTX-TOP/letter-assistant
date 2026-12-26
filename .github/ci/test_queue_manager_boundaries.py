"""Offline policy regression cases. All GitHub responses and jobs are synthetic.
Run with python3 -I -B .github/ci/test_queue_manager_boundaries.py
No tokens, workflow runs, third-party packages or repository checkout required.
"""
import contextlib
import copy
import importlib.util
import io
import os
from pathlib import Path
import unittest
from unittest.mock import mock_open, patch
from urllib.parse import parse_qs, urlsplit

ROOT = '/repos/fixture/editor'
HEAD, OTHER, BASE, PREV = (c * 40 for c in 'abcd')
REPO = {'full_name': 'fixture/editor', 'id': 77}
PATH = '.github/workflows/regression.yml'


def pr(number=1, ref='topic', base='main', sha=HEAD, labels=()):
    return dict(number=number, state='open', draft=False, mergeable=True,
                labels=[{'name': label} for label in labels],
                head=dict(repo=REPO, ref=ref, sha=sha),
                base=dict(repo=REPO, ref=base, sha=BASE))


def run(i, owner, *, status='completed', conclusion='timed_out', path=PATH,
        jobs=None):
    when = f'2025-01-01T00:{i:02d}:00Z'
    return dict(id=i, workflow_id=7, path=path, event='pull_request',
                status=status, conclusion=conclusion, run_attempt=1,
                head_branch=owner['head']['ref'], head_sha=owner['head']['sha'],
                head_repository=REPO, repository=REPO, pull_requests=[owner],
                created_at=when, updated_at=when, run_number=i,
                jobs=jobs if jobs is not None else [
                    dict(id=100+i, run_id=i, run_attempt=1, conclusion=conclusion, labels=["ubuntu-latest"],
                         completed_at=None, status=status, runner_id=None,
                         runner_name=None, started_at=None, steps=[])])


def queued(i=10, owner=None, **kwargs):
    return run(i, owner or pr(sha=OTHER), status='queued', conclusion=None, **kwargs)


def exercise(prs, runs, fresh=None, newer=None, apply=True, *, budget=0, reads=None, spent=0, refs=None):
    """Use in-memory reads and record proposed actions. Reject unknown reads."""
    spec = importlib.util.spec_from_file_location(
        'fixture_manager', Path(__file__).with_name('queue-manager.py'))
    mod = importlib.util.module_from_spec(spec)
    writes = []
    by_id = {r['id']: r for r in runs}
    current = {p['number']: p for p in prs}
    queried = set()
    refs = iter(refs or [])

    def fake_api(path, method='GET', payload=None, token=None):
        if not path.startswith(ROOT):
            raise AssertionError('unexpected repository')
        uri = urlsplit(path)
        p = uri.path[len(ROOT):]
        q = parse_qs(uri.query)
        if method != 'GET':
            writes.append((method, p))
            return None
        if not p:
            return {'default_branch': 'main'}
        if p == '/git/ref/heads/main':
            return {'object': {'sha': next(refs, BASE)}}
        if p == '/pulls':
            return copy.deepcopy(prs)
        if p.startswith('/pulls/'):
            n = int(p.split('/')[2])
            return copy.deepcopy(fresh or current[n])
        if p == '/actions/workflows/continuous-quality.yml/runs':
            if reads is not None:
                reads.append('recent' if 'created' in q else 'revision')
            items = [{'id': i+1} for i in range(spent)] if 'created' in q else []
            return {'workflow_runs': items, 'total_count': len(items)}
        if p == '/actions/runs':
            rows = list(runs)
            if 'status' in q:
                rows = [r for r in rows if r['status'] == q['status'][0]]
            if 'head_sha' in q:
                sha = q['head_sha'][0]
                if newer and sha in queried:
                    rows.append(newer)
                queried.add(sha)
                rows = [r for r in rows if r['head_sha'] == sha]
            return {'workflow_runs': copy.deepcopy(rows), 'total_count': len(rows)}
        if p.startswith('/actions/runs/'):
            row = by_id[int(p.split('/')[3])]
            if p.endswith('/jobs'):
                return {'jobs': row['jobs'], 'total_count': len(row['jobs'])}
            return copy.deepcopy(row)
        raise AssertionError('unmodelled read: ' + p)

    env = dict(GITHUB_REPOSITORY='fixture/editor', GITHUB_RUN_ID='12345',
               GITHUB_REF='refs/heads/main', GITHUB_SHA=BASE, GITHUB_STEP_SUMMARY='memory-only',
               CI_RETRY_LIMIT='2', CI_QUALITY_DAILY_LIMIT=str(budget),
               CI_APPLY='true' if apply else 'false')
    blocked = AssertionError('No network in the synthetic fixture')
    with patch.dict(os.environ, env, clear=True), \
            patch('urllib.request.urlopen', side_effect=blocked), \
            patch('socket.socket', side_effect=blocked), \
            contextlib.redirect_stdout(io.StringIO()):
        spec.loader.exec_module(mod)
        with patch.object(mod, 'api', fake_api), patch('builtins.open', mock_open()):
            mod.main()
    return writes


class QueueBoundaries(unittest.TestCase):
    def test_no_quality_history_without_a_slot(self):
        # With the default budget, even an unavailable optional workflow
        # must not interrupt the PR audit.
        for budget, requests, active in [(0, [], []), (3, [pr()], []), (1, [], [queued()])]:
            with self.subTest(budget=budget, requests=len(requests), active=len(active)):
                reads = []
                self.assertEqual(exercise(requests, active, budget=budget, reads=reads), [])
                self.assertEqual(reads, [])

    def test_spent_budget_does_not_query_same_revision(self):
        reads = []
        self.assertEqual(exercise([], [], budget=1, spent=1, reads=reads), [])
        self.assertEqual(reads, ['recent'])

    def test_enabled_quality_still_checks_both_limits(self):
        for apply in (False, True):
            reads = []
            writes = exercise([], [], budget=1, reads=reads, apply=apply)
            self.assertEqual(reads, ['recent', 'revision'])
            self.assertEqual(writes, [('POST', '/actions/workflows/continuous-quality.yml/dispatches')] if apply else [])

    def test_stale_controller_cannot_retry_or_dispatch(self):
        cases = [([pr()], [run(11, pr())], 0), ([], [], 1)]
        for owners, jobs, budget in cases:
            for refs in [[OTHER], [BASE, OTHER]]:
                with self.subTest(refs=refs, budget=budget), self.assertRaisesRegex(RuntimeError, "controller"):
                    exercise(owners, jobs, budget=budget, refs=refs)

    def test_audit_only(self):
        self.assertEqual(exercise([pr()], [run(11, pr()), queued()], apply=False), [])

    def test_same_branch_different_pr(self):
        old = queued(owner=pr(2, base='maintenance', sha=OTHER))
        self.assertEqual(exercise([pr()], [old, run(11, pr(), conclusion='success')]), [])

    def test_same_sha_two_prs_only_one_owner(self):
        actions = exercise([pr(), pr(2, ref='other')], [run(11, pr())])
        self.assertEqual(actions, [('POST', '/actions/runs/11/rerun-failed-jobs')])

    def test_same_sha_label_must_not_transfer(self):
        owner = pr()
        labelled = pr(2, ref='second', labels=['ci:retry-interrupted'])
        self.assertEqual(exercise([owner, labelled], [run(11, owner, conclusion='cancelled')]), [])

    def test_head_returned_to_earlier_sha(self):
        self.assertEqual(exercise([pr()], [queued(12), run(9, pr(), conclusion='success')]), [])

    def test_assigned_job(self):
        job = dict(id=110, runner_id=17, runner_name='fixture-only',
                   status='in_progress', started_at='2025-01-01T00:10:00Z', steps=[])
        old = queued(jobs=[job])
        self.assertEqual(exercise([pr()], [old, run(11, pr(), conclusion='success')]), [])

    def test_changed_base_ref(self):
        self.assertEqual(exercise([pr()], [run(11, pr(base='maintenance'))]), [])

    def test_changed_base_sha(self):
        earlier = pr()
        earlier['base']['sha'] = PREV
        self.assertEqual(exercise([pr()], [run(11, earlier)]), [])

    def test_unapproved_release_path(self):
        self.assertEqual(exercise([pr()], [run(11, pr(), path='.github/workflows/release.yml')]), [])

    def test_missing_binding(self):
        self.assertEqual(exercise([pr()], [dict(run(11, pr()), pull_requests=[])]), [])

    def test_revoked_label(self):
        labelled = pr(labels=['ci:retry-interrupted'])
        interrupted = run(11, labelled, conclusion='cancelled')
        self.assertEqual(exercise([labelled], [interrupted], fresh=pr()), [])

    def test_new_success_before_retry(self):
        self.assertEqual(exercise([pr()], [run(11, pr())],
                                  newer=run(12, pr(), conclusion='success')), [])

    def test_unrelated_event(self):
        self.assertEqual(exercise([pr()], [dict(run(11, pr()), event='workflow_dispatch')]), [])


if __name__ == '__main__':
    unittest.main(verbosity=2)
