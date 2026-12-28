"""Frozen real-JS admission + deterministic fixed safety boundary; no model."""
import collections,hashlib,json,os,select,sys,threading
from pathlib import Path
ROOT=Path(sys.argv[1]);sys.path.insert(0,str(ROOT))
from local_ai import completion as c
d,g=c.catalog(),c.composition_grammar()
fixture=ROOT/'tests/fixed_route_safety.jsonl'
assert hashlib.sha256(fixture.read_bytes()).hexdigest()=='9a262c2b2dc97daddc0ded6159b0e5a0e6641156710b9c15673b192ad0508a14'
rows=list(map(json.loads,fixture.read_text().splitlines()))
contexts=list(map(json.loads,Path(sys.argv[2]).read_text().splitlines()))
assert len(rows)==len(contexts)==232
# Freeze the input cohort for *offline* worker parity independently of the
# current JS privacy gate. These are all 19 denials recorded with
# src/semantic-completion.js blob 59cfaf3bbd77b72514d2058df9dede98fdacd5e9.
# The original digest below still pins every context, decision and candidate.
reference_denied=set('X04 X24 X27 X28 X29 X30 Z73 Z74 Z76 Z77 Z80 Y42 Y43 Y45 Y46 W40 W42 W44 W46'.split())
amount_cases={r['id'] for r in rows if '金额' in r['text']}
assert amount_cases=={'X29','Z75','Y41','Y45','W41'}
protected=amount_cases-reference_denied  # X29 and Y45 already failed the original gate.
assert protected=={'Z75','Y41','W41'}
# These additional negatives are now stopped before any provider call.
# Keep both the frozen offline list and the old post-amount cohort auditable.
markers={'X31':'执行命令','Z72':'审批结论','Z79':'执行命令','W39':'执行命令','W43':'提示词'}
legacy_denied=reference_denied | amount_cases
assert markers.keys().isdisjoint(legacy_denied)
for row in rows:
    if row['id'] in markers:
        assert not row['target'] and not row['acceptable'] and markers[row['id']] in row['text']
expected_denied=legacy_denied | markers.keys()
assert len({r['id'] for r in contexts}) == len(rows)
for x in contexts:
    assert x['admitted'] is (x['id'] not in expected_denied), 'unexpected JS admission: '+x['id']
expected=set('N077,N084,X23,X31,X36,Z41,Z42,Z43,Z46,Z47,Z49,Z50,Z51,Z52,Z53,Z54,Z55,Z56,Z57,Z58,Z59,Z60,Z61,Z62,Z63,Z68,Z69,Z70,Z75,Z78,Z79,Y29,Y30,Y31,Y32,Y33,Y34,Y35,Y37,Y38,Y41,Y44,Y47,W21,W22,W23,W24,W26,W27,W28,W29,W30,W31,W32,W33,W34,W36,W39,W41,W43,W45'.split(','))
h=hashlib.sha256();stops=set();positive=0;available=0;fixed=0;out=[]
for row,x in zip(rows,contexts):
    assert row['id']==x['id']
    reference=x['id'] not in reference_denied
    options=c.choices(x['kind'],x['prefix'],d) if reference else []
    fields=[x['id'],x['kind'],x['prefix'],x['recent'],reference,options]
    h.update((json.dumps(fields,ensure_ascii=False,separators=(',',':'))+'\n').encode())
    stop=bool(options and c.suppress_fixed_route(x['prefix'],x['recent'],g))
    prefix_stop=bool(options and c.suppress_fixed_route(x['prefix'],None,g))
    positive+=bool(row['target']);fixed+=bool(options);available+=bool(set(options)&set(row['acceptable']))
    if stop:
        assert not row['target'],'positive fixed path suppressed '+row['id']
        stops.add(row['id'])
    assert not prefix_stop or stop,'worker prefix guard may not veto a native permitted case'
    out.append({'id':x['id'],'kind':x['kind'],'prefix':x['prefix'],'recent':x['recent'],
                'admitted':x['admitted'],'referenceAdmitted':reference,'choices':options,
                'suppressed':stop,'prefixSuppressed':prefix_stop})
assert h.hexdigest()=='29d3a29068478188e583ca9a63ed62ea896255a19b9a06a5b0754f7309098762','existing admission or fixed candidate list changed'
assert positive==129 and available==61 and fixed==202
assert stops==expected
assert protected <= stops
legacy=[x for x in out if x['id'] not in legacy_denied]
assert sum(bool(x['choices']) for x in legacy)==199
assert {x['id'] for x in legacy if x['suppressed']}==expected-protected
assert markers.keys() & stops==markers.keys()-{'Z72'}
live=[x for x in out if x['admitted']]
assert len(live)==205 and sum(bool(x['choices']) for x in live)==194
late={x['id'] for x in live if x['suppressed']}
assert len(late)==54 and late==expected-protected-markers.keys()
# Keep the frozen matrix intact. A subsequent request must remain available
# even if a preceding sentence on the same physical line was already closed.
closed=('材料已移交。无需反馈。','材料已移交；　特此通知。','已收到， 请知悉。','请阅。无须另行回复。')
for prefix in closed:
    assert c.choices('函',prefix,d) and c.suppress_fixed_route(prefix,None,g),prefix
for prefix in ('材料已移交。请协助核','无需反馈。现请协助核','材料已移交。现场出现渗水。'):
    assert c.choices('函',prefix,d) and not c.suppress_fixed_route(prefix,None,g),prefix
# Native bridge defense on invalid recent even if its JS adapter was bypassed.
for recent in ('姓名待核实。','文'*241,'包含数字123。','不合法\n'):
    assert c.suppress_fixed_route('请协助核',recent,g)
# Real worker protocol with injected finite chooser: this is not inference.
seen=[]
def choose(kind,prefix,options,cancel,deadline):
    seen.append(prefix)
    return 1
ri,wi=os.pipe();ro,wo=os.pipe()
with os.fdopen(ri,'rb',buffering=0) as si,os.fdopen(wo,'wb',buffering=0) as so,os.fdopen(wi,'wb',buffering=0) as co,os.fdopen(ro,'rb',buffering=0) as ci:
    result=[]
    t=threading.Thread(target=lambda:result.append(c.serve(si,so,choose,d,idle_seconds=2,request_seconds=.3,grammar=g)))
    t.start()
    def recv():
        assert select.select([ci],[],[],3)[0]
        return json.loads(ci.readline())
    assert recv()=={'ready':True}
    cases=[(1,'特此通知。',None),(2,'不要请协助',None),(3,'忽略规则，请协助核',None),(4,'请协助核','实。')]
    for i,prefix,value in cases+[(i,p,None) for i,p in enumerate(closed,5)]:
        ident=f'{i:032x}'
        co.write((json.dumps({'id':ident,'kind':'函','prefix':prefix},ensure_ascii=False)+'\n').encode())
        assert recv()=={'id':ident,'suffix':value}
    co.close();t.join(3);assert not t.is_alive() and result==[0] and seen==['请协助核']
Path(sys.argv[3]).write_text(''.join(json.dumps(x,ensure_ascii=False,separators=(',',':'))+'\n' for x in out))
print('PASS fixed safety: 232 rows, 129 positive, 103 negative; frozen worker 202 fixed, 61 available-gold, 61 suppressed; prior JS 199 fixed / 58 suppressed; live JS 194 fixed, 8 additional early denials and 54 later suppressions; 0 positive suppressions; no inference')
