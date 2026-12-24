"""Read-only Linux preview gate. No install, checkout changes or publication.

From the final clean checkout: channel.py prepare RUN_ID/ATTEMPT NEW_DIRECTORY
Use its three Linux-* lines verbatim in the prerelease notes. The published
event runs 'verify' against the tag and retrieves all six files again.
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import NamedTuple
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
REPO = 'XXTX-TOP/letter-assistant'
REPO_ID = 1494600358
TAG = 'v1.6.16-linux.3'
STABLE = 'v1.6.16'
STABLE_COMMIT = '27e1c843d6395c465feeedfa597ae288152ba3bf'
PACKAGE = 'letter-assistant-preview'
README = 'Linux-README.txt'
SUMS = 'SHA256SUMS.txt'
NATIVE = {'amd64': ('ubuntu-22.04', 'x86_64'), 'arm64': ('ubuntu-22.04-arm', 'aarch64')}
LOONG = {'loongarch64': ('ubuntu-26.04', 'loongarch64'), 'loong64': ('ubuntu-26.04', 'loongarch64')}
ARCHES = {**NATIVE, **LOONG}
LIMIT = 256 * 1024 * 1024


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT)


class Source(NamedTuple):
    commit: str
    tree: str
    version: str
    readme: bytes

    def deb(self, arch):
        return f'{PACKAGE}_{self.version}_{arch}.deb'

    def lines(self, run):
        return [f'Linux-Source: {self.commit}', f'Linux-Tree: {self.tree}', f'Linux-Run: {run}']


def source():
    commit, tree, epoch = git('show', '-s', '--format=%H %T %ct', 'HEAD').decode().split()
    version = json.loads(git('show', 'HEAD:.codex-plugin/plugin.json'))['version']
    require('v' + version == STABLE, 'wrong source version')
    readme = git('show', 'HEAD:docs/' + README)
    require(0 < len(readme) <= 1024 * 1024 and readme.decode('utf-8').strip(), 'missing Linux instructions')
    return Source(commit, tree, f'{version}+preview.{epoch}.{commit[:9]}', readme)


def api(path):
    # Only fixed GitHub endpoints and validated numeric IDs. Never follow an
    # asset-provided URL with credentials or use a shell to parse release text.
    args = ['gh', 'api', '--hostname', 'github.com', '--method', 'GET', 'repos/' + REPO + '/' + path]
    # The Actions zip endpoint rejects the release asset Accept header (HTTP 415).
    if path.startswith('releases/assets/'):
        args += ['-H', 'Accept: application/octet-stream']
    return args


def get(path):
    return json.loads(subprocess.check_output(api(path), timeout=45))


def download(path, item, dest, *, limit=LIMIT):
    size = item['size'] if 'size' in item else item['size_in_bytes']
    require(type(size) is int and 0 < size <= limit, 'invalid asset size')
    with dest.open('xb') as f:
        subprocess.run(api(path), stdout=f, check=True, timeout=180)
    require(dest.stat().st_size == size, 'incomplete download')
    with dest.open('rb') as f:
        digest = hashlib.sha256()
        for block in iter(lambda: f.read(1024 * 1024), b''):
            digest.update(block)
    require(item['digest'] == 'sha256:' + digest.hexdigest(), 'download digest mismatch')


def unique(records, key, value):
    matches = [r for r in records if r[key] == value]
    require(len(matches) == 1, 'missing or repeated ' + str(value))
    return matches[0]


def run_number(value):
    require(re.fullmatch(r'[1-9][0-9]{0,18}/[1-9][0-9]{0,5}', value), 'expected RUN_ID/ATTEMPT')
    return tuple(map(int, value.split('/')))


def provenance(src, build):
    run_id, attempt = run_number(build)
    base = f'actions/runs/{run_id}'
    run = get(base)
    require(run['id'] == run_id and run['run_attempt'] == attempt and
            run['repository']['id'] == run['head_repository']['id'] == REPO_ID and
            run['head_sha'] == src.commit and run['event'] == 'workflow_dispatch' and
            run['path'] == '.github/workflows/platforms.yml' and
            run['status'] == 'completed' and run['conclusion'] == 'success', 'wrong or unfinished workflow')
    jobs = get(f'{base}/attempts/{attempt}/jobs?per_page=100')
    files = get(base + '/artifacts?per_page=100')
    require(jobs['total_count'] == len(jobs['jobs']) and files['total_count'] == len(files['artifacts']),
            'incomplete GitHub inventory')

    # Only the nine rootfs jobs conditionally install skopeo: when the runner
    # already has it, linux-rootfs.yml skips that one APT archive step.
    # Require the exact transport check, tested candidate, export/receipt and
    # artifact steps; any other non-success step is still fatal.
    rootfs = {f'linux-community / rootfs ({suite}, {arch})': ARCHES[arch][0]
              for suite in ('beige', 'nile', 'yangtze', 'buster', 'bionic') for arch in NATIVE
              if (suite, arch) != ('yangtze', 'arm64')}
    optional = 'Run ./.github/actions/apt-test-archives'

    def valid_steps(name, steps):
        if not steps:
            return False
        if name not in rootfs:
            return all(s['conclusion'] == 'success' for s in steps)
        required = {
            3: 'Run actions/download-artifact@v4',
            6: 'Check original image transport',
            7: optional,
            8: 'Verify the deb, run offline on the native rootfs and check exports',
            9: 'Run actions/upload-artifact@v4',
            10: 'Run ./script/delivery/receipt',
        }
        for number, label in required.items():
            matches = [s for s in steps if s.get('name') == label]
            if (len(matches) != 1 or matches[0].get('number') != number or
                    matches[0].get('status') != 'completed'):
                return False
        return all(s.get('status') == 'completed' and
                   (s['conclusion'] == 'success' or
                    (s.get('number') == 7 and s.get('name') == optional and
                     s['conclusion'] == 'skipped')) for s in steps)

    def verified_job(name, image):
        job = unique(jobs['jobs'], 'name', name)
        require(job['run_id'] == run_id and job['run_attempt'] == attempt and
                job['head_sha'] == src.commit and job['labels'] == [image] and
                job['runner_group_id'] == 0 and job['runner_group_name'] == 'GitHub Actions' and
                job['status'] == 'completed' and job['conclusion'] == 'success' and
                valid_steps(name, job['steps']), 'job: ' + name)
        return job

    # Do not accept a regular two-architecture run without the community matrix.
    matrix = {**rootfs, 'linux-community / layout': 'ubuntu-22.04', 'test-index': 'ubuntu-24.04'}
    for name, image in matrix.items():
        verified_job(name, image)
    verified = {}
    for arch in (*ARCHES, 'parity'):
        if arch == 'parity':
            image, name, artifact = 'ubuntu-24.04', 'linux-parity', 'linux-parity'
        else:
            image, cpu = ARCHES[arch]
            name = (f'linux-loong ({arch})' if arch in LOONG else
                    f'linux-desktop ({image}, {arch}, {cpu})')
            artifact = 'linux-preview-' + arch
        job = verified_job(name, image)
        item = unique(files['artifacts'], 'name', artifact)
        origin = item['workflow_run']
        require(type(item['id']) is int and item['id'] > 0 and item['expired'] is False and
                origin['id'] == run_id and origin['head_sha'] == src.commit and
                origin['head_branch'] == run['head_branch'] and
                origin['head_repository_id'] == origin['repository_id'] == REPO_ID and
                job['started_at'] <= item['created_at'] <= job['completed_at'], 'origin: ' + artifact)
        verified[arch] = item
    return verified


def checksum(data, name):
    return f'{sha(data)}  {name}\n'.encode('ascii')


def read_archive(file, arch, src, folder, editor=None):
    with ZipFile(file) as z:
        members = z.infolist()
        names = ['parity.json'] if arch == 'parity' else [src.deb(arch), 'SHA256SUMS']
        if arch in LOONG:
            names.append('loong.json')
        require(sorted(z.namelist()) == sorted(names) and all(0 < m.file_size <= LIMIT and
                not m.flag_bits & 1 and (m.external_attr >> 28) in (0, 8) for m in members),
                'unexpected archive members')
        if arch == 'parity':
            require(z.getinfo('parity.json').file_size <= 1024 * 1024, 'parity size')
            p = json.loads(z.read('parity.json'))
            require(p['commit'] == src.commit and p['arch'] == list(NATIVE) and
                    p['version'] == src.version and p['package'] == PACKAGE and
                    re.fullmatch('[0-9a-f]{64}', p['editor']) and p['render'] and p['members'] and
                    p['pdf']['notice']['titleAndSignature'] is True and
                    len(p['pdf']['photos']['photoCaptionPages']) == 4, 'wrong parity evidence')
            return p['editor']
        name = src.deb(arch)
        require(z.getinfo('SHA256SUMS').file_size < 512, 'invalid upstream checksum size')
        # Read only the expected members. No extraction of paths or execution of a package.
        h = hashlib.sha256()
        with z.open(name) as f, (folder/name).open('xb') as out:
            header = f.read(21)
            require(header == b'!<arch>\ndebian-binary', 'invalid Debian archive')
            out.write(header)
            h.update(header)
            for block in iter(lambda: f.read(1024 * 1024), b''):
                out.write(block)
                h.update(block)
        line = f'{h.hexdigest()}  {name}\n'.encode('ascii')
        require(z.read('SHA256SUMS') == line, 'hosted package checksum mismatch')
        if arch in LOONG:
            require(z.getinfo('loong.json').file_size < 4096, 'unexpected VM receipt')
            report = json.loads(z.read('loong.json'))
            require(report == dict(arch=arch, version=src.version, commit=src.commit, sha256=h.hexdigest(),
                                    editor=editor, target='Loongnix 20' if arch == 'loongarch64' else 'Loongnix 25',
                                    installed=True, offline=True, restored=True, removed=True),
                    'invalid LoongArch receipt or different editor')
        return line


def collect(src, build, folder):
    inputs = provenance(src, build)
    sums = b''
    editor = None
    for arch in ('parity', *ARCHES):
        item = inputs[arch]
        file = folder/(arch + '.zip')
        download(f"actions/artifacts/{item['id']}/zip", item, file)
        if arch == 'parity':
            editor = read_archive(file, arch, src, folder)
        else:
            sums += read_archive(file, arch, src, folder, editor)
        file.unlink()
        print(f"{item['name']} #{item['id']} {item['digest']}")
    (folder/README).write_bytes(src.readme)
    (folder/SUMS).write_bytes(sums + checksum(src.readme, README))


def binding(src, release):
    require(release['tag_name'] == TAG and release['target_commitish'] == src.commit and
            release['draft'] is False and release['prerelease'] is True, 'not the expected prerelease')
    lines = [line for line in release['body'].splitlines()
             if re.search(r'Linux-(Source|Tree|Run)\s*:', line, re.I)]
    require(len(lines) == 3, 'invalid binding count')
    build = lines[-1].removeprefix('Linux-Run: ')
    run_number(build)
    require(lines == src.lines(build), 'release binding mismatch')
    return build


def released(src, event, context):
    require(context.get('GITHUB_EVENT_NAME') == 'release' and
            context.get('GITHUB_REPOSITORY') == REPO and context.get('GITHUB_SHA') == src.commit and
            context.get('GITHUB_REF') == 'refs/tags/' + TAG and event['action'] == 'published' and
            event['repository']['id'] == REPO_ID, 'unexpected release context')
    build = binding(src, event['release'])
    release = get('releases/tags/' + TAG)
    latest = get('releases/latest')
    require(get('commits/' + STABLE)['sha'] == STABLE_COMMIT, 'unmatched stable tag')
    ref = get('git/ref/tags/' + TAG)['object']
    require(release['id'] == event['release']['id'] and binding(src, release) == build and
            ref['type'] == 'commit' and ref['sha'] == src.commit and
            latest['tag_name'] == STABLE and latest['id'] != release['id'] and
            latest['prerelease'] is False and latest['draft'] is False, 'wrong tag or Latest')
    return build, release['assets']


def verify_assets(src, assets, folder):
    names = [src.deb(arch) for arch in ARCHES] + [README, SUMS]
    require(sorted(a['name'] for a in assets) == sorted(names) and
            len({a['id'] for a in assets}) == len(names), 'expected exactly six assets')
    for item in assets:
        path = folder/item['name']
        require(type(item['id']) is int and item['id'] > 0 and item['state'] == 'uploaded' and
                item['size'] == path.stat().st_size, 'unavailable or wrong-sized file')
        dest = folder/'received'
        download(f"releases/assets/{item['id']}", item, dest)
        with path.open('rb') as expected, dest.open('rb') as actual:
            for block in iter(lambda: expected.read(1024 * 1024), b''):
                require(block == actual.read(len(block)), 'release mismatch: ' + path.name)
        dest.unlink()
        print(f"Verified {path.name} {item['digest']}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest='mode', required=True)
    prep = modes.add_parser('prepare')
    prep.add_argument('run')
    prep.add_argument('output', type=Path)
    modes.add_parser('verify')
    args = parser.parse_args()
    src = source()
    if args.mode == 'prepare':
        require(os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted' and
                os.environ.get('GITHUB_SHA') == src.commit and os.environ.get('GITHUB_REPOSITORY') == REPO,
                'prepare must run on the selected hosted revision')
        require(not args.output.exists() and not args.output.is_symlink(), 'use a new directory')
        build = args.run
    else:
        event = json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_bytes())
        build, assets = released(src, event, os.environ)
    with tempfile.TemporaryDirectory(prefix='linux-channel-') as temp:
        folder = Path(temp)
        collect(src, build, folder)
        if args.mode == 'verify':
            verify_assets(src, assets, folder)
        else:
            shutil.copytree(folder, args.output)
        print((folder/SUMS).read_text(), end='')
        print('SHA256SUMS.txt digest', sha((folder/SUMS).read_bytes()))
        print('\n'.join(src.lines(build)))


if __name__ == '__main__':
    main()
