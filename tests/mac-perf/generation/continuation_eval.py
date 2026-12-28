"""Small isolated Mac probe for the 16 *fixed synthetic* document fragments.

This calls the real verified Qwen3 worker. It cannot open a draft or supply an
alternative/reference list to the model. Run serially on the reviewed guest
with -I -B, the verified local runtime, and networking denied. Never in CI on
a public or generic machine. End-to-end screen timing is a separate proof.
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

HERE = Path(__file__).resolve().parent
DIGEST = "fd0ae05f4060cc8561a1409a49ac325c1c8766f104093b01e32d957984ea4056"


def load_cases():
    data = (HERE / "continuation-cases.json").read_bytes()
    if hashlib.sha256(data).hexdigest() != DIGEST:
        raise ValueError("unexpected test data")
    return json.loads(data)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", type=Path, required=True)
    args = parser.parse_args()
    if not (sys.flags.isolated and sys.dont_write_bytecode and platform.machine() == "arm64" and
            platform.system() == "Darwin" and subprocess.check_output(
                ["/usr/sbin/sysctl", "-n", "hw.model"], text=True).startswith("VirtualMac")):
        raise RuntimeError("needs the dedicated Apple Silicon guest")
    cases = load_cases()
    path = HERE.parents[2] / "local_ai" / "continuation.py"
    spec = importlib.util.spec_from_file_location("letter_continuation", path)
    worker = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(worker)
    common = worker.sibling()
    before = time.monotonic()
    model = worker.Model(common, args.model_dir)
    event = threading.Event()
    def generate(prefix, scope):
        first = []
        if not worker.eligible(common, prefix):
            raise ValueError("input rejected")
        deadline = time.monotonic()+worker.LIFETIME
        options, timing = model.generate(prefix, scope, event, deadline,
                                         lambda values, times: first.append((values, times)))
        if time.monotonic() >= deadline or len(timing)!=4 or not timing[0]:
            raise RuntimeError("expired result")
        if any(not worker.acceptable(prefix,v) for v in options):
            raise ValueError("unsafe output")
        if first and first[0][0] != options[:len(first[0][0])]:
            raise ValueError("reordered first-stage reply")
        return {"choices": options, "initial": len(first[0][0]) if first else 0,
                "firstUs": first[0][1][3] if first else timing[3] if options else None,
                "tokens": timing[0], "kept": timing[1], "tokenUs": timing[2], "elapsedUs": timing[3]}
    model.prime()
    print(json.dumps(dict(corpus=DIGEST, runtime="MLX", metal=bool(model.metal),
                          initUs=int((time.monotonic()-before)*1e6),
                          worker=hashlib.sha256(path.read_bytes()).hexdigest())),flush=True)
    def line(value):
        print(json.dumps(value,ensure_ascii=False,separators=(",",":")),flush=True)
    # Alternate the order by document. Do not keep answers in the cache.
    for case, (_, sentence) in enumerate(cases):
        scope = (f"{case+1:032x}", "工作联系函", "body")
        for cached in ([False,True] if case % 2 == 0 else [True,False]):
            model.clear()
            for pos in (5,6,7,8):
                if not cached:
                    model.clear()
                row=generate(sentence[:pos],scope)
                if (not cached or pos==5) and row["kept"]:
                    raise RuntimeError("unexpected cache state")
                line(dict(case=case,pos=pos,mode="kv" if cached else "full",**row))
    # A branch after deletion must track only the common verified token prefix.
    for i,(change,scope_id,field,text) in enumerate([
        ("original",1,"body","地库给水管线巡查"),
        ("erase",1,"body","地库给水管"),
        ("replace",1,"body","地库给水泵"),
        ("newDraft",2,"body","地库给水泵"),
        ("newField",2,"title","地库给水泵"),
        ("newLanguage",3,"title","地库给水泵")
    ]):
        scope=(f"{scope_id:032x}", "工作联系函",field)
        row=generate(text,scope)
        if bool(row["kept"]) != (i in (1,2)):
            raise RuntimeError("cache isolation")
        line(dict(scopeTest=change,**row))
    usage=resource.getrusage(resource.RUSAGE_SELF)
    line(dict(maxRSSBytes=usage.ru_maxrss,cpuUserS=usage.ru_utime,cpuSysS=usage.ru_stime))


if __name__=="__main__":
    main()
