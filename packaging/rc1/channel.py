"""Read-only gate for one prerelease, executed only by the release job."""
import json
import os
from pathlib import Path
import subprocess as sp
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from check import FILES, require, sha

REPO = 'XXTX-TOP/letter-assistant'
TAG = 'v1.6.12-rc.1'
PARENT = '6395273e3b977de59711346b0f0fdcc8f549da34'


def git(*args):
    return sp.check_output(['git', *args], text=True).strip()


def api(route):
    return json.loads(sp.check_output(['gh', 'api', 'repos/' + REPO + '/' + route]))


def check_release(obj):
    require(obj['tag_name'] == TAG and obj['prerelease'] is True and obj['draft'] is False,
            'expected the published prerelease')


def validate(files):
    require(len(files) == len(FILES) and {a['name'] for a in files} == set(FILES), 'asset names')
    for asset in files:
        size, digest = FILES[asset['name']]
        require(asset['state'] == 'uploaded' and asset['size'] == size and
                asset['digest'] == 'sha256:' + digest, asset['name'])


def main():
    env = os.environ
    require(env['GITHUB_REPOSITORY'] == REPO and env['GITHUB_EVENT_NAME'] == 'release'
            and env['GITHUB_REF'] == 'refs/tags/' + TAG, 'wrong event')
    event = json.loads(Path(env['GITHUB_EVENT_PATH']).read_bytes())
    require(event['action'] == 'published' and event['repository']['full_name'] == REPO, 'wrong source')
    check_release(event['release'])
    head = git('rev-parse', 'HEAD')
    require(head == env['GITHUB_SHA'] == api('commits/' + TAG)['sha'], 'tag moved')
    require(git('show', '-s', '--format=%P', 'HEAD') == PARENT, 'base')
    changes = set(git('diff', '--name-only', PARENT, 'HEAD').splitlines())
    workflows = {'.github/workflows/' + f + '.yml' for f in ('cloud', 'platforms', 'windows')}
    require(workflows <= changes and all(p.startswith('packaging/rc1/') for p in changes - workflows),
            'unexpected changes')
    release = api('releases/tags/' + TAG)
    check_release(release)
    require(release['id'] == event['release']['id'], 'release replaced')
    tree = git('rev-parse', 'HEAD^{tree}')
    for record in ('RC-Source: ' + head, 'RC-Tree: ' + tree):
        require((release.get('body') or '').splitlines().count(record) == 1, 'source approval record')
    require(api('releases/latest')['id'] == 483132104, 'stable release changed')
    validate(release['assets'])
    out = Path(env['RUNNER_TEMP']) / 'rc1-verified'
    out.mkdir()
    for asset in release['assets']:
        data = sp.check_output(['gh', 'api', 'repos/' + REPO + '/releases/assets/' + str(int(asset['id'])),
                                '-H', 'Accept: application/octet-stream'])
        name = asset['name']
        require((len(data), sha(data)) == FILES[name], name)
        (out / name).write_bytes(data)
    print(json.dumps({'release':release['id'], 'tag':TAG, 'source':head, 'assets':len(FILES)}))


if __name__ == '__main__':
    main()
