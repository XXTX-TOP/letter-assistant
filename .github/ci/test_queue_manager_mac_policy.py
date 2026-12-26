"""Deterministic local-only Mac ARM policy. No candidate scripts are executed."""
import re
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / '.github/workflows'
HOSTED = re.compile(r'(?<![A-Za-z0-9_-])macos-(?:latest|\d+)(?!-intel(?:\b|$))(?=[^A-Za-z0-9]|$)', re.I)
VM = 'letter-mac-arm64-isolated'


class MacPolicy(unittest.TestCase):
    def test_known_labels(self):
        for label in ('macos-15', 'macos-26', 'macos-latest', 'macOS-14', 'macos-15-xlarge',
                      'macos-26-arm64', 'macos-26-large', 'macos-15-intelX'):
            self.assertRegex('runs-on: ' + label, HOSTED)
        for label in ('macos-15-intel', 'macos-26-intel', 'macos-arm64', VM):
            self.assertNotRegex(label, HOSTED)

    def test_every_workflow_and_composite(self):
        paths = [p for folder in (WORKFLOWS, ROOT / '.github/actions')
                 for p in folder.rglob('*') if p.suffix.lower() in ('.yml', '.yaml')]
        self.assertTrue(paths)
        for file in paths:
            source = file.read_text(encoding='utf-8')
            with self.subTest(file=file.name):
                self.assertNotRegex(source, HOSTED)
                self.assertNotRegex(source, r"(?i)runs-on:\s*\$\{\{\s*inputs\.[\w-]+\s*}}")
                self.assertNotRegex(source, r"(?i)format\(\s*['\"]macos-\{")
                self.assertNotRegex(source, r"(?i)macos-\$\{\{")
                if VM not in source:
                    continue
                for job in re.split(r'(?m)^  [a-zA-Z0-9_-]+:\s*$', source):
                    if VM not in job or 'runs-on:' not in job or 'steps:' not in job:
                        continue
                    if 'outputs.runner' in job and "selected = None" in job:
                        continue
                    if 'runner=letter-mac-arm64-isolated' in job:
                        continue  # plan runs on Linux and emits only a fixed label
                    before, steps = job.split('    steps:\n', 1)
                    if 'fromJSON(needs.route.outputs.runner)' not in before:
                        self.assertIn('["self-hosted","macOS","ARM64","letter-mac-arm64-isolated"]', before)
                        self.assertIn("github.repository_id == '1494600358'", before)
                        self.assertIn("github.actor_id == '69441812'", before)
                        self.assertIn("github.event.pull_request.head.repo.id == 1494600358", before)
                    first = steps.split('\n      - ', 1)[0]
                    self.assertIn('self-hosted:macOS:ARM64', first)
                    self.assertIn('VirtualMac*', first)
                    self.assertIn('LETTER_MAC_ISOLATED=1', first)
                    self.assertNotIn('uses:', first)

    def test_dependency_cache_runner_not_delegated(self):
        file = WORKFLOWS / 'dependency-cache-platform.yml'
        source = file.read_text()
        self.assertEqual(source.count('test "$REQUESTED" = ' + VM), 2)
        self.assertNotIn('runs-on: '+chr(36)+'{{ inputs.runner }}', source)
        self.assertIn("runner: "+VM, (WORKFLOWS / 'dependency-cache-proof.yml').read_text())

    def test_release_and_runtime_have_distinct_lanes(self):
        peer = (WORKFLOWS / 'peer.yml').read_text()
        self.assertIn('macos-15-intel', peer)
        self.assertIn(VM, peer)
        self.assertIn(VM, (ROOT / 'script/stable_gate.py').read_text().split('HISTORICAL_SHA', 1)[0])
        script = (ROOT / 'tests/mac-ci-runtime.sh').read_text()
        self.assertIn('github-hosted:X64:x86_64', script)
        self.assertIn('self-hosted:ARM64:arm64', script)
        self.assertNotIn('github-hosted:ARM64', script)
        self.assertIn('VirtualMac*', script)
        self.assertIn('LETTER_MAC_ISOLATED', script)


if __name__ == '__main__':
    unittest.main()
