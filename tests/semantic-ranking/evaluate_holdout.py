"""Separate predeclared synthetic prose cases: project exact public cues only."""
import argparse, importlib.util, json, statistics, time
from pathlib import Path
import resource

here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("rank",here.parent.parent/"tools/semantic-ranking/rank.py")
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
p=argparse.ArgumentParser();p.add_argument("--model",type=Path,required=True);args=p.parse_args()
data=r.load_catalog();cases=json.loads((here/"holdout.json").read_text())
r.block_network()
start=time.monotonic()
try:
    ranker=r.Ranker(data,r.load_bge_module().BGE(args.model))
except Exception:
    raise SystemExit("Fixed local model/dependencies unavailable; no inference result")
if ranker.encoder is None:
    raise SystemExit("Fixed model public candidate vector initialization failed")
cold=time.monotonic()-start
base=actual=ranked=regressed=not_admitted=0;latencies=[];details=[]
for i,(prefix,context,expected) in enumerate(cases,1):
    assert context.endswith(prefix)
    hints=[word for word in data["hints"] if word in context[:-len(prefix)]]
    candidates=[row[0] for row in data["groups"][prefix]]
    request={"kind":"工作联系函","prefix":prefix,"hints":hints,"candidates":candidates}
    start=time.monotonic();out=ranker.rank(request);latencies.append(time.monotonic()-start)
    assert out["mode"] in ("semantic","baseline","rule","rejected")
    if out["mode"]=="rejected":
        not_admitted+=1;result=candidates[0]
    else:
        assert sorted(out["order"])==list(range(len(candidates)))
        result=candidates[out["order"][0]]
    b=candidates[0]==expected;a=result==expected
    base+=b;actual+=a;ranked+=out["mode"]=="semantic";regressed+=b and not a
    details.append({"case":i,"prefix":prefix,"hints":hints,"expected":expected,"baseline":candidates[0],"actual":result,"mode":out["mode"]})
result={"cases":len(cases),"baseline_top1":base,"model_top1":actual,"semantic_decisions":ranked,
        "baseline_correct_regressions":regressed,"not_admitted":not_admitted,"cold_s":round(cold,3),
        "warm_median_ms":round(statistics.median(latencies)*1000,2),"warm_max_ms":round(max(latencies)*1000,2),
        "max_rss_mib":round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024,2),"details":details}
# Output is restricted to the synthetic fixture and public candidate labels.
print(json.dumps(result,ensure_ascii=False,separators=(",",":")))
assert ranked>0 and actual>=base and regressed==0 and not_admitted==0,"Model not proven beneficial on the independent benchmark"
