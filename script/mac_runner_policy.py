"""Read workflow text only. Use the same Mac route checks at review and preflight."""
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
HOSTED = re.compile(r'(?<![A-Za-z0-9_])(?:macos-(?:latest|\d+|intel|x64|x86_64)|mac-x64|darwin-amd64)(?=[^A-Za-z0-9]|$)', re.I)
DYNAMIC = re.compile(
    r"""runs-on:\s*\$\{\{\s*inputs\.[\w-]+\s*}}|format\(\s*['"]macos-\{|macos-\$\{\{""",
    re.I,
)
VM = "letter-mac-arm64-isolated"
GUARD = "Require local Apple Silicon VM before checkout"


def scan(sources):
    """Reject hosted Apple labels anywhere, including unused matrix rows and aliases."""
    issues = []
    for path, source in sorted(sources.items()):
        for pattern, reason in ((HOSTED, 'hosted Mac or retired Mac Intel route'), (DYNAMIC, 'unbounded runner expression')):
            for hit in pattern.finditer(source):
                issues.append(f"{path}:{1 + source.count(chr(10), 0, hit.start())} {reason}")
        # Check each direct isolated job independently, including matrix jobs.
        # A guard in another job, a comment or a later step is not evidence.
        if not path.startswith('.github/workflows/'):
            continue
        for job in re.finditer(r'(?ms)^  ([\w-]+): *\n(.*?)(?=^  [\w-]+:|\Z)', source):
            plan, _, steps = job[2].partition('    steps:\n')
            if 'runs-on:' not in plan or f'["self-hosted","macOS","ARM64","{VM}"]' not in plan:
                continue
            first = steps.split('\n      - ', 1)[0]
            lines = {line.strip() for line in first.splitlines()}
            if not first.strip().startswith('- name: ' + GUARD + '\n') or 'uses:' in first or not {
                'test "$RUNNER_ENVIRONMENT:$RUNNER_OS:$RUNNER_ARCH" = self-hosted:macOS:ARM64',
                f'case "$RUNNER_NAME" in {VM}|{VM}-*) ;; *) exit 1 ;; esac',
                'test "$(/usr/bin/uname -m)" = arm64',
                'case "$(/usr/sbin/sysctl -n hw.model)" in VirtualMac*) ;; *) exit 1 ;; esac',
                "echo 'LETTER_MAC_ISOLATED=1' >> \"$GITHUB_ENV\"",
            } <= lines:
                issues.append(f'{path} {job[1]} incomplete first-step VM guard')
    for workflow, name in (('platforms', 'apple-silicon'), ('peer', 'peer')):
        path = f'.github/workflows/{workflow}.yml'
        match = re.search(rf'(?ms)^  {name}: *\n(.*?)(?=^  [\w-]+:|\Z)', sources.get(path, ''))
        job = match[1] if match else ''
        plan, separator, steps = job.partition('    steps:\n')
        first = steps.split('\n      - ', 1)[0]
        if not (separator and f'["self-hosted","macOS","ARM64","{VM}"]' in plan
                and f'["self-hosted","macOS","ARM64","{VM}-release"]' in plan
                and "github.event_name == 'workflow_dispatch' && startsWith(github.ref, 'refs/heads/codex/ship-')" in plan
                and '"$GITHUB_RUN_ATTEMPT" == 1' in first and '-${GITHUB_SHA}$ ]]' in first
                and '"$RUNNER_NAME" == letter-mac-arm64-isolated-release-*' in first
                and "github.repository_id == '1494600358'" in plan and "github.actor_id == '69441812'" in plan
                and first.strip().startswith('- name: ' + GUARD + '\n') and 'uses:' not in first
                and 'self-hosted:macOS:ARM64' in first and 'VirtualMac*' in first
                and 'LETTER_MAC_ISOLATED=1' in first):
            issues.append(f'{path} {name} requires the local Mac VM guard before checkout')
    return issues


def workflow_sources(root):
    sources = {}
    for directory in (root / '.github/workflows', root / '.github/actions'):
        if directory.is_symlink():
            raise ValueError('unexpected workflow directory symlink')
        for file in directory.rglob('*'):
            if file.suffix.lower() in ('.yaml', '.yml'):
                if file.is_symlink() or not file.is_file():
                    raise ValueError('invalid workflow file')
                sources[file.relative_to(root).as_posix()] = file.read_text(encoding='utf-8')
    return sources


def check(root):
    findings = scan(workflow_sources(root))
    if findings:
        raise ValueError('Mac ARM routing blocked: ' + ', '.join(findings[:8]))


if __name__ == '__main__':
    files = workflow_sources(ROOT)
    errors = scan(files)
    print(json.dumps(dict(files=len(files), issues=errors)))
    raise SystemExit(int(bool(errors)))
