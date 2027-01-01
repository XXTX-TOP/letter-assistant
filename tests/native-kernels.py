"""Paired synthetic checks. Never load weights, documents, or prompts."""
import os
import sys
if os.getenv("GITHUB_ACTIONS") != "true" or os.getenv("RUNNER_ENVIRONMENT") != "github-hosted":
    raise SystemExit("Requires GitHub-hosted test runner")
from array import array
import importlib.util
import math
from pathlib import Path
import random
import statistics
import time
import tracemalloc

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("letter_completion",ROOT/"local_ai/completion.py")
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)
k = c.kernels
assert k.api.letter_abi() == 2
rng = random.Random(137)
data, grammar = c.catalog(), c.composition_grammar()
prepared, compiled = c._prepare_tables(data,grammar)
assert prepared.overlaps and compiled.hints
phrases = {t[:n] for t in data["phrases"] for n in range(2,len(t)+1)}
for part in phrases | {"姓名","账号","请输入数字123","文号","作废","关于事项，","关于事项；","关于事项。"}:
    prefix = "现请"+part
    assert c.choices("函",prefix,data) == c.choices("函",prefix,prepared)
for term in c.public_context_words(grammar):
    text = "现场需要"+term+"，请核实"
    assert c.projected_hints(text,grammar) == c.projected_hints(text,compiled)
    assert c.project_context("函","有关情况，请协助",text,data,grammar) == c.project_context("函","有关情况，请协助",text,prepared,compiled)

# Exact ties, nested aliases, unrelated subjects, overlaps and excluded
# actions. Preserve both primary and alternatives, including abstentions.
cases = [[], ["防水", "防水层", "水迹"], ["配电柜", "配电", "电梯"], ["消防", "消防"]]
cases.extend([w] for w in compiled.words)
context_rng = random.Random(307)
cases.extend(context_rng.sample(compiled.words, n % 25) for n in range(256))
groups = grammar["contextGroups"] + grammar["groups"]
assert compiled.domains.scores(cases[1])["water"] == 7
assert compiled.domains.scores(["未登记的测试提示"]) is None
assert compiled.domains.scores(["防水", "防水"]) is None
for hints in cases:
    assert c.pick_context(hints, grammar) == c.pick_context(hints, compiled)
    for group in groups:
        previous = grammar["contextActions"][group["id"]][0][:-1]
        for used in ([], [previous]):
            expected = c.contextual_rank_scored(group, grammar, hints, used)
            assert c.contextual_rank_scored(group, compiled, hints, used) == expected
            assert c.contextual_shortlist(group, compiled, hints, used) == c.contextual_shortlist(group, grammar, hints, used)
print("KERNEL contexts", len(cases), "groups", len(groups), "rank comparisons", len(cases)*len(groups)*2)

# Exercise masks across the 32-bit split even when real degree is low.
words = [chr(0x4e00+i) + "甲" for i in range(40)]
words += ["甲"]
ids = {word:i for i,word in enumerate(words)}
wide = k.Weights(ids, {"test": (dict.fromkeys(words, 2), "")})
assert wide.scores(["甲", words[38]]) == {"test":2}
assert wide.scores([words[32], words[37]]) == {"test":4}


def reference(ids,weights):
    return sorted(zip(weights,ids),key=lambda item:(-item[0],item[1]))

for n in range(1,257):
    ids = [rng.randrange(160000) for _ in range(n)]
    values = [rng.choice([0.,-0.,1.,-1.,math.nextafter(1.,2.),rng.random()]) for _ in ids]
    got = c.ranked_tokens(ids,values)
    assert isinstance(got,array)
    assert list(c.edge_tokens(got)) == [t for _,t in reference(ids,values)]
assert k.order([1,2],[1.,math.nan]) is None
assert k.order([1],[math.inf]) is None
assert k.order([1,-1],[2.,3.]) is None
assert k.order([1]*257,[3.]*257) is None
assert k.order([1],[1.,2.]) is None
assert k.order([],[]) is None

def unit():
    raw = [rng.uniform(-1,1) for _ in range(512)]
    scale = math.sqrt(sum(x*x for x in raw))
    return [x/scale for x in raw]

q = unit()
vectors = [q,[-x for x in q],*[unit() for _ in range(256)]]
score = k.scorer(q)
assert score is not None
def simple(v):
    return sum(x*y for x,y in zip(q,v))
for v in vectors:
    assert score(v).hex() == simple(v).hex(), (score(v).hex(),simple(v).hex())

def bench(label,control,candidate,n):
    # Alternate order. Timings cover buffer construction and ABI crossing.
    for f in control,candidate:
        f()
    results=[[],[]]
    for i in range(9):
        for j in (range(2) if i%2 else (1,0)):
            f=(control,candidate)[j]
            start=time.perf_counter_ns()
            for _ in range(n):
                f()
            results[j].append((time.perf_counter_ns()-start)/n/1000)
    print("KERNEL",label,"median_us",*[round(statistics.median(r),3) for r in results])

# Inputs, including token scores, are shared and allocated outside tracing.
# This measures the retained row representation, excluding shared numbers.
def memory(fn):
    tracemalloc.start()
    kept=[fn(ids,values) for _ in range(3)]
    size=tracemalloc.get_traced_memory()
    tracemalloc.stop()
    assert sum(map(len,kept))==768
    return size
m0=memory(reference)
m1=memory(k.order)
assert m1[0]<m0[0]
print("KERNEL retained_and_peak_bytes",m0,m1)
bench("sort256",lambda:reference(ids,values),lambda:k.order(ids,values),1600)
prefix="设备维护情况待核对，请协助核"
bench("overlaps",lambda:c.choices("函",prefix,data),lambda:c.choices("函",prefix,prepared),1600)
context="上月台账中有消防联动测试记录，请核对供水情况和设备状态。"
bench("public_hints",lambda:c.projected_hints(context,grammar),lambda:c.projected_hints(context,compiled),900)
hints = ["防水", "防水层", "水迹", "积水", "排水", "排水口"]
water = next(g for g in groups if g["id"] == "water")
def rank(g):
    selected, conflict = c.pick_context(hints, g)
    assert not conflict and selected == water
    return c.contextual_rank_scored(selected, g, hints, [])
assert rank(grammar) == rank(compiled)
bench("context",lambda:rank(grammar),lambda:rank(compiled),1200)
bench("query258",lambda:list(map(simple,vectors)),lambda:list(map(score,vectors)),32)
print("KERNEL PASS",len(phrases),len(compiled.words),len(vectors))
