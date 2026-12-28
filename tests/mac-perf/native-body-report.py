"""Summarise the raw hosted samples, keeping both distributions and order."""
import itertools
import json
import math
from pathlib import Path
import sys

def require(value, what):
    if not value:
        raise ValueError(what)

def stats(values):
    values=sorted(values)
    require(values and all(type(x) in (int,float) and math.isfinite(x) and x >= 0 for x in values), 'invalid duration')
    def pct(q):
        return round(values[math.ceil(len(values)*q)-1],3)
    return dict(n=len(values),p50=pct(.5),p95=pct(.95),p99=pct(.99))

def analyse(run):
    require(run['passed'] is True and run['hosted'] is True and run['visibleWebView'] is True, 'missing real host')
    require(run['physicalDisplay'] is None and run['systemIME'] is None, 'unsupported evidence')
    pages={1:1,10:2,100:80}
    lanes=('webKit','textKit')
    phases=range(1,5)
    scenarios=list(itertools.product(pages,('plain','commit')))
    keys=[(p,a,k,n) for n in phases for p,a in scenarios for k in (lanes if n%2 else lanes[::-1])]
    ordered={}
    dimensions={}
    require(len(run['cases'])==len(run['raw'])==len(keys),'incomplete comparison')
    for key,sample,details in zip(keys,run['cases'],run['raw']):
        p,a,k,n=key
        for item in (sample,details):
            require((item['pages'],item['action'],item['kind'],item['phase'])==key and item['page']==pages[p],'unmatched input or order')
        require(sample['fullMatch'] is True and len(details['rows'])==12,'layout or sample count')
        size=(sample['paragraphs'],sample['units'])
        require(0<size[1]<=50000 and dimensions.setdefault(p,size)==size,'fixture changed')
        ordered[key]=details['rows']
    results=[]
    for p,a in scenarios:
        row=dict(pages=p,editedPage=pages[p],kind=a,units=dimensions[p][1])
        common=('dispatchToInput','handler','inputToDOM','dispatchToFrame','inputToFrame','inputToSecondFrame')
        for k in lanes:
            data=[item for n in phases for item in ordered[p,a,k,n]]
            metrics=common+(('responderMs',) if k=='textKit' else ())
            row[k]={f:stats([item[f] for item in data]) for f in metrics}
            row[k]['roundP95']=[stats([s['dispatchToFrame'] for s in ordered[p,a,k,n]])['p95'] for n in phases]
        base=row['webKit']['dispatchToFrame']['p95']
        new=row['textKit']['dispatchToFrame']['p95']
        row['changePercent']=round(100*(new-base)/base,2) if base else None
        row['pairedDeltaMs']=[round(b-a,3) for a,b in zip(row['webKit']['roundP95'],row['textKit']['roundP95'])]
        results.append(row)
        print(p,a,'dispatch-to-frame P95 ms WebKit',base,'TextKit',new,'delta%',row['changePercent'],
              'paired',row['pairedDeltaMs'])
    return dict(notes='Hosted ARM64, scripted responder dispatch through first frame callback. No system IME, hardware latency or release approval.',
                fullMatches=len(keys),samples=len(keys)*12,results=results)

if __name__=='__main__':
    source,dest=map(Path,sys.argv[1:])
    summary=analyse(json.loads(source.read_text()))
    dest.write_text(json.dumps(summary,indent=2,allow_nan=False)+'\n')
