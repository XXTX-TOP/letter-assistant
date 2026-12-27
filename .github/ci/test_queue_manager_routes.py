"""Offline tests of the actual routing step. No GitHub requests or credentials."""
import io
import json
import os
from pathlib import Path
import tempfile
import textwrap
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1] / 'workflows'
PROBE = (ROOT / 'ci-mac-probe.yml').read_text()
POLICY = (ROOT / 'ci-queue-manager.yml').read_text()
CODE = textwrap.dedent(PROBE.split("python3 - <<'PY'\n", 1)[1].split('\n          PY', 1)[0])
LABELS = ['self-hosted', 'macOS', 'ARM64', 'letter-mac-arm64-isolated']


def machine(status='online', *, busy=False, labels=LABELS):
    return dict(id=101, status=status, busy=busy, labels=[dict(name=s) for s in labels])


def route(rows, total=None, credential='synthetic'):
    with tempfile.TemporaryDirectory() as folder:
        output = Path(folder) / 'route'
        fake = io.StringIO(json.dumps(dict(total_count=len(rows) if total is None else total, runners=rows)))
        with patch.dict(os.environ, dict(ENABLED='true', RUNNER_READ_TOKEN=credential,
                GITHUB_API_URL='https://invalid.example', GITHUB_REPOSITORY='fixture/repo',
                GITHUB_OUTPUT=str(output)), clear=True), patch('urllib.request.urlopen', return_value=fake):
            exec(compile(CODE, 'isolated-probe', 'exec'), {})
        return json.loads(output.read_text().split('=', 1)[1])


class PolicyBoundaries(unittest.TestCase):
    def test_constrained_pool(self):
        self.assertEqual(route([machine(busy=True)]), sorted(LABELS))
        self.assertEqual(route([machine(labels=[s.upper() for s in LABELS])]), sorted(LABELS))

    def test_valid_outage(self):
        regular = LABELS[:-1] + ['letter-mac-pool-build']
        for machines in ([], [machine('offline')], [machine(labels=regular)]):
            with self.subTest(machines=machines), self.assertRaisesRegex(SystemExit, 'HOLD'):
                route(machines)

    def test_hold_when_unverified(self):
        for rows, total in (([machine()], 2), ([machine('unknown')], 1),
                            ([machine(), machine()], 2), ([machine(busy=None)], 1)):
            with self.assertRaises(SystemExit):
                route(rows, total)
        with self.assertRaises(SystemExit):
            route([], credential='')

    def test_read_only_schedule(self):
        audit, write = POLICY.split('\n  reconcile:', 1)
        self.assertNotIn('actions: write', audit)
        self.assertIn('actions: read', audit)
        self.assertIn("CI_APPLY: 'false'", audit)
        self.assertNotIn('schedule', write)
        self.assertIn("github.event_name == 'workflow_dispatch' && inputs.apply", write)
        self.assertIn("github.actor_id == '69441812'", write)
        self.assertIn("github.triggering_actor == github.actor", write)
        self.assertIn("github.workflow_sha == github.sha", write)
        self.assertIn("github.run_attempt == '1'", write)
        self.assertIn("CI_QUALITY_DAILY_LIMIT || '0'", write)
        self.assertLess(write.index('unittest discover'), write.index('GH_TOKEN:'))


if __name__ == '__main__':
    unittest.main()
