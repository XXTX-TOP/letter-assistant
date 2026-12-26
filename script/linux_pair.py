"""Generate a reviewable Linux companion patch. No write, signing or release APIs."""
import argparse
from difflib import unified_diff
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
CHANNEL = 'packaging/linux/channel.py'
GUIDE = 'packaging/linux/editor.py'
README = 'docs/Linux-README.txt'
COUNTS = {
    CHANNEL: 1, 'tests/linux/channel.py': 2, README: 3,
    '.github/workflows/platforms.yml': 2, '.github/workflows/windows.yml': 1,
    '.github/workflows/cloud.yml': 2,
}
SEMVER = r'(?:0|[1-9][0-9]{0,5})(?:\.(?:0|[1-9][0-9]{0,5})){2}'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def files():
    return {name: (ROOT / name).read_text(encoding='utf-8') for name in (*COUNTS, GUIDE)}


def pins(source):
    def pin(key, pattern):
        values = re.findall(rf"^{key} = '({pattern})'$", source[CHANNEL], re.M)
        require(len(values) == 1, 'missing or duplicate ' + key)
        return values[0]
    desktop = pin('STABLE', 'v' + SEMVER)
    return (desktop[1:], pin('STABLE_COMMIT', '[0-9a-f]{40}'),
            pin('TAG', re.escape(desktop) + r'-linux\.[1-9][0-9]{0,3}'))


def generate(source, version, commit, note):
    """Read all inputs and reject drift before emitting even the first hunk."""
    old, prior, tag = pins(source)
    require(re.fullmatch(SEMVER, version) and re.fullmatch('[0-9a-f]{40}', commit), 'expected desktop version and full commit')
    require(0 < len(note) <= 220 and note == note.strip() and note.isprintable() and
            not any(ch in note for ch in "'\\<>"), 'expected one short plain-text Linux release note')
    if old == version:
        require(prior == commit, 'desktop version already bound to another commit')
        serial = int(tag.rsplit('.', 1)[1]) + 1
    else:
        require(tuple(map(int, version.split('.'))) > tuple(map(int, old.split('.'))) and prior != commit,
                'desktop version or commit did not advance')
        serial = 1
    next_tag = f'v{version}-linux.{serial}'
    result = dict(source)

    def replace(name, a, b, count=1):
        require(result[name].count(a) == count, 'unexpected companion references in ' + name)
        result[name] = result[name].replace(a, b)
    # A pinned .1 must not match .10, .1-rc or a longer tag in a URL.
    exact = re.compile(r'(?<![\w.+-])' + re.escape(tag) + r'(?![\w.+-])')
    for name, count in COUNTS.items():
        require(len(exact.findall(result[name])) == count, 'unexpected companion tag in ' + name)
        replace(name, tag, next_tag, count)
    replace(CHANNEL, f"STABLE = 'v{old}'", f"STABLE = 'v{version}'")
    replace(CHANNEL, f"STABLE_COMMIT = '{prior}'", f"STABLE_COMMIT = '{commit}'")
    replace(README, f'与 v{old} 桌面版配套', f'与 v{version} 桌面版配套')
    logs = re.findall(r"^        \['更新日志', '([^'\n]*)'\],$", source[GUIDE], re.M)
    require(len(logs) == 1 and logs[0].startswith(old + ' '), 'refresh Linux guide manually')
    replace(GUIDE, logs[0], version + ' ' + note)
    require(pins(result) == (version, commit, next_tag), 'proposal not bound')
    return ''.join(line for name in sorted(result) for line in unified_diff(
        source[name].splitlines(True), result[name].splitlines(True), 'a/' + name, 'b/' + name))


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, text=True).strip()


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('desktop', help='Full approved desktop candidate SHA, already in this Linux worktree history')
    cli.add_argument('--note', required=True, help='One Linux-specific change note')
    a = cli.parse_args()
    require(re.fullmatch('[0-9a-f]{40}', a.desktop), 'use an exact local SHA')
    require(not git('status', '--porcelain', '--untracked-files=no'), 'prepare on a clean integration branch')
    require(git('branch', '--show-current').startswith('codex/linux-'), 'use an isolated Linux branch')
    require(git('merge-base', '--is-ancestor', a.desktop, 'HEAD') == '', 'desktop source not in this history')
    version_path = '.codex-plugin/plugin.json'
    version = json.loads(git('show', a.desktop + ':' + version_path))['version']
    require(json.loads(git('show', 'HEAD:' + version_path))['version'] == version,
            'first integrate the actual desktop changes')
    sys.stdout.write(generate(files(), version, a.desktop, a.note))


if __name__ == '__main__':
    main()
