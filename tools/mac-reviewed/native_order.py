#!/usr/bin/env python3
"""One-shot trusted operator command for an already reviewed integration SHA.

Read-only by default. Does not create refs, modify runners, retry, merge or publish.
Run from the reviewed controller checkout only, never from candidate or PR code.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

from runner_route import REPO, pick, probe

REF = 'codex/integrate-105-112-1226'
BASE = '6b7a9b9f7a7406e593eb94d502ccb9ee460e00d0'
MANIFEST = 'd75036cee46acca6b463c3672be91e977c44093740ab1fc3a32f415c3923d637'
WORKFLOWS = {
    'language': 'aa6e47635a727e9927cf0596d69d2c3185163fccd8bc753148216b451b29c197',
    'speech': '93670a9130030aa24870d0ee1e0c411fd61870ea351b0c45ad82baa5efdd33b3',
}


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def call(*command):
    return subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          check=True, timeout=45).stdout


def repository(path):
    return json.loads(call('gh', 'api', 'repos/' + REPO + path))


def source(sha, path):
    return call('git', 'cat-file', 'blob', sha + ':' + path)


def validate(case, sha):
    require(case in WORKFLOWS and re.fullmatch('[0-9a-f]{40}', sha), 'invalid target')
    # Never import the candidate, resolve a tag, materialise its tree or execute its hooks.
    call('git', 'merge-base', '--is-ancestor', BASE, sha)
    filename = 'native-' + case + '.yml'
    wf = source(sha, '.github/workflows/' + filename)
    require(hashlib.sha256(wf).hexdigest() == WORKFLOWS[case], 'workflow changed; review again')
    manifest = Path(__file__).with_name('native.json').read_bytes()
    require(hashlib.sha256(manifest).hexdigest() == MANIFEST, 'reviewed manifest changed')
    items = json.loads(manifest)['app' + case]
    for name, (_, size, digest) in items.items():
        data = source(sha, name)
        require(len(data) == size and hashlib.sha256(data).hexdigest() == digest,
                'source changed; review again: ' + name)
    return filename


def existing(filename, sha):
    # Any prior run (including cancellation or failure) must be reviewed, never recreated.
    data = repository(f'/actions/workflows/{filename}/runs?head_sha={sha}&per_page=100')
    rows = data['workflow_runs']
    require(isinstance(rows, list) and type(data['total_count']) is int
            and data['total_count'] == len(rows), 'incomplete run list')
    for row in rows:
        require(row['head_sha'] == sha and row['path'] == '.github/workflows/' + filename
                and type(row['id']) is int and row['id'] > 0, 'ambiguous run ownership')
    return [{'id': r['id'], 'state': r.get('conclusion') or r['status']} for r in rows]


def preflight(case, sha):
    filename = validate(case, sha)
    head = repository('/git/ref/heads/' + REF)
    require(head['ref'] == 'refs/heads/' + REF and head['object']['type'] == 'commit'
            and head['object']['sha'] == sha, 'integration branch moved')
    runs = existing(filename, sha)
    report = dict(workflow=filename, branch=REF, sha=sha, previous=runs)
    if runs:
        return dict(report, decision='keep_existing')
    rows, ok = probe()
    route = pick(rows, 'build', 'arm64', True, ok)
    return dict(report, decision=route['route'], reason=route['reason'], online=route['online'],
                idle=route['idle'], labels=route['runs_on'])


def submit(plan):
    if plan['decision'] == 'keep_existing':
        return plan
    require(plan['decision'] == 'self_hosted', 'only a verified local Mac can run ARM64')
    who = json.loads(call('gh', 'api', 'user'))
    require(who['login'] == 'XXTX-TOP' and who['id'] == 69441812, 'not the reviewed operator')
    sha, filename = plan['sha'], plan['workflow']
    # Share the reservation across worktrees. Retain it on timeout as the request may have reached GitHub.
    root = Path(call('git', 'rev-parse', '--path-format=absolute', '--git-common-dir').decode().strip())
    directory = root / 'letter-reviewed-orders'
    directory.mkdir(mode=0o700, exist_ok=True)
    require(not directory.is_symlink(), 'unexpected reservation directory')
    fresh = preflight(filename[7:-4], sha)
    if fresh['decision'] == 'keep_existing':
        return fresh
    require(fresh['decision'] == 'self_hosted' and fresh['decision'] == plan['decision'], 'route changed; inspect the latest inventory')
    with (directory / (sha + '-' + filename + '.json')).open('x', encoding='utf-8') as stream:
        json.dump(fresh, stream)
    result = call('gh', 'workflow', 'run', filename, '--repo', REPO, '--ref', REF,
                  '-f', 'arm64_route=self-hosted',
                  '-f', 'reviewed_sha=' + sha)
    url = re.search(rb'https://github[.]com/XXTX-TOP/letter-assistant/actions/runs/[0-9]+', result)
    return dict(fresh, submitted=True, run_url=url[0].decode() if url else None)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('case', choices=list(WORKFLOWS))
    cli.add_argument('sha', help='Exact commit independently reviewed by the owner')
    cli.add_argument('--submit', action='store_true')
    args = cli.parse_args()
    try:
        result = preflight(args.case, args.sha)
        if args.submit:
            result = submit(result)
        print(json.dumps(result))
        return 2 if result['decision'] == 'hold' else 0
    except (OSError, KeyError, ValueError, TypeError, subprocess.SubprocessError) as failure:
        # Never echo credentials, subprocess arguments, remote error bodies or local paths.
        reason = str(failure) if type(failure) is ValueError else type(failure).__name__
        print(json.dumps(dict(decision='hold', reason=reason)), file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
