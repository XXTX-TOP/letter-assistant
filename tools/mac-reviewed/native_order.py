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
from typing import NamedTuple

from runner_route import REPO, pick, probe

REF = 'codex/integrate-105-112-1226'
BASE = '6b7a9b9f7a7406e593eb94d502ccb9ee460e00d0'
MANIFEST = 'ca1bb6a4f7fc492ce99e130ef4c20fec6c17775ec6af58413ebaaa315cadf8d2'
WORKFLOWS = {
    'language': '6d19ca7d74718671bd804cb968f4601a070a6be5edaa1b66f11924bd1c8c30b2',
    'speech': '94f6e5e111b5f5a346eaa7743702244da807b71146a28b3d4c91d209ca13bde7',
}


class Profile(NamedTuple):
    branch: str
    base: str
    manifest: str
    digest: str
    workflows: dict


# Select only from operator-reviewed records. No ref, pin, file path or workflow
# is supplied by a candidate. Changes to the PR head require a separate review.
INTEGRATION = Profile(REF, BASE, 'native.json', MANIFEST, WORKFLOWS)
FUNCTION_SHA = 'f639ebd44c6f766a1cf22c908e4bc0314f02fac5'
FUNCTION = Profile(
    'codex/local-function-dispatch-1224', 'ddcece683a99bc0dc89be3441526afec73132280',
    'native46.json', '8d09dfa6b24b8af8069ccd393d7fab8338dd0fe9ca30b347cb2b98d4fff1414f',
    {
        'language': '9498c5c651369cc5fc32bc0ef590c9004d261fafc59bb4a382c3200e49563c22',
        'speech': 'c444c97611080ba9f6bc272172dcf959395499683b3dfa7b73bb181549f7dfa3',
    })


def profile(sha):
    return FUNCTION if sha == FUNCTION_SHA else INTEGRATION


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
    target = profile(sha)
    call('git', 'merge-base', '--is-ancestor', target.base, sha)
    filename = 'native-' + case + '.yml'
    wf = source(sha, '.github/workflows/' + filename)
    require(hashlib.sha256(wf).hexdigest() == target.workflows[case], 'workflow changed; review again')
    manifest = Path(__file__).with_name(target.manifest).read_bytes()
    require(hashlib.sha256(manifest).hexdigest() == target.digest, 'reviewed manifest changed')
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
    branch = profile(sha).branch
    head = repository('/git/ref/heads/' + branch)
    require(head['ref'] == 'refs/heads/' + branch and head['object']['type'] == 'commit'
            and head['object']['sha'] == sha, 'integration branch moved')
    runs = existing(filename, sha)
    report = dict(workflow=filename, branch=branch, sha=sha, previous=runs)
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
    target = profile(sha)
    require(plan['branch'] == target.branch and filename in {'native-' + k + '.yml' for k in target.workflows},
            'reviewed order target mismatch')
    # Share the reservation across worktrees. Retain it on timeout as the request may have reached GitHub.
    root = Path(call('git', 'rev-parse', '--path-format=absolute', '--git-common-dir').decode().strip())
    directory = root / 'letter-reviewed-orders'
    directory.mkdir(mode=0o700, exist_ok=True)
    require(not directory.is_symlink(), 'unexpected reservation directory')
    fresh = preflight(filename[7:-4], sha)
    if fresh['decision'] == 'keep_existing':
        return fresh
    require(all(fresh.get(k) == plan[k] for k in ('branch', 'sha', 'workflow')), 'reviewed order changed')
    require(fresh['decision'] == 'self_hosted' and fresh['decision'] == plan['decision'], 'route changed; inspect the latest inventory')
    with (directory / (sha + '-' + filename + '.json')).open('x', encoding='utf-8') as stream:
        json.dump(fresh, stream)
    result = call('gh', 'workflow', 'run', filename, '--repo', REPO, '--ref', target.branch,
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
