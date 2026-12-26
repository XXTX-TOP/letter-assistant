"""Frozen independent 64-case paragraph policy challenge; no model or private data."""
import hashlib,json,sys,collections
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from local_ai import completion as c
path=Path(__file__).with_name("paragraph_policy_blind64.json")
assert hashlib.sha256(path.read_bytes()).hexdigest()=="acea5d3e3b36e2a7c8378a935cde2483b8cc2544b0f31ecf0a06106698bd906e"
rows=json.loads(path.read_text());assert len(rows)==64 and len({r["recent"]+r["prefix"] for r in rows})==64
data=c.catalog();grammar=c.composition_grammar();report=[]
for row in rows:
    projected=c.project_context(row["kind"],row["prefix"],row["recent"],data,grammar)
    group,hints,used=projected or (None,[],[])
    short=c.contextual_shortlist(group,grammar,hints,used) if group else []
    fallback=c.contextual_fallback_options(group,grammar,hints,used) if group else []
    assert not(short and fallback)
    for action in short+fallback:assert c.contextual_accepts(action,group,grammar,used)
    report.append(dict(id=row["id"],mode=row["mode"],target=row["target"],expected_group=row["group"],group=group["id"] if group else None,default=short[0] if short else None,experimental=fallback,correct=short[:1]==[row["target"]] if row["target"] else not short))
stats={}
for mode in ("strong","weak","negative"):
    a=[r for r in report if r["mode"]==mode]
    stats[mode]={"count":len(a),"correct":sum(r["correct"] for r in a),"empty":sum(r["default"] is None for r in a),"experimental_eligible":sum(bool(r["experimental"]) for r in a)}
assert stats["strong"]["count"]==44 and stats["strong"]["correct"]>=33
assert stats["weak"]["count"]==12 and stats["weak"]["correct"]>=10
assert stats["negative"]["count"]==8 and stats["negative"]["correct"]==8 and stats["negative"]["experimental_eligible"]==0
print(json.dumps(stats,ensure_ascii=False))
print("PASS default deterministic arbitration, 64 unseen manual labels; no model calls")
if len(sys.argv)==2:Path(sys.argv[1]).write_text(json.dumps({"summary":stats,"results":report},ensure_ascii=False,indent=2)+"\n")
