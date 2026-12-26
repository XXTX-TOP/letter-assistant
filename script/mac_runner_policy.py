"""Read workflow text only. Use the same Mac route checks at review and preflight."""
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
HOSTED = re.compile(r'(?<![A-Za-z0-9_])macos-(?:latest|\d+)(?!-intel(?:\b|$))(?=[^A-Za-z0-9]|$)', re.I)
DYNAMIC = re.compile(
    r"""runs-on:\s*\$\{\{\s*inputs\.[\w-]+\s*}}|format\(\s*['"]macos-\{|macos-\$\{\{""",
    re.I,
)
VM = "letter-mac-arm64-isolated"
GUARD = "Require local Apple Silicon VM before checkout"
HOSTED_GUARD = "Require GitHub-hosted Apple Silicon before checkout"
HOSTED_RELEASE = {'.github/workflows/platforms.yml': 'apple-silicon',
                  '.github/workflows/peer.yml': 'peer'}


def scan(sources):
    """Allow the fixed official release lanes only; reject other hosted ARM routes."""
    issues = []
    for path, source in sorted(sources.items()):
        for pattern, reason in ((HOSTED, 'hosted Mac ARM label'), (DYNAMIC, 'unbounded runner expression')):
            for hit in pattern.finditer(source):
                if pattern is HOSTED and path in HOSTED_RELEASE and hit.group() == 'macos-26':
                    line = source.splitlines()[source.count(chr(10), 0, hit.start())].strip()
                    if (path.endswith('/platforms.yml') and line == 'runs-on: macos-26') or (
                            path.endswith('/peer.yml') and line in (
                                '\'["ubuntu-24.04"]\' || \'["ubuntu-24.04","macos-26","macos-15-intel","windows-2025","windows-11-arm"]\') }}',
                                "if: matrix.os == 'macos-26'")):
                        continue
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
    for path, name in HOSTED_RELEASE.items():
        source = sources.get(path, '')
        match = re.search(rf'(?ms)^  {name}: *\n(.*?)(?=^  [\w-]+:|\Z)', source)
        job = match[1] if match else ''
        plan, separator, steps = job.partition('    steps:\n')
        first = steps.split('\n      - ', 1)[0]
        lines = {line.strip() for line in first.splitlines()}
        route = ('runs-on: macos-26' in plan and source.count('macos-26') == 1
                 if name == 'apple-silicon' else
                 'runs-on: ${{ matrix.os }}' in plan and source.count('macos-26') == 2
                 and "if: matrix.os == 'macos-26'" in lines
                 and '["ubuntu-24.04","macos-26","macos-15-intel","windows-2025","windows-11-arm"]' in plan)
        if not (separator and route and first.strip().startswith('- name: ' + HOSTED_GUARD + '\n')
                and 'uses:' not in first and 'continue-on-error:' not in first
                and ('if:' not in first if name == 'apple-silicon' else first.count('if:') == 1)
                and {
                    'test "$GITHUB_REPOSITORY_ID" = \'1494600358\'',
                    'test "$RUNNER_ENVIRONMENT:$RUNNER_OS:$RUNNER_ARCH" = github-hosted:macOS:ARM64',
                    'test "$(/usr/bin/uname -m)" = arm64',
                } <= lines):
            issues.append(f'{path} {name} requires the official ARM guard before checkout')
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
