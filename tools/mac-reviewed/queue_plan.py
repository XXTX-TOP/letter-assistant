#!/usr/bin/env python3
"""Read-only queue triage. A suggestion never creates or satisfies a PR check."""
import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path
import re
import subprocess
import sys

from runner_route import POOL_NAMES, REPO, probe, pick

ISOLATED = {'self-hosted', 'macos', 'arm64', 'letter-mac-arm64-isolated'}
JOB_BASE = f'https://github.com/{REPO}/actions/runs/'
JOB_URL = re.compile(re.escape(JOB_BASE) + r'[1-9][0-9]*/job/[1-9][0-9]*')
MAC_NAMES = set().union(*POOL_NAMES.values())
DEEPIN = re.compile(r'letter-deepin-arm64(?:-compile-[2-5])?')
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
    """Same display name and later start do not establish a replacement run."""
    groups = defaultdict(list)
    for check in pr.get('statusCheckRollup') or []:
        rows = groups[checkkey(check)]
        if check not in rows:
            rows.append(check)
    checks = []
    for (flow, job), rows in groups.items():
        if len(rows) == 1:
            checks.append(rows[0])
            continue
        siblings = [dict(state=checkstate(c), url=c.get('detailsUrl')) for c in rows]
        # Show identical outcomes once, but do not assume ambiguous ordering
        # establishes a replacement check or authorization to submit another one.
        distinct = {item['state'] for item in siblings}
        times = {c.get('startedAt') or c.get('createdAt') for c in rows}
        ordered = bool(all(times) and len(times) == len(rows))
        state = siblings[0]['state'] if len(distinct) == 1 else 'AMBIGUOUS'
        checks.append(dict(workflowName=flow, name=job, status=state, siblings=siblings,
                           unordered=not ordered))
    return checks


def job_index(rows):
    """Optional saved Actions metadata. Never use it to grant execution rights."""
    if not isinstance(rows, (list, tuple)):
        raise ValueError('expected job array')
    index = {}
    for row in rows:
        if not isinstance(row, dict) or any(type(row.get(k)) is not int or row[k] <= 0
                                            for k in ('id', 'run_id')):
            raise ValueError('invalid job identity')
        name, labels = row.get('name'), row.get('labels')
        if (not isinstance(name, str) or not name.strip() or not isinstance(labels, list)
                or not labels or any(not isinstance(x, str) or not x.strip() for x in labels)):
            raise ValueError('invalid job metadata')
        url = f"{JOB_BASE}{row['run_id']}/job/{row['id']}"
        value = (name, frozenset(x.casefold() for x in labels))
        if index.setdefault(url, value) != value:
            raise ValueError('conflicting job metadata')
    return {(url, name): labels for url, (name, labels) in index.items()}


def queued_jobs(prs, index):
    """Report physical jobs separately from PR display groups and missing IDs."""
    groups, jobs = defaultdict(list), {}
    raw = missing = 0
    for pr in prs:
        for check in pr.get('statusCheckRollup') or []:
            if checkstate(check) != 'QUEUED':
                continue
            raw += 1
            group = (pr['number'], pr['headRefOid'], *checkkey(check))
            url, name = check.get('detailsUrl'), checkkey(check)[1]
            groups[group].append(index.get((url, name), frozenset()))
            if not isinstance(url, str) or not JOB_URL.fullmatch(url):
                missing += 1
                continue
            if jobs.setdefault(url, name) != name:
                raise ValueError('conflicting check name for job')
    labels = [index.get(key) for key in jobs.items()]
    isolated = sum(bool(x and ISOLATED <= x) for x in labels)
    unknown = labels.count(None)
    confirmed = sum(all(ISOLATED <= x for x in group) for group in groups.values())
    return dict(rows=raw, groups=len(groups), verified_isolated_groups=confirmed,
                unique_jobs=len(jobs), missing_id=missing,
                verified_isolated=isolated, verified_other=len(jobs) - isolated - unknown,
                unverified=unknown + missing)


def inventory(rows, probe_ok):
    """Registration and label availability only, never a VM isolation attestation."""
    unknown = dict(status='unknown')
    if not probe_ok or not isinstance(rows, list):
        return unknown
    seen, offline, online = set(), [], {}
    for row in rows:
        if not isinstance(row, dict):
            return unknown
        name, labels = row.get('name'), row.get('labels')
        if (not isinstance(name, str) or not name.strip() or name in seen
                or row.get('status') not in ('online', 'offline') or type(row.get('busy')) is not bool
                or not isinstance(labels, list)):
            return unknown
        names = [x.get('name') if isinstance(x, dict) else x for x in labels]
        if any(not isinstance(x, str) or not x.strip() for x in names):
            return unknown
        seen.add(name)
        if row['status'] == 'offline':
            offline.append(name)
        else:
            online[name] = {x.casefold() for x in names}
    return dict(status='known', registered=len(rows), online=len(online), offline=sorted(offline),
                busy=sum(row['busy'] for row in rows if row['name'] in online),
                mac_online=len(MAC_NAMES.intersection(online)),
                deepin_online=sum(bool(DEEPIN.fullmatch(k)) for k in online),
                isolated_label_online=sum(ISOLATED <= x for x in online.values()))


def queue(prs, runners, probe_ok, reviewed_heads=frozenset(), existing_keys=frozenset(),
          optional_checks=frozenset(), job_evidence=()):
    index = job_index(job_evidence)
    machines = inventory(runners, probe_ok)
    raw = Counter(checkstate(c) for p in prs for c in p.get('statusCheckRollup') or [])
    heads = {p['headRefName']: p['number'] for p in prs if not p['isCrossRepository']}
    sha_count = Counter(pr['headRefOid'] for pr in prs)
    summary, candidates, attention, ready, hosted, waiting = [], [], [], [], [], []
    pools = {pool: pick(runners, pool, 'arm64', True, machines['status'] == 'known')
             for pool in ('check', 'build')}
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
        if (states['SUCCESS'] and not blocked and not any(c.get('unordered') for c in checks)
                and trusted_source and not pr['isDraft']
                and pr.get('reviewDecision') not in ('CHANGES_REQUESTED','REVIEW_REQUIRED')
                and pr.get('mergeable') == 'MERGEABLE' and pr.get('mergeStateStatus') == 'CLEAN'
                and base == 'main' and row['depends_on'] is None
                and len(pr.get('statusCheckRollup') or []) < 100):
            ready.append(dict(row, action='review_required_branch_protection_and_merge_approval'))
        for check in checks:
            state = checkstate(check)
            flow, job = checkkey(check)
            key = '|'.join((sha, flow, job))
            entry = dict(pr=n, head=sha, base=base, depends_on=row['depends_on'], key=key, workflow=flow,
                         job=job, state=state, url=check.get('detailsUrl'))
            if 'siblings' in check:
                entry['siblings'] = check['siblings']
            if state in BAD or state in ('UNKNOWN', 'AMBIGUOUS'):
                attention.append(dict(entry, reason='inspect_actual_job_steps_before_retry'))
                continue
            if state not in ACTIVE or state == 'IN_PROGRESS' or key in existing_keys:
                continue
            urls = [x['url'] for x in entry['siblings']] if 'siblings' in entry else [entry['url']]
            required = [index.get((url, job)) for url in urls]
            if all(labels and ISOLATED <= labels for labels in required):
                waiting.append(dict(entry, reason='requires_isolated_mac', route='hold'))
                continue
            if len(urls) > 1:
                waiting.append(dict(entry, reason='inspect_duplicate_jobs', route='hold'))
                continue
            labels = required[0]
            if labels and 'self-hosted' in labels:
                waiting.append(dict(entry, reason='already_queued_self_hosted', route='hold'))
                continue
            if entry['url'] and not labels:
                waiting.append(dict(entry, reason='verify_runner_labels', route='hold'))
                continue
            if labels:
                # Even a verified hosted job is never transferable to the user's Mac.
                if not INTEL.search(job) and (ARM.search(job) or any('macos' in x for x in labels)):
                    waiting.append(dict(entry, reason='inspect_arm_route', route='hold'))
                else:
                    hosted.append(dict(entry, reason='no_local_lane'))
                continue
            if INTEL.search(job) or not (ARM.search(job) and (MAC_FLOW.search(flow)
                                                            or 'macos-' in job.lower())):
                waiting.append(dict(entry, reason='verify_runner_labels', route='hold'))
                continue
            if flow not in NATIVE or job not in ('native (macos-26, arm64)', 'native (macos-15, arm64)', 'native (letter-mac-pool-build, arm64)'):
                waiting.append(dict(entry, reason='hold_until_local_review', route='hold'))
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
                inventory=machines, queued_jobs=queued_jobs(prs, index), observed_states=dict(raw),
                proposed_next=proposed, backlog=candidates, hosted=hosted, waiting_for_runner=waiting,
                failed_or_cancelled=attention,
                merge_review_candidates=ready)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--summary', action='store_true')
    cli.add_argument('--job-evidence', type=Path, help='saved Actions jobs JSON array, read only')
    args = cli.parse_args()
    try:
        fields = ('number,author,isDraft,reviewDecision,mergeable,mergeStateStatus,headRefOid,'
                  'headRefName,baseRefName,isCrossRepository,statusCheckRollup')
        data = subprocess.run(['gh','pr','list','--repo',REPO,'--state','open','--limit','100',
                               '--json',fields], capture_output=True, text=True, timeout=35, check=True)
        prs = json.loads(data.stdout)
        if not isinstance(prs, list) or len(prs) >= 100:
            raise ValueError('PR list truncated/invalid')
        evidence = json.loads(args.job_evidence.read_text(encoding='utf-8')) if args.job_evidence else []
        report = queue(prs, *probe(), job_evidence=evidence)
        if args.summary:
            report = {k: len(v) if isinstance(v, list) else v for k, v in report.items()}
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError, AttributeError) as e:
        print(json.dumps(dict(error=type(e).__name__, action='hold')), file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
