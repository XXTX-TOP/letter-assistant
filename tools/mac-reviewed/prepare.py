#!/usr/bin/env python3
"""Materialise one reviewed batch on the controller, never in PR context.

No dispatch, secret export or code checkout. Select only named cases from the
reviewed lock. The offline worker verifies every byte before running a case.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

HERE = Path(__file__).resolve().parent
if __name__ == '__main__':
    sys.path.insert(0, str(HERE))
from runner_route import pick, probe

ROOT = HERE.parents[1]
JOB = ROOT / '.github/workflows/reviewed-apple-check.yml'
REF = 'refs/heads/codex/selfhost-mac-arm64-smoke-1224'
START = '          # reviewed matrix begins\n'
END = '          # reviewed matrix ends\n'


def batch(cases, lock, inventory):
    rows, ok = inventory
    plan = []
    if not cases or len(cases) > 10 or len(set(cases)) != len(cases):
        raise ValueError('provide one through ten different reviewed cases')
    seen = set()
    for case in cases:
        if not re.fullmatch('[a-z][a-z0-9]{0,30}', case) or not lock.get(case):
            raise ValueError('unknown approved case')
        pool = 'build' if case.startswith('compile') else 'check'
        info = pick(rows, pool, 'arm64', True, ok)
        if info['route'] != 'self_hosted':
            raise ValueError('no verified capacity report: ' + info['reason'])
        # No runner label comes from the REST result or from a PR.
        label = 'letter-mac-pool-' + pool
        labels = ['self-hosted', 'macOS', 'ARM64', label]
        if labels != info['runs_on']:
            raise ValueError('unexpected label set')
        family = re.sub('[0-9]+$', '', case)
        if pool == 'build' or case in ('palette', 'policytextkit', 'timingreceipt', 'parityguard'):
            sources = {item[0] for item in lock[case].values()}
            if len(sources) != 1 or not re.fullmatch('[a-f0-9]{40}', next(iter(sources))):
                raise ValueError('mixed or missing compiler commit')
        if pool == 'build':
            # A different case suffix is not a reason to compile the same files twice.
            family = 'compile'
        key = (family, tuple(sorted(
            (path, item[2]) for path, item in lock[case].items())))
        if key in seen:
            raise ValueError('two cases would repeat identical inputs')
        seen.add(key)
        plan.append((case, label, labels, info['reason']))
    return plan


def render(source, parent, plan, resources):
    if (not re.fullmatch('[0-9a-f]{40}', parent) or source.count(START) != 1
            or source.count(END) != 1 or 'github.ref == ' + repr(REF) not in source
            or 'github.run_attempt == \'1\'' not in source):
        raise ValueError('unrecognised reviewed workflow')
    if not plan or len(plan)>10:
        raise ValueError('empty or oversize batch')
    for case, lane, labels, _ in plan:
        pool = 'build' if case.startswith('compile') else 'check'
        if (not re.fullmatch('[a-z][a-z0-9]{0,30}', case) or lane != 'letter-mac-pool-' + pool
                or labels != ['self-hosted','macOS','ARM64',lane]):
            raise ValueError('Mac ARM64 requires an approved local pool')
    before, region = source.split(START)
    _, after = region.split(END)
    matrix = ''.join('          - target: ' + case + '\n            pool: ' + label
                     + "\n            labels: '" + json.dumps(labels, separators=(',', ':'))
                     + "'\n" for case, label, labels, _ in plan)
    updated, n = re.subn("github.event.before == '[0-9a-f]{40}'",
                         "github.event.before == '" + parent + "'",
                         before + START + matrix + END + after)
    if n != 1:
        raise ValueError('missing one-shot parent')
    for name in ('lock.json', 'proof.py'):
        data = resources[name]
        if not 0 < len(data) <= 131072:
            raise ValueError('resource exceeds worker limits')
        line = '          ' + hashlib.sha256(data).hexdigest() + ' ' + str(len(data)) + ' ' + name
        updated, n = re.subn(r'(?m)^          [0-9a-f]{64} [0-9]+ ' + re.escape(name) + '$', line, updated)
        if n != 1:
            raise ValueError('missing resource pin')
    return updated


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cases', nargs='+')
    parser.add_argument('--write', action='store_true', help='prepare a diff only')
    args = parser.parse_args()
    parent = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    resources = {f: (HERE / f).read_bytes() for f in ('lock.json', 'proof.py')}
    plan = batch(args.cases, json.loads(resources['lock.json']), probe())
    doc = render(JOB.read_text(), parent, plan, resources)
    print(json.dumps({'parent': parent, 'plan': plan}, indent=2))
    if args.write:
        JOB.write_text(doc)


if __name__ == '__main__':
    main()
