#!/usr/bin/env python3
"""Read-only route planner. Never a trust boundary and never dispatches a workflow."""
import argparse, json, subprocess, sys

REPO = 'XXTX-TOP/letter-assistant'
POOL_NAMES = {'check': {'letter-mac-arm64', *(f'letter-mac-arm64-compile-{n}' for n in range(2,6))}, 'build': {f'letter-mac-arm64-compile-{n}' for n in range(6,11)}}

def pick(rows, pool, arch, reviewed, probe_ok=True):
    if pool not in POOL_NAMES or arch not in ('arm64','x86_64') or type(reviewed) is not bool:
        raise ValueError('invalid routing options')
    hosted = ['macos-15-intel'] if arch == 'x86_64' else ['macos-26']
    def report(route, reason, labels, online=0, idle=0):
        return {'route':route,'reason':reason,'runs_on':labels,'pool':pool,'arch':arch,'online':online,'idle':idle}
    if arch == 'x86_64': return report('hosted','intel_architecture',hosted)
    if not reviewed: return report('hosted','unreviewed_or_external',hosted)
    if not probe_ok or not isinstance(rows,list): return report('hold','runner_status_unknown',[])
    required = {'self-hosted','macos','arm64', 'letter-mac-pool-'+pool}
    seen=set(); online=[]
    for r in rows:
        if not isinstance(r,dict) or not isinstance(r.get('name'),str): return report('hold','runner_status_invalid',[])
        name=r['name']
        if not name.strip(): return report('hold','runner_status_invalid',[])
        if name in seen: return report('hold','duplicate_runner_record',[])
        seen.add(name)
        if name not in POOL_NAMES[pool]: continue
        if r.get('status') not in ('online','offline') or type(r.get('busy')) is not bool or not isinstance(r.get('labels'),list): return report('hold','runner_status_invalid',[])
        labels={x['name'].lower() if isinstance(x,dict) and isinstance(x.get('name'),str) else x.lower() if isinstance(x,str) else '' for x in r['labels']}
        if any(not label.strip() for label in labels): return report('hold','runner_status_invalid',[])
        if required.issubset(labels) and r['status']=='online': online.append(r)
    if not online: return report('hosted','no_matching_online_runner',hosted)
    idle=sum(not r['busy'] for r in online)
    return report('self_hosted','matching_idle_runner' if idle else 'matching_runners_busy_queue_locally',['self-hosted','macOS','ARM64','letter-mac-pool-'+pool],len(online),idle)

def probe():
    try:
        p=subprocess.run(['gh','api','--paginate','--slurp',f'repos/{REPO}/actions/runners?per_page=100'],capture_output=True,text=True,timeout=25,check=True)
        pages=json.loads(p.stdout)
        if not isinstance(pages,list) or not pages or any(not isinstance(x,dict) or not isinstance(x.get('runners'),list) for x in pages): return [],False
        rows=[r for x in pages for r in x['runners']]
        count=pages[0].get('total_count')
        if type(count) is not int or count!=len(rows) or any(type(x.get('total_count')) is not int or x['total_count'] != count for x in pages): return [],False
        return rows,True
    except (OSError, subprocess.SubprocessError,ValueError,TypeError): return [],False

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--pool',choices=['check','build'],required=True)
    p.add_argument('--arch',choices=['arm64','x86_64'],default='arm64')
    p.add_argument('--owner-reviewed',action='store_true',help='trusted controller asserts a fixed, separately reviewed commit; never from PR metadata')
    args=p.parse_args()
    rows,ok=probe() if args.owner_reviewed and args.arch=='arm64' else ([],True)
    result=pick(rows,args.pool,args.arch,args.owner_reviewed,ok)
    print(json.dumps(result,ensure_ascii=False))
    return 2 if result['route']=='hold' else 0

if __name__=='__main__': sys.exit(main())
