"""Focused first-key measurement on a reviewed, offline Apple Silicon guest.

Place a copy at the same relative path in the reference tree to compare.
No UI, document path, alternate prompt or candidate injection is accepted.
"""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import platform
import resource
import subprocess
import sys
import threading
import time


def check_boundaries(worker, common, model):
    """Compare both emissions while growing, editing, and shrinking KV blocks."""
    # This script is copied verbatim to the reference checkout. That worker
    # predates EDGE_ROWS and retains just the last two score rows. Choose
    # the invariant from the implementation, never from observed results.
    expected_rows = 3 if hasattr(worker, "EDGE_ROWS") else 2
    if getattr(worker, "EDGE_ROWS", 2) != expected_rows:
        raise RuntimeError("unexpected score window")
    # Synthetic only. Exercise fresh keys, multi-character commits, a deletion
    # that changes the tokenization, and movement across several 16-token blocks.
    words = "请逐项核实屋面排水管道检修记录及机房设备巡检情况并向物业服务中心提供更换部件的维护建议及现场核查记录"
    edits = [words[:n] for n in (1, 2, 7, 13, 18, 20, 32, 47, len(words))]
    edits += [words[:32], words[:16], "请逐项核对", "请", "请核对机房设备"]

    def sample(text, scope):
        if not worker.eligible(common, text):
            raise RuntimeError("fixture was blocked")
        first = []
        deadline = time.monotonic() + worker.LIFETIME
        values, timing = model.generate(text, scope, threading.Event(), deadline,
                                        lambda options, _: first.append(options))
        if (not timing[0] or time.monotonic() >= deadline or
                any(not worker.acceptable(text, option) for option in values)):
            raise RuntimeError("unsafe or incomplete output")
        if any(layer.offset != timing[0] for layer in model.cache):
            raise RuntimeError("untrimmed speculative KV")
        # No score row from a discarded suffix may remain.
        start = max(1, timing[0] - expected_rows + 1)
        if sorted(model.edges) != list(range(start, timing[0]+1)):
            raise RuntimeError("wrong prediction boundaries")
        if any(len(row) != 256 for row in model.edges.values()):
            raise RuntimeError("unexpected score window")
        return (first, values), timing

    rows = []
    for field in ("body", "title"):
        scope = ("d"*32, "工作联系函", field)
        model.prime()
        growing = [sample(text, scope) for text in edits]
        lengths = [timing[0] for _, timing in growing]
        if not (min(lengths) < 16 < 32 < max(lengths)):
            raise RuntimeError("fixture missed a KV block transition")
        for i, text in enumerate(edits):
            model.clear()
            cold, timing = sample(text, scope)
            if timing[1] or growing[i][0] != cold:
                raise RuntimeError(f"order changed in {field} at {i}")
        rows.append(dict(field=field, tokens=lengths, equal=len(growing), scoreRows=expected_rows,
                         reused=[t[1] for _, t in growing]))
    model.clear()
    return rows


def start_plan(model, kind, field, text):
    """Classify a public fixture without retaining any extra model state."""
    label = model._label(kind, field)
    ids, _, _, starts = model._initial[label]
    seq = model.tokenizer.encode(label + text, add_special_tokens=False)
    exact = len(seq) == len(ids)+1 and seq[:-1] == ids and model.tokenizer.decode(seq[-1:]) == text
    sizes = [len(frame[3]) for frame in model._initial.values()]
    if len(sizes) != 2 or max(sizes) > 8:
        raise RuntimeError("unexpected public lookahead size")
    return dict(singleToken=exact, precomputed=exact and seq[-1] in starts,
                publicRows=sum(sizes), fieldRows=len(starts))


def verify_replay(model, worker, text, scope, first, result):
    """Re-run from empty KV; neither reply may depend on public precomputation."""
    model.clear()
    seen = []
    cold, timing = model.generate(text, scope, threading.Event(), time.monotonic()+worker.LIFETIME,
                                  lambda options, _: seen.append(options))
    if (timing[1] or [first] != seen or cold != result or
            any(layer.offset != timing[0] for layer in model.cache)):
        raise RuntimeError("first-word replay mismatch")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", required=True, type=Path)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--check-boundaries", action="store_true")
    group.add_argument("--phrases", action="store_true")
    parser.add_argument("--pause-ms", type=int, choices=(850, 1310, 1950), default=850)
    args = parser.parse_args()
    if not (sys.flags.isolated and sys.dont_write_bytecode and platform.machine() == "arm64" and
            platform.system() == "Darwin" and subprocess.check_output(
                ["/usr/sbin/sysctl", "-n", "hw.model"], text=True).startswith("VirtualMac")):
        raise RuntimeError("use the reviewed Mac test guest")
    script = Path(__file__).resolve().parents[3] / "local_ai" / "continuation.py"
    spec = importlib.util.spec_from_file_location("fixed_first_letter", script)
    worker = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(worker)
    common = worker.sibling()
    started = time.perf_counter_ns()
    model = worker.Model(common, args.model_dir)
    if not model.metal:
        raise RuntimeError("Metal required for comparison")
    if args.check_boundaries:
        print(json.dumps(dict(worker=hashlib.sha256(script.read_bytes()).hexdigest(),
                              trace=check_boundaries(worker, common, model))))
        return
    loaded = time.perf_counter_ns()
    initial_bytes = model.mx.get_active_memory()
    samples = []
    fixtures = ("关于", "我们", "根据", "请在", "现场", "各位") if args.phrases else ("我", "请", "检", "核")
    for i, text in enumerate(fixtures):
        for field in (("title", "body") if i % 2 else ("body", "title")):
            model.clear()
            before = time.perf_counter_ns()
            model.prime()
            ready = time.perf_counter_ns()
            if model.scope is not None or model.ids or not worker.eligible(common, text):
                raise RuntimeError("unexpected scope after warm-up")
            prefix_bytes = model.mx.get_active_memory() - initial_bytes
            plan = start_plan(model, "工作联系函", field, text) if args.phrases else {}
            time.sleep(args.pause_ms / 1000)  # emulate reaching the first confirmed key
            scope = (f"{len(samples)+1:032x}", "工作联系函", field)
            frames = []
            start = time.perf_counter_ns()
            choices, timing = model.generate(
                text, scope, threading.Event(), time.monotonic() + worker.LIFETIME,
                lambda v, t: frames.append(((time.perf_counter_ns()-start)//1000, v)))
            if timing[1] or not choices or len(frames) != 1:
                raise RuntimeError("missing valid first reply or reused edit")
            first, seen = frames[0]
            if not first or choices[:len(seen)] != seen:
                raise RuntimeError("first reply changed")
            answer = hashlib.sha256(json.dumps([seen, choices]).encode("ascii")).hexdigest()
            samples.append(dict(field=field, case=i, digest=answer, tokens=timing[0],
                                prefixBytes=prefix_bytes, peakBytes=model.mx.get_peak_memory(),
                                readyUs=(ready-before)//1000, firstUs=first, endUs=timing[3], **plan))
            if args.phrases:
                verify_replay(model, worker, text, scope, seen, choices)
    model.clear()
    usage = resource.getrusage(resource.RUSAGE_SELF)
    print(json.dumps(dict(worker=hashlib.sha256(script.read_bytes()).hexdigest(),
                          setupUs=(loaded-started)//1000, pauseMs=args.pause_ms,
                          samples=samples, rssBytes=usage.ru_maxrss,
                          cpuUser=usage.ru_utime, cpuSys=usage.ru_stime)), flush=True)


if __name__ == "__main__":
    main()
