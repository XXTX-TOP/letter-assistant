"""Attribute fixed load costs without documents, network, weights or GUI."""
import gc
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys

if sys.platform != "linux" or os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted":
    raise SystemExit("Requires a disposable GitHub Linux runner")


def kib():
    gc.collect()
    return int(re.search(r"^Pss:\s+(\d+)", Path("/proc/self/smaps_rollup").read_text(), re.M)[1])


def sample(variant):
    path = Path("baseline/local_ai/continuation.py").resolve()
    spec = importlib.util.spec_from_file_location("continuation", path)
    w = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(w)
    reference = w.sibling()
    record = {"name": variant, "old": kib()}
    import array
    record["array"] = kib()
    import ctypes
    record["ctypes"] = kib()
    lib = ctypes.CDLL(str(Path(variant).resolve()))
    assert lib.letter_abi() == 2
    record["lib"] = kib()
    ids = (ctypes.c_uint32 * 256)(*range(256))
    weights = (ctypes.c_double * 256)(*range(256))
    assert lib.letter_order(ids, weights, 256) and list(ids) == list(reversed(range(256)))
    record["first"] = kib()
    print("LINK", json.dumps(record))


if len(sys.argv)>1:
    sample(sys.argv[1])
else:
    a,b = "regular.so", "trimmed.so"
    for i in range(6):
        for v in ([a,b] if i%2 else [b,a]):
            subprocess.run([sys.executable, "-IB", __file__, v], check=True)
