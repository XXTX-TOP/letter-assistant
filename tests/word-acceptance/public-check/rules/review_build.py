"""Build the private, fully local review page using the same JS module as the CLI."""
import argparse
import base64
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def sha(text):
    return base64.b64encode(hashlib.sha256(text.encode()).digest()).decode("ascii")


def render():
    modules = ["common", "fields", "body", "annexes", "pages", "index", "examples", "cases", "review-page"]
    captured = json.loads((HERE / "recordings.json").read_bytes())
    data = json.dumps(captured, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    code = ["(()=>{'use strict';", "const modules=Object.create(null);",
            "const require=k=>modules[k].exports;",
            "modules['./recordings.json']={exports:" + data + "};"]
    for name in modules:
        script = (HERE / (name + ".js")).read_text(encoding="utf-8")
        code.append("((module)=>{\n" + script + "\n})(modules['./" + name + "']={exports:{}});")
    source = "\n".join(code + ["})();"])
    if "</script" in source.lower():
        raise ValueError("Unexpected closing script")
    template = (HERE / "review.html").read_text(encoding="utf-8")
    style = template.split("<style>")[1].split("</style>")[0]
    page = template.replace("STYLE_HASH",sha(style)).replace("SCRIPT_HASH",sha(source))
    return page.replace("/* LA01_BUNDLE */",source).encode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    with args.output.open("xb") as dest:
        dest.write(render())
    print(hashlib.sha256(args.output.read_bytes()).hexdigest())
