"""Model-free worker accounting. No MLX import, weights, user input or network."""
import gc
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tracemalloc

if sys.platform != "linux" or os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted":
    raise SystemExit("Only on a disposable GitHub Linux host")


def pss_kib():
    gc.collect()
    line = Path("/proc/self/smaps_rollup").read_text()
    return int(re.search(r"^Pss:\s+(\d+)", line, re.MULTILINE)[1])


def sample(label):
    path = Path(label, "local_ai/continuation.py").resolve()
    spec = importlib.util.spec_from_file_location("continuation", path)
    worker = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(worker)
    api = worker.sibling()
    native = getattr(api, "kernels", None)
    assert bool(native) == (label == "joint")
    result = dict(label=label,loaded=pss_kib())
    # Use the production boundary recorder. The projected rows contain new,
    # non-interned IDs and floats and expire immediately after the call.
    model = object.__new__(worker.Model)
    model.edges = {}
    model.ids = [7, 8, 9]
    def record(offset):
        model._record_edges([[offset + 256*j + i for i in range(256)] for j in range(3)],
                            [[-float(i//2) for i in range(256)] for _ in range(3)])
    def check(offset):
        assert len(model.edges) == 3
        for j in range(3):
            row = model.edges[j+1]
            ids = api.edge_tokens(row) if native else (i for _,i in row)
            first = offset + 256*j
            assert list(ids) == list(range(first, first+256))
    record(1000)
    check(1000)
    result["warm"] = pss_kib()
    for n in range(48):
        record(2000+n*800)
    check(2000+47*800)
    result["replaced"] = pss_kib()
    model.edges = {}
    result["cleared"] = pss_kib()
    tracemalloc.start()
    record(1000)
    gc.collect()
    result["one"],result["peak"] = tracemalloc.get_traced_memory()
    check(1000)
    record(2000)
    gc.collect()
    result["second"] = tracemalloc.get_traced_memory()[0]
    check(2000)
    model.edges = {}
    gc.collect()
    result["released"] = tracemalloc.get_traced_memory()[0]
    tracemalloc.stop()
    return result


if len(sys.argv) == 2:
    print(json.dumps(sample(sys.argv[1])))
else:
    for i in range(6):
        pair = {}
        for label in (["baseline", "joint"] if i % 2 else ["joint", "baseline"]):
            data = subprocess.check_output([sys.executable, "-IB", __file__, label], text=True)
            pair[label] = json.loads(data)
            print("EDGES", data.strip())
        for stage in ("one", "second"):
            assert pair["joint"][stage] < pair["baseline"][stage]
    print("PASS stored rows, ties, replacement, and clearing without GPU or model")
