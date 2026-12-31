"""Deterministic local-only Mac ARM policy. No candidate scripts are executed."""
import re
import runpy
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / '.github/workflows'
POLICY = runpy.run_path(str(ROOT / "script/mac_runner_policy.py"))
HOSTED = POLICY["HOSTED"]
VM = POLICY["VM"]
PR_WINDOWS = {'mac-form-fields.yml', 'mac-review-window.yml', 'mac-input-stages.yml'}


class MacPolicy(unittest.TestCase):
    def test_mac_arm_only(self):
        parity = (WORKFLOWS / 'paragraph-quality.yml').read_text()
        self.assertIn('native-parity (' + VM + ', arm64)', parity)
        self.assertIn("run: bash tests/paragraph_report_check.sh", parity)
        self.assertIn('tests/NativeParagraphReport.swift -o', parity)
        for flow in WORKFLOWS.glob('*.yml'):
            self.assertNotRegex(flow.read_text(), r'(?i)\bintel\b|intel_(?:control|diagnostic)|mac-x64|darwin-amd64')
        policy = runpy.run_path(str(ROOT / '.github/ci/queue-manager.py'))
        self.assertEqual(set(policy['PLATFORMS']), {'linux-x64', 'linux-arm64', 'windows-x64',
                                                  'windows-arm64', 'mac-arm64'})
        self.assertEqual(len(policy['WORKLOADS']), 10)

    def test_known_labels(self):
        for label in ('macos-15', 'macos-26', 'macos-latest', 'macOS-14', 'macos-15-xlarge',
                      'macos-26-arm64', 'macos-26-large', 'macos-15-intelX', 'macos-15-intel',
                      'macos-26-intel', 'mac-x64', 'darwin-amd64'):
            self.assertRegex('runs-on: ' + label, HOSTED)
        for label in ('macos-arm64', VM, 'windows-x64', 'linux-x64'):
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
            for expected in ('VirtualMac*', 'LETTER_MAC_ISOLATED=1', POLICY['GUARD'], VM, VM+'-release',
                             'refs/heads/codex/ship-', '-${GITHUB_SHA}$ ]]', '"$GITHUB_RUN_ATTEMPT" == 1'):
                case = dict(sources)
                case[path] = sources[path].replace(expected, 'invalid')
                self.assertTrue(scan(case), (name, expected))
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
        self.assertTrue(PR_WINDOWS <= {p.name for p in paths if p.parent == WORKFLOWS})
        for file in paths:
            source = file.read_text(encoding='utf-8')
            with self.subTest(file=file.name):
                self.assertNotRegex(source, HOSTED)
                self.assertNotRegex(source, r"(?i)runs-on:\s*\$\{\{\s*inputs\.[\w-]+\s*}}")
                self.assertNotRegex(source, r"(?i)format\(\s*['\"]macos-\{")
                self.assertNotRegex(source, r"(?i)macos-\$\{\{")
                if file.name in PR_WINDOWS:
                    self.assertIn(VM, source)
                    self.assertEqual(source.count('runs-on:'), 1)
                    self.assertRegex(source, r'(?m)^on:\n  pull_request:')
                if VM not in source:
                    continue
                for job in re.split(r'(?m)^  [a-zA-Z0-9_-]+:\s*$', source):
                    if VM not in job or 'runs-on:' not in job or 'steps:' not in job:
                        continue
                    if 'outputs.runner' in job and "selected = None" in job:
                        continue
                    if 'runner=letter-mac-arm64-isolated' in job:
                        continue  # plan runs on Linux and emits only a fixed label
                    if file.name == 'mac-performance-pair.yml' and '    steps: &pair_steps' in job:
                        # Dedicated per-run labels must never share the generic guest queue.
                        self.check_performance_pair(source, job)
                        continue
                    before, steps = job.split('    steps:\n', 1)
                    if 'fromJSON(needs.route.outputs.runner)' not in before:
                        if file.name in PR_WINDOWS:
                            # Neither window check has a manual or reusable route.
                            self.assertNotRegex(source, r'(?m)^  (?:workflow_dispatch|workflow_call|push|schedule):')
                            self.assertEqual(before.split('runs-on:', 1)[1].split('timeout-minutes:', 1)[0].strip(),
                                             """>-
      ${{ fromJSON(format('["letter-mac-arm64-reviewed-pr","letter-pr-run-{0}"]', github.run_id)) }}""")
                            self.assertIn("github.event_name == 'pull_request' && github.run_attempt == 1", before)
                            self.assertIn("github.event.pull_request.base.repo.id == 1494600358", before)
                            self.assertIn("github.event.pull_request.user.id == 69441812", before)
                            self.assertIn("github.triggering_actor == 'XXTX-TOP'", before)
                            self.assertIn("github.workflow_sha == github.sha", before)
                            self.assertIn('letter-mac-arm64-isolated-pr-1|letter-mac-arm64-isolated-pr-2)', steps)
                        else:
                            self.assertIn('["self-hosted","macOS","ARM64","letter-mac-arm64-isolated"]', before)
                        self.assertIn("github.repository_id == '1494600358'", before)
                        self.assertIn("github.actor_id == '69441812'", before)
                        self.assertIn("github.event.pull_request.head.repo.id == 1494600358", before)
                    first = steps.split('\n      - ', 1)[0]
                    self.assertIn('self-hosted:macOS:ARM64', first)
                    self.assertIn('VirtualMac*', first)
                    self.assertIn('LETTER_MAC_ISOLATED=1', first)
                    self.assertNotIn('uses:', first)

    def check_performance_pair(self, source, job):
        parts = dict(re.findall(r'(?ms)^  (unit|vm02|vm01|verify):\n(.*?)(?=^  [a-zA-Z0-9_-]+:|\Z)', source))
        self.assertEqual(set(parts), {'unit', 'vm01', 'vm02', 'verify'})
        for term in ("github.repository_id == '1494600358'", "github.actor_id == '69441812'",
                     "github.event.pull_request.head.repo.id == 1494600358", "github.workflow_sha == github.sha",
                     "github.event.pull_request.user.id == 69441812", "github.run_attempt == 1"):
            self.assertIn(term, parts['unit'].split('    steps:')[0])
        self.assertNotIn('pull_request_target', source)
        self.assertIn('    needs: unit', parts['vm02'])
        self.assertIn('    needs: [unit, vm02]', parts['vm01'])
        self.assertIn('    steps: *pair_steps', parts['vm01'])
        for name, route in [('vm01', 'letter-mac-arm64-reviewed-pr, "letter-pr-run-@-vm01"'),
                            ('vm02', 'letter-reviewed-perf-vm02, "letter-perf-run-@-vm02"')]:
            before = parts[name].split('    steps:')[0]
            self.assertIn("needs.unit.result == 'success'", before)
            self.assertIn("github.run_attempt == 1", before)
            self.assertEqual(re.findall(r'(?m)^    runs-on: (.+)$', before),
                             ['[' + route.replace('@', '$'+'{{ github.run_id }}') + ']'])
        first = job.split('    steps: &pair_steps\n', 1)[1].split('\n      - ', 1)[0]
        for term in ('self-hosted:macOS:ARM64','VirtualMac*','LETTER_MAC_ISOLATED=1',
                     'vm02:letter-mac-arm64-isolated-perf-2','vm01:letter-mac-arm64-isolated-pr-1'):
            self.assertIn(term, first)
        self.assertNotIn('uses:', first)

    def test_dual_vm_routes_are_separate(self):
        source = (WORKFLOWS / 'mac-performance-pair.yml').read_text()
        self.check_performance_pair(source, source)

    def test_pr_scoped_labels_for_app_intents_cache_and_model(self):
        for name, suffixes in (("apple-intents-preview", [""]), ("qwen-real-smoke", [""]),
                               ("dependency-cache-platform", ["-prime", "-restore"])):
            source = (WORKFLOWS / (name + ".yml")).read_text()
            labels = re.findall(r"""format\('\["letter-mac-arm64-reviewed-pr","letter-pr-run-\{0\}([-a-z]*)"\]', github.run_id\)""", source)
            self.assertEqual(labels, suffixes, name)
            self.assertEqual(source.count("(github.event_name == 'pull_request' &&"), len(labels))
            self.assertEqual(source.count("github.event.pull_request.head.repo.id == 1494600358"), len(labels))
            self.assertEqual(source.count("github.event.pull_request.user.id == 69441812"), len(labels))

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
        self.assertNotIn('intel', peer)
        self.assertIn(VM, peer)
        self.assertIn(VM, (ROOT / 'script/stable_gate.py').read_text().split('HISTORICAL_SHA', 1)[0])
        script = (ROOT / 'tests/mac-ci-runtime.sh').read_text()
        self.assertNotIn('github-hosted:X64:x86_64', script)
        self.assertIn('self-hosted:ARM64:arm64', script)
        self.assertNotIn('github-hosted:ARM64', script)
        self.assertIn('VirtualMac*', script)
        self.assertIn('LETTER_MAC_ISOLATED', script)


if __name__ == '__main__':
    unittest.main()
