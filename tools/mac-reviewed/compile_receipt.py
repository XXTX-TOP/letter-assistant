#!/usr/bin/env python3
"""Read one completed reviewed build batch. No retries, dispatch, status writes or checkout."""
import argparse
from functools import lru_cache
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).resolve().parent))
from runner_route import REPO, POOL_NAMES

BRANCH = 'codex/selfhost-mac-arm64-smoke-1224'
WORKFLOW = '.github/workflows/reviewed-apple-check.yml'
POOL = 'letter-mac-pool-build'
LABELS = ['self-hosted', 'macOS', 'ARM64', POOL]
STEP = 'Verify pinned inputs and run the isolated synthetic case'


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def manifest(sha):
    """Only read the operator-supplied controller commit and its immutable input list."""
    require(re.fullmatch('[a-f0-9]{40}', sha), 'full reviewed controller SHA required')

    def blob(path):
        return subprocess.check_output(['git', '--no-lazy-fetch', 'show', sha + ':' + path],
                                       cwd=Path(__file__).resolve().parents[2], timeout=15)

    workflow = blob(WORKFLOW).decode()
    for filename in ('lock.json', 'proof.py'):
        raw = blob('tools/mac-reviewed/' + filename)
        pin = f'{hashlib.sha256(raw).hexdigest()} {len(raw)} {filename}'
        require(workflow.splitlines().count('          ' + pin) == 1, 'controller resource pin mismatch')
        if filename == 'lock.json':
            lock = json.loads(raw)
    cases = re.findall(r'(?m)^          - target: (compile[a-z0-9]+)$', workflow)
    require(0 < len(cases) == len(set(cases)) == workflow.count('- target: ') <= 10,
            'expected one compiler-only matrix')
    expected = {}
    for case in cases:
        records = lock[case]
        heads = {item[0] for item in records.values()}
        require(len(heads) == 1 and re.fullmatch('[0-9a-f]{40}', next(iter(heads)))
                and 'packaging/swift_build.py' in records and 'packaging/main.swift' in records,
                'incomplete or mixed source set')
        expected[case] = (heads.pop(), len(records))
    return expected


def proof(case, job, inputs, raw):
    """Record only successful compiler steps, never raw logs, filenames or secrets."""
    runner = job['runner_name']
    require(runner in POOL_NAMES['build'] and sorted(job['labels']) == sorted(LABELS),
            'wrong runner or pool')
    require(job['status'] == 'completed' and job['conclusion'] == 'success'
            and [s['name'] for s in job['steps'] if s['conclusion'] == 'success'].count(STEP) == 1
            and all(s['conclusion'] == 'success' for s in job['steps']), 'incomplete build')
    head, count = inputs
    lines = [line.split('Z ', 1)[1] for line in raw.splitlines()
             if re.match(r'^\d{4}-\d\d-\d\dT[\d:.]+Z ', line)]
    versions = [s[4:] for s in lines if re.fullmatch(r'SDK \d+(?:\.\d+){1,2}', s)]
    require(len(versions) == 1 and int(versions[0].split('.')[0]) >= 26, 'unknown SDK')
    require([s for s in lines if s.startswith('Exact compiler input ')] ==
            ['Exact compiler input ' + head], 'source SHA mismatch')
    evidence = [f'Confirmed {POOL}, {case} on {runner}', 'proof.py: OK', 'lock.json: OK',
                'Exact compiler input ' + head, f'PASS {count} SHA256 checks',
                'PASS isolation', 'PASS ARM64', 'PASS SDK', 'SDK ' + versions[0],
                'PASS ' + case, 'PASS application architecture', 'PASS repeat from isolated cache',
                'PASS relinked architecture']
    if case in ('compilemain', 'compiletextkit'):
        evidence.extend(['PASS SQLite linkage one', 'PASS SQLite linkage two'])
    evidence.append(f'PASS fresh link and {count-1} object cache hit (no install)')
    cursor = -1
    for marker in evidence:
        require(lines.count(marker) == 1 and lines.index(marker) > cursor, 'missing or unordered: ' + marker)
        cursor = lines.index(marker)
    return dict(case=case, source=head, runner=runner, job=job['id'], sdk=versions[0],
                verified_files=count, cached_objects=count-1, start=job['started_at'],
                finish=job['completed_at'], installation='not_tested')


def collect(sha, run_id, expected, read):
    require(type(run_id) is int and run_id > 0, 'bad run ID')
    run = json.loads(read(f'runs/{run_id}'))
    owner = REPO.split('/')[0]
    require(run['id'] == run_id and run['repository']['full_name'] == REPO
            and run['actor']['login'] == run['triggering_actor']['login'] == owner
            and run['head_sha'] == sha and run['head_branch'] == BRANCH and run['path'] == WORKFLOW
            and run['run_attempt'] == 1 and run['event'] == 'push'
            and run['status'] == 'completed' and run['conclusion'] == 'success',
            'unverified run or result')
    data = json.loads(read(f'runs/{run_id}/attempts/1/jobs?per_page=100'))
    jobs = data['jobs']
    require(data['total_count'] == len(jobs) == len(expected) == len({j['id'] for j in jobs})
            and {j['name'] for j in jobs} == {'ARM64 · ' + n for n in expected},
            'missing or unexpected build jobs')
    results = []
    for job in jobs:
        require(job['head_sha'] == sha and job['run_id'] == run_id
                and type(job['id']) is int and job['id'] > 0, 'job ownership mismatch')
        case = job['name'].split(' · ')[1]
        results.append(proof(case, job, expected[case], read(f"jobs/{job['id']}/logs")))
    return dict(scope='reviewed-arm64-compile-only', controller=sha, run=run_id, jobs=results)


@lru_cache(maxsize=1)
def log_options():
    # New gh releases reject raw control sequences even when stdout is a
    # pipe. Only capture them in memory. Never send job output to a terminal.
    help_text = subprocess.check_output(['gh', 'api', '--help'], timeout=10, text=True)
    return ('--allow-escape-sequences',) if '--allow-escape-sequences' in help_text else ()


def fetch(api_path):
    args = ['gh', 'api', '--method', 'GET']
    if re.fullmatch(r'jobs/[1-9][0-9]*/logs', api_path):
        args.extend(log_options())
    args.append(f'repos/{REPO}/actions/{api_path}')
    return subprocess.check_output(args, timeout=40, text=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('controller')
    parser.add_argument('run', type=int)
    args = parser.parse_args()
    try:
        print(json.dumps(collect(args.controller, args.run, manifest(args.controller), fetch), indent=2))
    except (KeyError, TypeError, ValueError, OSError, subprocess.SubprocessError) as exc:
        raise SystemExit('HOLD: incomplete compile evidence: ' + str(exc)) from exc
