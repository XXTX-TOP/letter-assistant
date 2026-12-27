"""Blind third cohort comparing original, strong deterministic and hybrid ranks."""
import argparse, hashlib, importlib.util, json, statistics, time, resource
from pathlib import Path

here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("rank",here.parent.parent/"tools/semantic-ranking/rank.py")
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
p=argparse.ArgumentParser();p.add_argument("--model",type=Path,required=True);args=p.parse_args()
raw=(here/"third.json").read_bytes()
assert hashlib.sha256(raw).hexdigest()=="4e6d7d0fb7cd2b6e0d634cf206cce4f2284c8026f2dabb167ebda139eae6abe0"
cases=json.loads(raw);data=r.load_catalog();r.block_network()
start=time.monotonic()
try:
    ranker=r.Ranker(data,r.load_bge_module().BGE(args.model))
except Exception:
    raise SystemExit("Fixed model/dependencies unavailable; no inference result")
if ranker.encoder is None:
    raise SystemExit("Fixed model public candidate vector initialization failed")
cold=time.monotonic()-start
rule_ranker=r.Ranker(data)
old=rule=actual=ranked=locked=rule_regress=old_regress=protected_fail=ambiguous_fail=0
latencies=[];model_latencies=[];details=[];categories={}
for i,(prefix,context,expected,category) in enumerate(cases,1):
    assert context.endswith(prefix)
    hints=[word for word in data["hints"] if word in context[:-len(prefix)]]
    candidates=[row[0] for row in data["groups"][prefix]]
    request={"kind":"工作联系函","prefix":prefix,"hints":hints,"candidates":candidates}
    assert r.validate(request,data) is not None
    strong=r.protected_candidates(data,prefix,hints,candidates)
    baseline=rule_ranker.rank(request)
    start=time.monotonic();out=ranker.rank(request);elapsed=time.monotonic()-start
    latencies.append(elapsed)
    if len(strong)!=1:model_latencies.append(elapsed)
    assert sorted(out["order"])==list(range(len(candidates)))
    b0,b1,a=candidates[0],candidates[baseline["order"][0]],candidates[out["order"][0]]
    b0ok,b1ok,aok=b0 in expected,b1 in expected,a in expected
    old+=b0ok;rule+=b1ok;actual+=aok;ranked+=out["mode"]=="semantic";locked+=out["mode"]=="rule"
    rule_regress+=b1ok and not aok;old_regress+=b0ok and not aok
    if category=="protected":
        protected_fail+=not(len(strong)==1 and a==expected[0] and out["mode"]=="rule")
    if category=="ambiguous":
        ambiguous_fail+=not(len(strong)>=2 and out["order"][0] in strong and aok)
    row=categories.setdefault(category,{"n":0,"original":0,"rule":0,"hybrid":0})
    row["n"]+=1;row["original"]+=b0ok;row["rule"]+=b1ok;row["hybrid"]+=aok
    details.append({"case":i,"category":category,"prefix":prefix,"hints":hints,"expected":expected,
                    "original":b0,"rule":b1,"actual":a,"strong":[candidates[j] for j in strong],"mode":out["mode"]})
result={"cases":len(cases),"original_top1":old,"rule_top1":rule,"hybrid_top1":actual,"semantic_decisions":ranked,
        "locked_decisions":locked,"rule_correct_regressions":rule_regress,"original_correct_regressions":old_regress,
        "protected_failures":protected_fail,"ambiguous_failures":ambiguous_fail,"categories":categories,
        "cold_s":round(cold,3),"warm_median_ms":round(statistics.median(latencies)*1000,2),
        "warm_max_ms":round(max(latencies)*1000,2),"model_path_median_ms":round(statistics.median(model_latencies)*1000,2),
        "model_path_max_ms":round(max(model_latencies)*1000,2),"max_rss_mib":round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024,2),"details":details}
print(json.dumps(result,ensure_ascii=False,separators=(",",":")))
assert ranked>0 and actual>rule and rule_regress==0 and protected_fail==0 and ambiguous_fail==0,"Hybrid model safety/benefit gate not passed"
