"""Deterministic restricted Mac ARM policy with hosted release lanes. No candidate scripts are executed."""
import json
import re
import runpy
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / '.github/workflows'
POLICY = runpy.run_path(str(ROOT / "script/mac_runner_policy.py"))
HOSTED = POLICY["HOSTED"]
VM = POLICY["VM"]


class MacPolicy(unittest.TestCase):
    def test_manual_intel_diagnosis_cannot_replace_pr_parity(self):
        text = (WORKFLOWS / 'paragraph-quality.yml').read_text()
        self.assertIn("type: boolean\n        default: false", text)
        self.assertIn("Intel timing diagnostic only (not a PR check)", text)
        condition = "github.event_name == 'workflow_dispatch' && inputs.intel_diagnostic &&"
        self.assertEqual(text.count(condition), 2)
        matrix = text.split("include: >-", 1)[1].split("runs-on:", 1)[0]
        self.assertIn("fromJSON(" + condition, matrix)
        routes = [json.loads(row) for row in re.findall(r"'(\[.*?\])'", matrix)]
        intel = {"os": "macos-15-intel", "arch": "x86_64"}
        self.assertEqual(routes, [[intel], [{"os": VM, "arch": "arm64"}, intel]])
        self.assertIn("run: bash tests/paragraph_report_check.sh", text)
        self.assertIn('tests/NativeParagraphReport.swift -o', text)

    def test_known_labels(self):
        for label in ('macos-15', 'macos-26', 'macos-latest', 'macOS-14', 'macos-15-xlarge',
                      'macos-26-arm64', 'macos-26-large', 'macos-15-intelX'):
            self.assertRegex('runs-on: ' + label, HOSTED)
        for label in ('macos-15-intel', 'macos-26-intel', 'macos-arm64', VM):
            self.assertNotRegex(label, HOSTED)

    def test_preflight_rejects_legacy_routes_and_broken_release_guards(self):
        sources = POLICY['workflow_sources'](ROOT)
        scan = POLICY['scan']
        self.assertEqual(scan(sources), [])
        for example in ['runs-on: macos-latest', 'os: [macos-26,macos-15-intel]',
                        'runner: macos-15', 'runs-on: ${{ inputs.runner }}',
                        "runs-on: ${{ format('macos-{0}', inputs.os) }}"]:
            case = dict(sources, **{'.github/actions/fixture/action.yml': example})
            self.assertTrue(scan(case), example)
        for name in ('peer', 'platforms'):
            path = f'.github/workflows/{name}.yml'
            for expected in ('github-hosted:macOS:ARM64', '1494600358', POLICY['HOSTED_GUARD'], 'macos-26', '$(/usr/bin/uname -m)'):
                case = dict(sources)
                case[path] = sources[path].replace(expected, 'invalid')
                self.assertTrue(scan(case), (name, expected))
            case = dict(sources)
            case[path] = sources[path].replace('- name: ' + POLICY['HOSTED_GUARD'],
                '- name: ' + POLICY['HOSTED_GUARD'] + '\n        continue-on-error: true')
            self.assertTrue(scan(case))
            case = dict(sources)
            case.pop(path)
            self.assertTrue(scan(case))

    def test_direct_vm_first_step(self):
        sources = POLICY['workflow_sources'](ROOT)
        for flow, marker in [('mac-swift-cache', 'case "$RUNNER_NAME"'),
                             ('engine-compare', 'case "$(/usr/sbin/sysctl -n hw.model)"')]:
            path = f'.github/workflows/{flow}.yml'
            text = sources[path]
            if flow == 'engine-compare':
                start = text.index('  apple-scalars:')
            else:
                start = text.index('  proof:')
            # Leave the previous job intact, and retain the text as a comment.
            broken = text[:start] + text[start:].replace(marker, '# ' + marker, 1)
            self.assertNotEqual(text, broken)
            with self.subTest(flow=flow):
                errors = POLICY['scan']({**sources, path: broken})
                self.assertTrue(any(path in problem for problem in errors), errors)

    def test_every_workflow_and_composite(self):
        paths = [p for folder in (WORKFLOWS, ROOT / '.github/actions')
                 for p in folder.rglob('*') if p.suffix.lower() in ('.yml', '.yaml')]
        self.assertTrue(paths)
        for file in paths:
            source = file.read_text(encoding='utf-8')
            with self.subTest(file=file.name):
                if file.name not in ("platforms.yml", "peer.yml"):
                    self.assertNotRegex(source, HOSTED)
                else:
                    self.assertEqual(POLICY["scan"](POLICY["workflow_sources"](ROOT)), [])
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
        self.assertEqual(source.count("github.workflow_ref == format('{0}/.github/workflows/dependency-cache-proof.yml@{1}'"), 2)
        self.assertEqual(source.count("github.workflow_sha == github.sha"), 2)
        self.assertEqual(source.count('test "$WORKFLOW_SHA" = "$GITHUB_SHA"'), 2)
        self.assertEqual(source.count('test "$PYTHON_RELATIVE" = bin/python'), 2)
        self.assertNotRegex(source, r'format\([^)]*inputs[.]runner')
        self.assertNotIn('runs-on: '+chr(36)+'{{ inputs.runner }}', source)
        self.assertIn("runner: "+VM, (WORKFLOWS / 'dependency-cache-proof.yml').read_text())

    def test_release_and_runtime_have_distinct_lanes(self):
        peer = (WORKFLOWS / 'peer.yml').read_text()
        self.assertIn('macos-15-intel', peer)
        self.assertIn("macos-26", peer)
        self.assertIn('macos-26', (ROOT / 'script/stable_gate.py').read_text().split('HISTORICAL_SHA', 1)[0])
        script = (ROOT / 'tests/mac-ci-runtime.sh').read_text()
        self.assertIn('github-hosted:X64:x86_64', script)
        self.assertIn('self-hosted:ARM64:arm64', script)
        self.assertIn('github-hosted:ARM64:arm64', script)
        self.assertIn('VirtualMac*', script)
        self.assertIn('LETTER_MAC_ISOLATED', script)


if __name__ == '__main__':
    unittest.main()
