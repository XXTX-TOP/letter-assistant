"""Read-only receipt for the independent Linux channel. Never signs or publishes."""
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
from zipfile import ZipFile
import importlib.util

spec = importlib.util.spec_from_file_location('channel', Path(__file__).with_name('channel.py'))
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)
get, require = c.get, c.require

SOURCE = 'ca277d240613342d7012722b0b2dee6b2cbacf6d'
TREE = 'f593551a7749d6e7a9cf0aaf04bd4cd38ab7f6f3'
BUILD = '52070743005/1'
PREP = '52071702260'
ARTIFACT = 17961186048
ARCHIVE = 'sha256:b8b4a8b03562585fd7eed9313f074f3d249d380fceb36203d5e6a3d664fa8a81'
SEAL = 'b2e907e317bac8bd7fb38abb90b330bd56ba5967d8c40d50956a8092dcdb3c55'
VERSION = '1.6.18+preview.1798353927.ca277d240'


def fingerprint(obj):
    return c.sha(json.dumps(obj, sort_keys=True, separators=(',', ':')).encode())


def content():
    # Bind a single preparation attempt to one immutable archive. Only read
    # the six named members. Never install, execute or extract archive paths.
    path = 'actions/runs/' + PREP
    run = get(path)
    require(run['run_attempt'] == 1 and run['head_sha'] == SOURCE and
            run['path'] == '.github/workflows/cloud.yml' and run['conclusion'] == 'success' and
            run['status'] == 'completed' and run['event'] == 'workflow_dispatch' and
            run['repository']['id'] == run['head_repository']['id'] == c.REPO_ID, 'preparation mismatch')
    job = c.unique(get(path + '/attempts/1/jobs?per_page=100')['jobs'], 'name', 'linux-prepare')
    require(job['conclusion'] == 'success' and job['head_sha'] == SOURCE and
            job['labels'] == ['ubuntu-24.04'] and job['runner_group_id'] == 0 and
            job['steps'] and all(t['conclusion'] == 'success' for t in job['steps']), 'preparation job')
    artifact = c.unique(get(path + '/artifacts?per_page=100')['artifacts'], 'id', ARTIFACT)
    require(artifact['name'] == 'linux-final-' + SOURCE and not artifact['expired'] and
            artifact['digest'] == ARCHIVE and artifact['workflow_run']['head_sha'] == SOURCE,
            'wrong preparation archive')
    require(get('git/commits/' + SOURCE)['tree']['sha'] == TREE, 'Linux commit or tree changed')
    with tempfile.TemporaryDirectory() as temp:
        f = Path(temp) / 'reference.zip'
        c.download('actions/artifacts/' + str(ARTIFACT) + '/zip', artifact, f, limit=4*c.LIMIT)
        with ZipFile(f) as z:
            require(z.getinfo(c.README).file_size <= 1024 * 1024, 'manual size')
            src = c.Source(SOURCE, TREE, VERSION, z.read(c.README))
            names = [src.deb(a) for a in c.ARCHES] + [c.README, c.SUMS]
            require(sorted(z.namelist()) == sorted(names) and
                    all(0 < m.file_size <= c.LIMIT and not m.flag_bits & 1 for m in z.infolist()),
                    'unexpected members')
            expected = {}
            for name in names:
                h = hashlib.sha256()
                with z.open(name) as stream:
                    for block in iter(lambda: stream.read(1024 * 1024), b''):
                        h.update(block)
                expected[name] = [z.getinfo(name).file_size, 'sha256:' + h.hexdigest()]
            require(expected[c.SUMS][1] == 'sha256:' + SEAL, 'wrong signed-off checksum table')
            sums = ''.join(expected[n][1][7:] + '  ' + n + '\n' for n in names[:-1]).encode()
            require(z.read(c.SUMS) == sums, 'checksum manifest mismatch')
    require(get('compare/' + c.STABLE_COMMIT + '...' + SOURCE)['status'] == 'ahead',
            'Linux commit does not descend from the desktop release')
    return src, expected


def assets(items, count):
    require(len(items) == count == len({a['name'] for a in items}) == len({a['id'] for a in items}),
            'missing or duplicate assets')
    for a in items:
        require(type(a['id']) is int and a['id'] > 0 and a['state'] == 'uploaded' and
                type(a['size']) is int and a['size'] > 0 and
                re.fullmatch('sha256:[a-f0-9]{64}', a['digest']), 'invalid asset metadata')
    return {a['name']: [a['size'], a['digest']] for a in items}


def baseline():
    latest = get('releases/latest')
    require(type(latest['id']) is int and latest['id'] > 0 and latest['tag_name'] == c.STABLE and
            latest['draft'] is False and latest['prerelease'] is False, 'Latest changed')
    previous = {}
    for tag, rid, size in [(c.STABLE, latest['id'], 17), ('v1.6.17', 495925993, 17),
                           ('v1.6.16-linux.3', 495893624, 6), ('v1.6.16', 492594286, 17),
                           ('v1.6.16-linux.2', 492962838, 6), ('v1.6.15', 491273690, 17),
                           ('v1.6.16-linux.1', 492619999, 4), ('v1.6.12-linux.1', 489786884, 4), ('v1.6.12-linux.2', 489831899, 4)]:
        r = get('releases/tags/' + tag)
        require(r['id'] == rid and r['tag_name'] == tag and r['draft'] is False and
                r['prerelease'] == ('-linux.' in tag), 'unexpected release ' + tag)
        commit = get('commits/' + tag)['sha']
        require(tag != c.STABLE or commit == c.STABLE_COMMIT, 'stable tag moved')
        files = assets(r['assets'], size)
        previous[tag] = [commit, rid, r['name'], r['body'], files, sorted(a['id'] for a in r['assets'])]
    for ref in ['main', 'codex/word-pages']:
        previous[ref] = get('git/ref/heads/' + ref)['object']['sha']
    require(previous['main'] == c.STABLE_COMMIT, 'main moved')
    return fingerprint(previous)


def verify(src, received, expected, draft):
    require(received['draft'] is draft and received['prerelease'] is True and
            received['target_commitish'] == SOURCE and received['tag_name'] == c.TAG,
            'release identity changed')
    require(received['binding'] == fingerprint(src.lines(BUILD)), 'body does not bind to these inputs')
    require(assets(received['assets'], len(c.ARCHES)+2) == expected, 'assets differ from approved bytes')
    return fingerprint({k: received[k] for k in ('id', 'tag_name', 'target_commitish', 'text', 'assets')})


def record(r):
    require(c.binding(c.Source(SOURCE, TREE, VERSION, b''), r) == BUILD, 'public receipt')
    out = {k: r[k] for k in ('id', 'tag_name', 'draft', 'prerelease', 'target_commitish')}
    out['assets'] = sorted(({k: a[k] for k in ('id', 'name', 'state', 'size', 'digest')}
                            for a in r['assets']), key=lambda a: a['id'])
    out['text'] = fingerprint([r['name'], r['body']])
    out['binding'] = fingerprint(c.Source(SOURCE, TREE, VERSION, b'').lines(BUILD))
    return out


def main():
    phase = os.environ['PHASE']
    require(os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted' and
            os.environ['GITHUB_REPOSITORY'] == c.REPO and os.environ['GITHUB_RUN_ATTEMPT'] == '1' and
            phase in ('linux-seal', 'linux-draft', 'linux-public'), 'unexpected context')
    src, expected = content()
    state = baseline()
    print('Channels:', state)
    print('Packages:', json.dumps(expected, sort_keys=True))
    if phase != 'linux-seal':
        require(os.environ['BASELINE'] == state, 'existing channel changed')
        rid = os.environ['RELEASE_ID']
        require(re.fullmatch('[1-9][0-9]{0,18}', rid), 'invalid release ID')
        if phase == 'linux-draft':
            received = json.loads(os.environ['SNAPSHOT'])
        else:
            public = get('releases/tags/' + c.TAG)
            received = record(public)
            ref = get('git/ref/tags/' + c.TAG)['object']
            require(ref['type'] == 'commit' and ref['sha'] == SOURCE, 'public tag moved')
        require(str(received['id']) == rid, 'draft or release replaced')
        receipt = verify(src, received, expected, phase == 'linux-draft')
        if phase == 'linux-public':
            import subprocess
            from urllib.parse import quote
            # Use the same public download URLs as a user without a GitHub account.
            # The authenticated release-event gate checks the asset IDs separately.
            with tempfile.TemporaryDirectory() as downloads:
                for name, (size, digest) in expected.items():
                    file = Path(downloads)/name
                    url = f'https://github.com/{c.REPO}/releases/download/{c.TAG}/' + quote(name, safe='')
                    subprocess.run(['curl', '-q', '-fsSL', '--proto', '=https', '--proto-redir', '=https',
                                    '--connect-timeout', '15', '--max-time', '180', '--max-filesize', str(size),
                                    '--retry', '2', '--retry-all-errors', '-o', str(file), url],
                                   env={'PATH': os.environ['PATH'], 'HOME': downloads}, check=True, timeout=560)
                    with file.open('rb') as f:
                        require(file.stat().st_size == size and
                                'sha256:' + hashlib.file_digest(f, 'sha256').hexdigest() == digest,
                                'anonymous download mismatch: ' + name)
                    print('Public download verified', name, flush=True)
            require(receipt == os.environ['RECEIPT'], 'draft changed before publication')
        print('Receipt:', receipt)
    print('PASS', phase, SOURCE, TREE, BUILD, PREP)


if __name__ == '__main__':
    main()
