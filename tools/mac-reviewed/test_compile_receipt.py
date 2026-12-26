import json
import unittest
from unittest.mock import patch

from compile_receipt import BRANCH, LABELS, POOL, REPO, STEP, WORKFLOW, collect, fetch, log_options


class CompileReceipt(unittest.TestCase):
    def setUp(self):
        log_options.cache_clear()
        self.sha = 'b' * 40
        self.head = 'a' * 40
        self.runner = 'letter-mac-arm64-compile-9'
        actor = {'login': REPO.split('/')[0]}
        self.run = dict(id=41, event='push', head_sha=self.sha, head_branch=BRANCH,
                        repository={'full_name': REPO}, actor=actor, triggering_actor=actor,
                        path=WORKFLOW, run_attempt=1, status='completed', conclusion='success')
        self.job = dict(id=42, name='ARM64 · compilemain', run_id=41, head_sha=self.sha,
                        runner_name=self.runner, labels=LABELS, status='completed', conclusion='success',
                        steps=[dict(name=STEP, conclusion='success')], started_at='start', completed_at='end')
        self.jobs = {'total_count': 1, 'jobs': [self.job]}
        self.lines = [f'Confirmed {POOL}, compilemain on {self.runner}', 'proof.py: OK', 'lock.json: OK',
                      'Exact compiler input ' + self.head, 'PASS 21 SHA256 checks',
                      'PASS isolation', 'PASS ARM64', 'PASS SDK', 'SDK 27.3',
                      'PASS compilemain', 'PASS application architecture', 'PASS repeat from isolated cache',
                      'PASS relinked architecture', 'PASS SQLite linkage one', 'PASS SQLite linkage two',
                      'PASS fresh link and 20 object cache hit (no install)']

    def check(self, case="compilemain"):
        def read(url):
            if url == 'runs/41':
                return json.dumps(self.run)
            if url == 'runs/41/attempts/1/jobs?per_page=100':
                return json.dumps(self.jobs)
            self.assertEqual(url, 'jobs/42/logs')
            return '\n'.join('2026-10-15T01:02:03Z ' + line for line in self.lines)
        return collect(self.sha, 41, {case: (self.head, 21)}, read)

    @patch("compile_receipt.subprocess.check_output")
    def test_only_capture_terminal_sequences_for_job_logs(self, command):
        command.side_effect = ["{}", "--allow-escape-sequences[=true|false]", "\x1b[32mline\x1b[0m"]
        self.assertEqual(fetch("runs/41"), "{}")
        self.assertNotIn("--allow-escape-sequences", command.call_args.args[0])
        self.assertEqual(fetch("jobs/42/logs"), "\x1b[32mline\x1b[0m")
        self.assertIn("--allow-escape-sequences", command.call_args.args[0])

    @patch("compile_receipt.subprocess.check_output")
    def test_older_cli_never_gets_unknown_option(self, command):
        command.side_effect = ["usage: gh api", "log"]
        self.assertEqual(fetch("jobs/42/logs"), "log")
        self.assertNotIn("--allow-escape-sequences", command.call_args.args[0])

    def test_compile_never_certifies_install(self):
        row, = self.check()['jobs']
        self.assertEqual((row['runner'], row['source'], row['cached_objects'], row['installation']),
                         (self.runner, self.head, 20, 'not_tested'))

    def test_textkit_requires_both_sqlite_links(self):
        self.job['name'] = 'ARM64 · compiletextkit'
        self.lines = [line.replace('compilemain', 'compiletextkit') for line in self.lines]
        self.assertEqual(self.check('compiletextkit')['jobs'][0]['installation'], 'not_tested')
        self.lines.remove('PASS SQLite linkage two')
        with self.assertRaisesRegex(ValueError, 'SQLite linkage two'):
            self.check('compiletextkit')

    def test_stale_or_competing_record(self):
        for field, wrong in [('run_attempt', 2), ('head_sha', self.head), ('head_branch', 'main'),
                             ('triggering_actor', {'login': 'guest'}), ('event', 'pull_request'),
                             ('conclusion', 'skipped'), ('status', 'in_progress')]:
            original = self.run[field]
            self.run[field] = wrong
            with self.subTest(field=field), self.assertRaises(ValueError):
                self.check()
            self.run[field] = original
        self.jobs['total_count'] = 2
        with self.assertRaises(ValueError):
            self.check()

    def test_wrong_runner_or_skipped_step(self):
        for field, wrong in [('runner_name', 'GitHub Actions 1000001'), ('runner_name', ''),
                             ('labels', ['macos-15']), ('labels', ['macos-26']),
                             ('steps', []), ('steps', [dict(name=STEP, conclusion='skipped')]),
                             ('conclusion', 'cancelled'), ('head_sha', self.head), ('run_id', 44)]:
            original = self.job[field]
            self.job[field] = wrong
            with self.subTest(field=field), self.assertRaises(ValueError):
                self.check()
            self.job[field] = original

    def test_log_omissions_duplicates_and_wrong_order(self):
        original = self.lines[:]
        for i in range(len(original)):
            self.lines = original[:i] + original[i+1:]
            with self.subTest(omitted=i), self.assertRaises(ValueError):
                self.check()
        for lines in (original[::-1], original + ['PASS ARM64'], original + ['Exact compiler input ' + self.sha]):
            self.lines = lines
            with self.assertRaises(ValueError):
                self.check()
