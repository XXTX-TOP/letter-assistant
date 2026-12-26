"""Check Mac command construction on Linux. No compiler, signing or GUI."""
from collections import Counter
import importlib.util
import os
from pathlib import Path
import shlex
import tempfile
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


builder = load("swift_build", "packaging/swift_build.py")
probe = load("mac_probe", "tests/layout/mac-probe.py")
sources = Counter(builder.SOURCES)
for name in ("NativeFilingSQLite", "NativeSemanticCompletion", "NativeBodyBridge", "NativeBodyInput", "NativeBodyDelta"):
    assert sources[f"packaging/{name}.swift"] == 1, name


def check_sources(label, args):
    files = Counter("packaging/main.swift" if arg == "$base/main.swift" else arg
                    for arg in args if arg.endswith(".swift"))
    assert files == sources, (label, "missing", sources-files, "extra", files-sources)


# Exercise the real direct and cached link builders with stubbed compiler probes.
with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {}, clear=True), \
        patch.object(builder, "run") as run, patch.object(builder, "output", return_value="arm64"):
    target = Path(tmp) / "LetterAssistant"
    builder.build("arm64", target, Path(tmp))
    direct = run.call_args.args[0]
    check_sources("direct", direct)
    assert direct.count("-lsqlite3") == 1, direct
    os.environ["LETTER_SWIFT_OBJECT_CACHE"] = tmp
    with patch.object(builder, "valid", return_value=True):
        builder.build("arm64", target, Path(tmp))
    cached = run.call_args.args[0]
    assert cached.count("-lsqlite3") == 1, cached
    assert Counter(Path(arg).name for arg in cached if arg.endswith(".o")) == Counter(builder.object_names())
    _, _, compile_flags, _, _ = builder.compiler_inputs("arm64")
    assert "-lsqlite3" not in compile_flags, compile_flags

# Match the application link itself, not a different swiftc unit-test invocation.
for script, executable in [("native.sh", "NativeQA"), ("desktop.sh", "DesktopQA")]:
    lines = (ROOT / "tests" / script).read_text().replace("\\\n", " ").splitlines()
    [link] = [shlex.split(line) for line in lines if line.startswith("swiftc ")
              and shlex.split(line)[-1] == "$base/" + executable]
    check_sources(executable, link)
    assert link.count("-lsqlite3") == 1, executable
check_sources("layout probe", [str(p.relative_to(ROOT)) for p in probe.production_sources()])
main = (ROOT / "packaging/main.swift").read_text()
for obj, channel in [("semanticCompletion", "letterSemantic"), ("filingSQLite", "filingSQLiteMetadata"), ("nativeBody", "nativeBody")]:
    assert main.count(f'addScriptMessageHandler({obj},contentWorld:.page,name:"{channel}")') == 1, channel
    for hook in ("didCommit navigation:", "func applicationWillTerminate(", "func webViewWebContentProcessDidTerminate("):
        block = main.split(hook, 1)[1].split("\n    }", 1)[0]
        shutdown = "nativeBody?.pageLost()" if obj == "nativeBody" else obj + ".stop()"
        assert shutdown in block, (hook, obj)
assert "PREVIEW_TEXTKIT" not in main
assert main.count("nativeBody?.bind(to:web,editMenu:edit)") == 1
assert main.count("if nativeBody?.presented == true") == 2
assert 'if #available(macOS 14.0, *) {\n            let nativeBody = NativeBodyBridge(page: page)' in main
print(f"PASS {len(sources)} Swift sources, direct/cached links, NativeQA/DesktopQA, probe sources and three bridge lifecycles (no compiler)")
