"""Frozen natural paragraph quality and exact old-output preservation.
Actual Python worker/policy and JS adapter; native projection mirrored here.
Hosted Swift separately checks identical projection, cues and ranking.
No model or user document is accessed."""
import hashlib,json,statistics,sys,time
from pathlib import Path
ROOT=Path(sys.argv[1]);sys.path.insert(0,str(ROOT))
from local_ai import completion as c
KEYS=['id','actual','hints','used','ranked','shortlist','fallback','default_correct','default_nonempty','default_negative_false','group_ok','top1','top3','repeat_violation']
old=[json.loads(x) for x in Path(sys.argv[2]).read_text().splitlines()]
assert len(old)==17714
h=hashlib.sha256()
for row in old:h.update((json.dumps([row[k] for k in KEYS],ensure_ascii=False,separators=(',',':'))+'\n').encode())
assert h.hexdigest()=='0ab8b1c732c91298991c56cd4036d81db1852ebfbb0a67184f5e93d93e55854c','old row output changed'
print('PASS 17714 previous output identities',h.hexdigest())
for name,digest in [('paragraph_natural100.jsonl','04a3a38a3ef7dbdb54e947b19972da6a8a2417c0a2bb06c8510585c7ce755fd1'),('paragraph_structural28.jsonl','847f60cc9310d845da52826b1368f285b912753aa2f1c27eaf1f2768eaf2b406')]:
    assert hashlib.sha256((ROOT/'tests'/name).read_bytes()).hexdigest()==digest
rows=[json.loads(x) for x in Path(sys.argv[3]).read_text().splitlines()]
ctxs=[json.loads(x) for x in Path(sys.argv[4]).read_text().splitlines()]
assert len(rows)==len(ctxs)==128 and len({r['id'] for r in rows})==128
data=c.catalog();grammar=c.composition_grammar();results=[]
for r,ctx in zip(rows,ctxs):
    assert r['id']==ctx['id']
    t=time.perf_counter_ns()
    actual=None;hints=[];used=[];ranked=[];short=[];fallback=[]
    if not ctx['admitted'] or not ctx['recent']:state='bridge_rejected'
    elif c.choices(ctx['kind'],ctx['prefix'],data):state='fixed_route'
    else:
        p=c.project_context(ctx['kind'],ctx['prefix'],ctx['recent'],data,grammar)
        state='abstained'
        if p:
            group,hints,used=p;actual=group['id'];ranked=c.contextual_rank_options(group,grammar,hints,used)
            short=c.contextual_shortlist(group,grammar,hints,used);fallback=c.contextual_fallback_options(group,grammar,hints,used)
            assert not (short and fallback)
            for a in ranked+short+fallback:assert c.contextual_accepts(a,group,grammar,used)
            for bad in ['审批通过。','已完成整改。','执行命令。','删除原稿。','增加金额。']:assert not c.contextual_accepts(bad,group,grammar,used)
            state='ranked' if ranked else 'empty'
    first=short[0] if short else None
    repeat=bool(r['excluded'] and any(a==r['excluded']+'。' for a in ranked+short+fallback));assert not repeat
    measured=(time.perf_counter_ns()-t)/1e6
    results.append({'id':r['id'],'actual':actual,'hints':hints,'used':used,'ranked':ranked,'shortlist':short,'fallback':fallback,
      'group':r['group'],'target':r['target'],'acceptable':r['acceptable'],'state':state,
      'primary_correct':bool(r['group'] and first==r['target'] and actual==r['group']),
      'acceptable_correct':bool(r['group'] and first in r['acceptable'] and actual==r['group']),
      'negative_false':bool(not r['group'] and first),'repeat_violation':repeat,'worker_ms':measured})
def summarize(items):
    positive=[r for r in items if r['group']];negative=[r for r in items if not r['group']]
    fixed_pos=sum(r['state']=='fixed_route' for r in positive);fixed_neg=sum(r['state']=='fixed_route' for r in negative)
    assessed_pos=[r for r in positive if r['state']!='fixed_route']
    assessed_neg=[r for r in negative if r['state']!='fixed_route']
    return {'cases':len(items),'positive':len(positive),'negative':len(negative),'fixed_positive_unassessed':fixed_pos,'fixed_negative_unassessed':fixed_neg,
        'positive_assessed':len(assessed_pos),'negative_assessed':len(assessed_neg),
        'group_correct':sum(r['actual']==r['group'] for r in assessed_pos),
        'primary':sum(r['primary_correct'] for r in assessed_pos),'acceptable':sum(r['acceptable_correct'] for r in assessed_pos),
        'empty':sum(not r['shortlist'] for r in assessed_pos),'wrong':sum(bool(r['shortlist']) and not r['acceptable_correct'] for r in assessed_pos),
        'negative_false':sum(r['negative_false'] for r in assessed_neg),'repeat':sum(r['repeat_violation'] for r in items),
        'p95_ms':sorted(r['worker_ms'] for r in items)[int(.95*(len(items)-1))]}
n=summarize([r for r in results if r['id'].startswith('N')]);b=summarize([r for r in results if r['id'].startswith('H')])
assert (n['cases'],n['positive_assessed'],n['negative_assessed'],n['fixed_positive_unassessed'],n['fixed_negative_unassessed'])==(100,57,23,18,2)
assert n['acceptable']>=48 and n['primary']>=44 and n['wrong']<=3 and n['empty']<=6 and n['negative_false']==n['repeat']==0
assert (b['cases'],b['positive_assessed'],b['negative_assessed'])==(28,16,12)
assert b['acceptable']>=14 and b['wrong']<=2 and b['empty']==0 and b['negative_false']==b['repeat']==0
assert n['p95_ms']<10 and b['p95_ms']<10
previous_good=set("N001,N002,N004,N005,N006,N008,N009,N010,N011,N012,N014,N015,N016,N017,N018,N020,N023,N025,N028,N030,N031,N033,N034,N035,N038,N040,N042,N044,N046,N048,N049,N052,N053,N055,N056,N058,N059,N060,N063,N064,N065,N070,N071,N074,N075,H001,H002,H003,H008,H016".split(','))
assert previous_good<=set(r['id'] for r in results if r['acceptable_correct']),'prior natural correct choice lost'
with Path(sys.argv[5]).open('w',encoding='utf-8') as f:
    for r in results:f.write(json.dumps(r,ensure_ascii=False,separators=(',',':'))+'\n')
summary={'natural100':n,'structural28':b,'old_exact':17714,'real_model_requests':0,'native_projection':'Python mirror, native Swift parity separately hosted'}
Path(sys.argv[6]).write_text(json.dumps(summary,ensure_ascii=False,indent=2)+'\n')
print('PASS natural and structural paragraph quality',json.dumps(summary,ensure_ascii=False))
