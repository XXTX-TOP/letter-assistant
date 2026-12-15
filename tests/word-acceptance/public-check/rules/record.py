"""Collect the already captured private references as synthetic JSON, never call Office."""
import argparse
import json
from pathlib import Path

from fixture import MANIFEST, load

HERE = Path(__file__).resolve().parent


def recording(reference, request):
    result = {"schema": "la01-readback/1", "manifest": MANIFEST}
    result["request"] = load(request, "request")
    for name in ("long", "date", "one", "notice"):
        result[name] = load(reference, name)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference", type=Path)
    parser.add_argument("request", type=Path)
    parser.add_argument("--create", type=Path, help="New JSON file. No overwriting.")
    args = parser.parse_args()
    data = recording(args.reference,args.request)
    if args.create:
        with args.create.open("x",encoding="utf-8") as f:
            json.dump(data,f,ensure_ascii=False,indent=2)
            f.write("\n")
    elif data != json.loads((HERE/"recordings.json").read_bytes()):
        raise ValueError("Input differs from the frozen synthetic records")
    print(json.dumps({k:v.get("docxSHA256") for k,v in data.items() if isinstance(v,dict)}))
