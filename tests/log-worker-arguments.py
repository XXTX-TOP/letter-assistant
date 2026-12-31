"""Exercise the production Swift option builder and both real parsers, without loading weights."""
import argparse
import ast
import contextlib
import io
from pathlib import Path
import platform
import subprocess
import sys
import tempfile
from unittest.mock import patch

def parse(module,args):
    tree=ast.parse(Path("local_ai",module+".py").read_text(encoding="utf-8"))
    main=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=="main")
    # Execute only argparse declarations and parse_args, never the loader or inference.
    stop=next(i for i,n in enumerate(main.body) if isinstance(n,ast.Assign)
              and isinstance(n.value,ast.Call) and isinstance(n.value.func,ast.Attribute)
              and n.value.func.attr=="parse_args")
    entry=ast.Module(body=main.body[:stop+1],type_ignores=[])
    scope={"Path":Path,"argparse":argparse,"argv":None}
    with patch.object(sys,"argv",[module+".py",*args]):
        exec(compile(entry,"<arguments>","exec"),scope)
    return scope["args"]

if platform.system()!="Darwin" or platform.machine()!="arm64":
    raise SystemExit("Requires the authorized Apple Silicon test environment")
src=Path("packaging/NativeSemanticCompletion.swift").read_text()
a=src.index("enum SemanticWorkerArguments {")
swift=src[a:src.index("\n}",a)+2]
assert src.count("SemanticWorkerArguments.options(direct:direct,directory:config.model.path)")==1
assert 'direct ? "continuation.py":"completion.py"' in src
folder="合成路径 with spaces"
with tempfile.TemporaryDirectory(prefix="worker-options-") as tmp:
    root=Path(tmp)
    code=root/"check.swift"
    code.write_text(swift+'\nfor arg in SemanticWorkerArguments.options(direct:CommandLine.arguments[1]=="yes",directory:CommandLine.arguments[2]){print(arg)}\n')
    exe=root/"check"
    subprocess.run(["swiftc","-module-cache-path",str(root/"modules"),str(code),"-o",str(exe)],check=True)
    for direct,module in ((False,"completion"),(True,"continuation")):
        args=subprocess.check_output([str(exe),"yes" if direct else "no",folder],text=True).splitlines()
        parsed=parse(module,args)
        assert parsed.model_dir==Path(folder)
        assert vars(parsed)==({"model_dir":Path(folder)} if direct else {"model_dir":Path(folder),"stage_times":True})
        print("PASS",module,"with",args)
    with contextlib.redirect_stderr(io.StringIO()) as log:
        try:
            parse("continuation",[*args,"--stage-times"])
        except SystemExit as ex:
            assert ex.code==2 and "--stage-times" in log.getvalue()
        else:
            raise AssertionError("unsupported chooser option accepted")
    print("PASS negative control, no worker load, no model or document access")
