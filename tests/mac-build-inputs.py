"""Check Mac command construction on Linux. No compiler, signing or GUI."""
from collections import Counter
import importlib.util
import os
from pathlib import Path
import shlex
import stat
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


builder = load("swift_build", "packaging/swift_build.py")
assets = load("mac_bundle_assets", "packaging/mac_bundle_assets.py")
installer = load("mac_installer", "packaging/mac-installer.py")
peer = load("build_peer", "packaging/build_peer.py")
probe = load("mac_probe", "tests/layout/mac-probe.py")
sources = Counter(builder.SOURCES)
for name in ("NativeFilingSQLite", "NativeSemanticCompletion", "NativeBodyBridge", "NativeBodyInput", "NativeBodyDelta",
             "DocumentCenter", "DocumentCenterFiles", "MacCenterHost"):
    assert sources[f"packaging/{name}.swift"] == 1, name


def check_sources(label, args):
    files = Counter("packaging/main.swift" if arg == "$base/main.swift" else arg
                    for arg in args if arg.endswith(".swift"))
    assert files == sources, (label, "missing", sources-files, "extra", files-sources)


# The PR agent uses a private umask. Neither it nor a normal build should
# leak that choice into installed resources, touch outside files or sign sidecars.
def check_assets(root):
    source = root / "model"
    metadata = source / "metadata.json"
    nested = source / "layers" / "coremldata.bin"
    nested.parent.mkdir(parents=True)
    metadata.write_bytes(b"{}")
    nested.write_bytes(bytes(range(256)))
    before = metadata.stat().st_mode
    attr = "user.lettermodel.fixture"
    if hasattr(os, "setxattr"):
        os.setxattr(metadata, attr, b"synthetic")

    app = root / "Mock.app"
    seal = app / "Contents" / "_CodeSignature" / "CodeResources"
    seal.parent.mkdir(parents=True)
    seal.write_bytes(b"synthetic seal")
    output = app / "Contents" / "DocKindModel.mlmodelc"
    assets.stage_model(source, output)
    assets.finish_signature(app)
    if hasattr(os, "setxattr"):
        assert os.getxattr(metadata, attr) == b"synthetic"
        assert attr not in os.listxattr(output / metadata.name)
    for item in (output, output / "layers", seal.parent):
        assert stat.S_IMODE(item.stat().st_mode) == 0o755
    for item in (metadata, nested):
        dest = output / item.relative_to(source)
        assert stat.S_IMODE(dest.stat().st_mode) == 0o644
        assert item.read_bytes() == dest.read_bytes()
    assert seal.read_bytes() == b"synthetic seal" and stat.S_IMODE(seal.stat().st_mode) == 0o644
    raises(FileExistsError, assets.stage_model, source, output)
    for name, create in [
        ("._metadata.json", lambda p: p.touch()),
        ("link", lambda p: p.symlink_to(metadata)),
        ("hard", lambda p: os.link(metadata, p)),
        ("pipe", os.mkfifo),
    ]:
        extra = source / name
        create(extra)
        raises(ValueError, assets.stage_model, source, root / name)
        extra.unlink()
    seal.unlink()
    for create in (lambda: seal.symlink_to(metadata), lambda: os.link(metadata, seal)):
        create()
        raises(ValueError, assets.finish_signature, app)
        seal.unlink()
    assert metadata.stat().st_mode == before


raises = unittest.TestCase().assertRaises
for mask in (0o022, 0o077):
    previous = os.umask(mask)
    try:
        with tempfile.TemporaryDirectory() as tmp:
            check_assets(Path(tmp))
    finally:
        current = os.umask(previous)
        assert current == mask
print("PASS model and code seal staging, restricted umask, no overwrites, hidden/linked/special inputs rejected")


# Every build path must stop before calling tools or touching caches. Rosetta
# reports x86_64 to the running process even on Apple Silicon hardware.
with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {}, clear=True), \
        patch.object(builder.subprocess, "run") as command:
    root = Path(tmp)
    target = root / "LetterAssistant"
    notice = root / "Go-LICENSE.txt"
    for system, machine, arch in (("Darwin", "x86_64", "arm64"), ("Linux", "arm64", "arm64"),
                                  ("Darwin", "arm64", "x86_64"), ("Darwin", "arm64", "amd64"),
                                  ("Darwin", "arm64", "both")):
        with patch("platform.system", return_value=system), patch("platform.machine", return_value=machine):
            raises(ValueError, builder.compiler_inputs, arch)
            raises(ValueError, builder.build, arch, target, root)
            with patch.dict(os.environ, LETTER_SWIFT_OBJECT_CACHE=tmp):
                raises(ValueError, builder.build, arch, target, root)
            raises(SystemExit, peer.build, "darwin", arch, target, notice)
            raises(ValueError, installer.check_new_component, root/f"LetterAssistant-9.9.9-macOS-{arch}.pkg", root)
    command.assert_not_called()
    assert not list(root.iterdir())
    with patch("platform.system", return_value="Darwin"), patch("platform.machine", return_value="arm64"):
        with patch.object(peer.subprocess, "check_output", return_value="darwin\namd64\n"):
            raises(SystemExit, peer.build, "darwin", "arm64", target, notice)
        command.assert_not_called()
        with patch.object(installer, "run", side_effect=[b"", b"arm64", b"x86_64"]):
            raises(ValueError, installer.check_new_component, root/"LetterAssistant-9.9.9-macOS-arm64.pkg", root)
        with patch.object(builder, "output", return_value="arm64 x86_64"):
            raises(RuntimeError, builder.check_executable, target)
    for arch in ("x86_64", "arm64"):
        old = root/f"LetterAssistant-1.6.18-macOS-{arch}.pkg"
        old.touch()
        with patch.object(sys, "argv", ["mac-installer.py", str(old), "--verify"]), \
                patch.object(installer, "verify") as verify, patch.object(installer, "check_new_component") as create:
            with patch("builtins.print"):
                installer.main()
            create.assert_not_called()
            verify.assert_called_once()
            assert verify.call_args.kwargs["arm_only"] is False
    for version, flags in (("1.6.18", []), ("1.6.19", ["--verify"])):
        intel = root/f"LetterAssistant-{version}-macOS-x86_64.pkg"
        intel.touch()
        with patch.object(sys, "argv", ["mac-installer.py", str(intel), *flags]):
            raises(ValueError, installer.main)
    command.assert_not_called()
    # Preserve the non-Mac Go mapping including Windows 32-bit and x64 aliases.
    assert {arch: peer.TARGETS[arch] for arch in ("x86", "x64", "amd64", "x86_64", "arm64")} == {
        "x86": "386", "x64": "amd64", "amd64": "amd64", "x86_64": "amd64", "arm64": "arm64"}

# Exercise the real direct and cached link builders with stubbed compiler probes.
with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {}, clear=True), \
        patch("platform.system", return_value="Darwin"), patch("platform.machine", return_value="arm64"), \
        patch.object(builder, "run") as run, patch.object(builder, "output", return_value="arm64"):
    target = Path(tmp) / "LetterAssistant"
    builder.build("arm64", target, Path(tmp))
    direct = run.call_args.args[0]
    check_sources("direct", direct)
    assert direct[direct.index("-target")+1] == "arm64-apple-macos26.0"
    assert direct.count("-lsqlite3") == 1, direct
    os.environ["LETTER_SWIFT_OBJECT_CACHE"] = tmp
    with patch.object(builder, "valid", return_value=True):
        builder.build("arm64", target, Path(tmp))
    cached = run.call_args.args[0]
    assert cached[cached.index("-target")+1] == "arm64-apple-macos26.0"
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
print(f"PASS native arm64 guards, historical verification routing, {len(sources)} Swift sources, direct/cached links, NativeQA/DesktopQA, probe sources and three bridge lifecycles (no compiler)")
