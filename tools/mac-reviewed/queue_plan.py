#!/usr/bin/env python3
"""Read-only queue triage. A suggestion never creates or satisfies a PR check."""
import argparse
from collections import Counter
import json
import re
import subprocess
import sys

from runner_route import REPO, probe, pick

ACTIVE = {'QUEUED', 'PENDING', 'WAITING', 'IN_PROGRESS', 'REQUESTED', 'EXPECTED'}
BAD = {'FAILURE', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STALE', 'STARTUP_FAILURE', 'ERROR'}
NATIVE = {'macOS native language review proof', 'macOS native speech tool proof'}
MAC_FLOW = re.compile('macos|apple|swift|pdfkit|spotlight|ofd|paragraph|kimi|deepseek', re.I)
ARM = re.compile(r'\barm64\b|darwin-arm64|macos-(?:15|26|latest)\b', re.I)
INTEL = re.compile('x86_64|amd64|macos-15-intel', re.I)


def checkstate(c):
    return (c.get('conclusion') or c.get('status') or c.get('state') or 'UNKNOWN').upper()


def checkkey(c):
    return (c.get('workflowName') or '', c.get('name') or c.get('context') or '')


def current_checks(pr):
    """Don't let a same-name success erase a running, failed or ambiguous sibling."""
    latest = {}
    for check in pr.get('statusCheckRollup') or []:
        group = checkkey(check)
        before = latest.get(group)
        if before is None:
            latest[group] = check
            continue
        # Without a unique ordering, neither the display URL nor a successful
        # conclusion is proof that a previous failure has been superseded.
        a = before.get('startedAt') or before.get('createdAt')
        b = check.get('startedAt') or check.get('createdAt')
        if before == check:
            continue
        if (not a or not b or a == b or checkstate(before) == 'AMBIGUOUS' or
                'IN_PROGRESS' in (checkstate(before), checkstate(check))):
            latest[group] = dict(workflowName=group[0], name=group[1], status='AMBIGUOUS')
        elif b > a:
            latest[group] = check
    return list(latest.values())


def queue(prs, runners, probe_ok, reviewed_heads=frozenset(), existing_keys=frozenset(),
          optional_checks=frozenset()):
    heads = {p['headRefName']: p['number'] for p in prs if not p['isCrossRepository']}
    sha_count = Counter(pr['headRefOid'] for pr in prs)
    summary, candidates, attention, ready, hosted = [], [], [], [], []
    pools = {pool: pick(runners, pool, 'arm64', True, probe_ok) for pool in ('check', 'build')}
    for pr in prs:
        sha, n, base = pr['headRefOid'], pr['number'], pr['baseRefName']
        checks = current_checks(pr)
        states = Counter(checkstate(c) for c in checks)
        blocked = [c for c in checks if checkstate(c) != 'SUCCESS' and not
                   (checkstate(c) == 'SKIPPED' and checkkey(c) in optional_checks)]
        row = dict(pr=n, head=sha, base=base, depends_on=heads.get(base), draft=pr['isDraft'],
                   checks=dict(states), merge_state=pr.get('mergeStateStatus'))
        summary.append(row)
        trusted_source = (pr['isCrossRepository'] is False
                          and (pr.get('author') or {}).get('login') == 'XXTX-TOP'
                          and bool(re.fullmatch('[a-f0-9]{40}', sha)))
        if (states['SUCCESS'] and not blocked and trusted_source and not pr['isDraft']
                and pr.get('reviewDecision') not in ('CHANGES_REQUESTED','REVIEW_REQUIRED')
                and pr.get('mergeable') == 'MERGEABLE' and pr.get('mergeStateStatus') == 'CLEAN'
                and base == 'main' and row['depends_on'] is None and len(checks) < 100):
            ready.append(dict(row, action='review_required_branch_protection_and_merge_approval'))
        for check in checks:
            state = checkstate(check)
            flow, job = checkkey(check)
            key = '|'.join((sha, flow, job))
            entry = dict(pr=n, head=sha, base=base, depends_on=row['depends_on'], key=key, workflow=flow,
                         job=job, state=state, url=check.get('detailsUrl'))
            if state in BAD or state in ('UNKNOWN', 'AMBIGUOUS'):
                attention.append(dict(entry, reason='inspect_actual_job_steps_before_retry'))
                continue
            if state not in ACTIVE or state == 'IN_PROGRESS' or key in existing_keys:
                continue
            if INTEL.search(job) or not (ARM.search(job) and (MAC_FLOW.search(flow)
                                                            or 'macos-' in job.lower())):
                hosted.append(dict(entry, reason='no_local_lane'))
                continue
            if flow not in NATIVE or job not in ('native (macos-26, arm64)', 'native (macos-15, arm64)', 'native (letter-mac-pool-build, arm64)'):
                attention.append(dict(entry, reason='hold_until_local_review', route='hold'))
                continue
            trusted = (trusted_source and sha in reviewed_heads and sha_count[sha] == 1
                       and state == 'QUEUED' and pr.get('mergeable') == 'MERGEABLE')
            # This suggests review of a fixed, headless fixture. Direct checks
            # of a complete native app use the separate build-only controller.
            pool = 'check'
            candidates.append(dict(entry, pool=pool,
                                   route=pools[pool]['route'] if trusted else 'review_required',
                                   reason='fixture_suggestion_only_not_a_pr_gate'))
    candidates.sort(key=lambda x: (x['route'] == 'review_required', x['base'] != 'main',
                                   x['depends_on'] is not None, x['pr'], x['workflow'], x['job']))
    slots = {p: v['idle'] for p, v in pools.items()}
    proposed = []
    seen = set(existing_keys)
    for item in candidates:
        if item['route'] == 'hold' or item['key'] in seen or slots[item['pool']] <= 0:
            continue
        slots[item['pool']] -= 1
        seen.add(item['key'])
        proposed.append(item)
    return dict(scope='read_only_plan_not_dispatch', pools=pools, open_prs=len(prs), summary=summary,
                proposed_next=proposed, backlog=candidates, hosted=hosted, failed_or_cancelled=attention,
                merge_review_candidates=ready)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--summary', action='store_true')
    args = cli.parse_args()
    try:
        fields = ('number,author,isDraft,reviewDecision,mergeable,mergeStateStatus,headRefOid,'
                  'headRefName,baseRefName,isCrossRepository,statusCheckRollup')
        data = subprocess.run(['gh','pr','list','--repo',REPO,'--state','open','--limit','100',
                               '--json',fields], capture_output=True, text=True, timeout=35, check=True)
        prs = json.loads(data.stdout)
        if not isinstance(prs, list) or len(prs) >= 100:
            raise ValueError('PR list truncated/invalid')
        report = queue(prs, *probe())
        if args.summary:
            report = {k: len(v) if isinstance(v, list) else v for k, v in report.items()}
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError, AttributeError) as e:
        print(json.dumps(dict(error=type(e).__name__, action='hold')), file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
