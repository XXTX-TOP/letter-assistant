"""Opt-in real BGE evaluation. Requires an already prepared fixed local model.

No network or downloads, no private draft inputs; fixed synthetic case list.
A missing model/dependency is a real failure, not a mocked model pass.
"""
import argparse
import importlib.util
import json
from pathlib import Path
import statistics
import time

here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("rank",here.parent.parent/"tools/semantic-ranking/rank.py")
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
p=argparse.ArgumentParser();p.add_argument("--model",type=Path,required=True);args=p.parse_args()
data=r.load_catalog()
cases=json.loads((here/"cases.json").read_text())
r.block_network()
start=time.monotonic()
try:
    ranker=r.Ranker(data,r.load_bge_module().BGE(args.model))
except Exception:
    raise SystemExit("Fixed local model/dependencies unavailable; no inference result")
if ranker.encoder is None:
    raise SystemExit("Fixed model public candidate vector initialization failed")
cold=time.monotonic()-start
base,actual,ranked,regressed,latencies=0,0,0,0,[]
for prefix,hints,expected in cases:
    candidates=[row[0] for row in data["groups"][prefix]]
    request={"kind":"工作联系函","prefix":prefix,"hints":hints,"candidates":candidates}
    start=time.monotonic();out=ranker.rank(request);latencies.append(time.monotonic()-start)
    assert out["mode"] in ("semantic","baseline","rule") and sorted(out["order"])==list(range(len(candidates)))
    b=candidates[0]==expected
    a=candidates[out["order"][0]]==expected
    base+=b;actual+=a;ranked+=out["mode"]=="semantic";regressed+=b and not a
# Linux resource high-water RSS is KiB; macOS is bytes. No process path or query.
try:
    import resource,sys
    raw=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    rss=round(raw/(1024**2 if sys.platform=="darwin" else 1024),2)
except ImportError:
    rss=None
result={"cases":len(cases),"baseline_top1":base,"model_top1":actual,"semantic_decisions":ranked,
        "baseline_correct_regressions":regressed,"cold_s":round(cold,3),
        "warm_median_ms":round(statistics.median(latencies)*1000,2),"warm_max_ms":round(max(latencies)*1000,2),"max_rss_mib":rss}
print(json.dumps(result,separators=(",",":")))
# Small-sample gate, not release certification; abstention is baseline.
assert ranked>0 and actual>=base and regressed==0,"Model not proven beneficial on this fixed synthetic benchmark"
