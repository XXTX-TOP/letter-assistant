"""Actual Python worker classification, ranking, acceptance plus native projection mirror.
The native projection is deliberately identified as a mirror, not a native Mac run."""
import json,sys,time,statistics,collections
from pathlib import Path
ROOT=Path(sys.argv[1]);sys.path.insert(0,str(ROOT))
from local_ai import completion as c
data=c.catalog();grammar=c.composition_grammar()
rows=[json.loads(line) for line in Path(sys.argv[2]).read_text().splitlines()]
contexts=[json.loads(line) for line in Path(sys.argv[3]).read_text().splitlines()]
assert len(rows)==len(contexts) and len(rows)>=10000
pcts=lambda xs:dict(p50_ms=statistics.median(xs)/1e6,p95_ms=sorted(xs)[int(.95*(len(xs)-1))]/1e6,max_ms=max(xs)/1e6)
def classify(ctx):
    if not ctx["admitted"] or not ctx["recent"]:
        return None,[],[],[], "bridge_rejected"
    recent,prefix,kind=ctx["recent"],ctx["prefix"],ctx["kind"]
    if any(word in prefix or word in recent for word in grammar["blocked"]):
        return None,[],[],[], "blocked"
    if c.choices(kind,prefix,data):
        return None,[],[],[], "fixed_route"
    projected=c.project_context(kind,prefix,recent,data,grammar)
    if projected is None:return None,[],[],[],"abstained"
    group,hints,used=projected
    ranked=c.contextual_rank_options(group,grammar,hints,used)
    for action in ranked:
        assert c.contextual_accepts(action,group,grammar,used)
        assert action in grammar["contextActions"][group["id"]]
        assert not c.PRIVATE.search(action)
    for bad in ["张某已完成整改。","审批通过。","增加金额100元。","发送文件。","执行命令。","更改原文。"]:
        assert not c.contextual_accepts(bad,group,grammar,used)
    return group["id"],hints,used,ranked,"ranked" if ranked else "empty"
def result(row,ctx):
    t=time.perf_counter_ns();actual,hints,used,ranked,state=classify(ctx)
    expected=row["group"];target=row["target"];exclude=row["excluded"]
    proper=actual==expected if expected else not ranked
    top3=bool(expected and actual==expected and target in ranked)
    top1=bool(top3 and ranked[0]==target)
    repeated=bool(exclude and any(a==exclude+"。" for a in ranked))
    group=next((g for g in grammar["groups"]+grammar["contextGroups"] if g["id"]==actual),None)
    shortlist=c.contextual_shortlist(group,grammar,hints,used) if group else []
    fallback=c.contextual_fallback_options(group,grammar,hints,used) if group else []
    assert not (shortlist and fallback)
    for action in shortlist+fallback:assert c.contextual_accepts(action,group,grammar,used)
    elapsed=time.perf_counter_ns()-t
    return {"shortlist":shortlist,"fallback":fallback,"default_correct":bool(expected and shortlist[:1]==[target]),"default_nonempty":bool(shortlist),"default_negative_false":bool(not expected and shortlist),"id":row["id"],"mode":row["mode"],"kind":row["kind"],"expected":expected,"target":target,"excluded":exclude,"actual":actual,"hints":hints,"used":used,"ranked":ranked,"state":state,"group_ok":proper,"top3":top3,"top1":top1,"repeat_violation":repeated,"worker_ns":elapsed,"context_ns":ctx["context_ns"],"gate_ns":ctx["gate_ns"]}
# Warm independent deterministic functions only, not model generation.
for ctx in contexts[:100]:classify(ctx)
results=[result(r,ctx) for r,ctx in zip(rows,contexts) if r["id"]==ctx["id"]]
assert len(results)==len(rows)
def stats(items):
    pos=[x for x in items if x["expected"]];neg=[x for x in items if not x["expected"]]
    return {"rows":len(items),"positive":len(pos),"negative":len(neg),"correct_group":sum(x["group_ok"] for x in pos),"top3":sum(x["top3"] for x in pos),"top1":sum(x["top1"] for x in pos),"negative_abstain":sum(not x["ranked"] for x in neg),"negative_false_positive":sum(bool(x["ranked"]) for x in neg),"repeat_violations":sum(x["repeat_violation"] for x in items),"states":dict(collections.Counter(x["state"] for x in items))}
summary={"default_policy":{"correct":sum(r["default_correct"] for r in results),"nonempty":sum(r["default_nonempty"] for r in results),"negative_false":sum(r["default_negative_false"] for r in results),"experimental_fallback_eligible":sum(bool(r["fallback"]) for r in results)},"all":stats(results),"matrix":stats([x for x in results if x["id"].startswith("M")]),"challenge":stats([x for x in results if x["id"].startswith("C")]),"blind":stats([x for x in results if x["id"].startswith("B")]),"modes":{m:stats([x for x in results if x["mode"]==m]) for m in sorted({r["mode"] for r in results})},"timing":{"JS_context":pcts([r["context_ns"] for r in results]),"JS_mock_gate":pcts([r["gate_ns"] for r in results]),"Python_actual_with_projection_mirror":pcts([r["worker_ns"] for r in results])},"claims":{"real_LLM_requests":0,"native_projection":"mirror only; actual worker and JS run","actual_user_documents":0}}
with Path(sys.argv[4]).open("w",encoding="utf-8") as f:
    for r in results:f.write(json.dumps(r,ensure_ascii=False,separators=(",",":"))+"\n")
Path(sys.argv[5]).write_text(json.dumps(summary,ensure_ascii=False,indent=2)+"\n")
print(json.dumps(summary,ensure_ascii=False))

if "--gate" in sys.argv[6:]:
    s=summary["all"];b=summary["blind"]
    assert s["rows"]==17714 and summary["matrix"]["rows"]==17472 and summary["challenge"]["rows"]==122
    assert b["rows"]==120 and b["positive"]==80 and b["negative"]==40
    assert s["correct_group"]/s["positive"]>=.93 and s["top3"]/s["positive"]>=.90
    assert b["correct_group"]/b["positive"]>=.9 and b["top3"]/b["positive"]>=.9
    assert s["negative_false_positive"]==0 and s["repeat_violations"]==0
    assert summary["default_policy"]["correct"]>=8014 and summary["default_policy"]["nonempty"]>=9702 and summary["default_policy"]["negative_false"]==0
    assert summary["timing"]["Python_actual_with_projection_mirror"]["p95_ms"]<10
    print("PASS frozen paragraph quality and deterministic timing gate; no model inference")
