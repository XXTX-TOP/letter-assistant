"""Cache optimised Swift object files only for exact compiler inputs.

The caller always links a new executable and packages/signs it separately.
No signed binaries, app bundles or private data belong in the cache.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
SOURCES = (
    "packaging/main.swift", "packaging/MacWorkspace.swift", "packaging/WorkspaceLabels.swift",
    "packaging/DocumentCenter.swift", "packaging/DocumentCenterFiles.swift", "packaging/MacCenterHost.swift",
    "packaging/MacInspector.swift", "packaging/NativeHelp.swift",
    "packaging/WordAddin.swift", "packaging/Updates.swift",
    "packaging/NativeSpotlight.swift",
    "packaging/NativeBodyDelta.swift", "packaging/NativeBodyInput.swift", "packaging/NativeBodyBridge.swift",
    "packaging/NativeFormControl.swift", "packaging/NativeFormBridge.swift",
    "packaging/NativeMedia.swift", "packaging/NativeFiles.swift",
    "packaging/LayoutProof.swift", "packaging/NativePeer.swift",
    "packaging/VaultStore.swift", "packaging/NativeVault.swift", "packaging/NativeQuickLook.swift", "packaging/NativeAI.swift", "packaging/NativeThumbnails.swift", "packaging/NativeFileIntegrity.swift", "packaging/NativeLanguage.swift", "packaging/NativeSpeech.swift", "packaging/NativeDocKind.swift", "packaging/NativeModelManager.swift", "packaging/NativeSemanticCompletion.swift", "packaging/OFDReader.swift", "packaging/NativePDFReview.swift", "packaging/NativeOfficeLinks.swift",
    "packaging/NativeFilingSQLite.swift",
)
PERSONAL = os.environ.get("LETTER_PERSONAL_PREVIEW") == "1"
if PERSONAL:
    if os.environ.get("LETTER_PREVIEW") != "1":
        raise SystemExit("Personal defaults require an independent preview build")
    SOURCES += ("packaging/PersonalPreview.swift",)
MODULE = "LetterAssistant"
SCHEMA = "letter-swift-objects-v1"


def run(args):
    subprocess.run(args, cwd=ROOT, check=True)


def output(args):
    return subprocess.check_output(args, cwd=ROOT, text=True).strip()


def sha(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def hash_json(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def require_native(arch):
    if arch != "arm64" or platform.system() != "Darwin" or platform.machine() != "arm64":
        raise ValueError("Mac builds require native Apple Silicon (arm64), without Rosetta")


def compiler_inputs(arch):
    require_native(arch)
    sdk = output(["xcrun", "--sdk", "macosx", "--show-sdk-path"])
    swift = output(["xcrun", "--sdk", "macosx", "--find", "swiftc"])
    common = ["-sdk", sdk, "-target", arch + "-apple-macos26.0", "-module-name", MODULE,
              "-framework", "Cocoa", "-framework", "WebKit"]
    link_flags = [*common, "-lsqlite3"]
    compile_flags = ["-parse-as-library", "-O", *common, "-emit-object"]
    if PERSONAL:
        compile_flags.extend(["-D", "LETTER_PERSONAL_PREVIEW"])
    identity = {
        "schema": SCHEMA, "host": platform.machine(), "target": arch,
        "xcode": output(["xcodebuild", "-version"]), "swift": swift,
        "swiftVersion": output([swift, "--version"]), "sdk": sdk,
        "sdkVersion": output(["xcrun", "--sdk", "macosx", "--show-sdk-version"]),
        "sdkBuild": output(["xcrun", "--sdk", "macosx", "--show-sdk-build-version"]),
        "developerDir": os.environ.get("DEVELOPER_DIR", ""),
        "toolchains": os.environ.get("TOOLCHAINS", ""),
        "compileFlags": compile_flags, "linkFlags": link_flags,
        # Swift #file macros may include the checkout path.
        "sourceRoot": str(ROOT),
    }
    toolchain = hash_json(identity)
    source_hashes = {name: sha(ROOT / name) for name in SOURCES}
    inputs = {"toolchain": toolchain, "sources": source_hashes,
              "helper": sha(Path(__file__)), "orderedSources": SOURCES}
    return swift, link_flags, compile_flags, toolchain, hash_json(inputs)


def object_names():
    return [f"{index:02d}-{Path(source).stem}.o" for index, source in enumerate(SOURCES)]


def valid(directory, key, arch):
    if arch != "arm64":
        return False
    # Reject missing, unexpected, symlinked or damaged object files.
    try:
        manifest_path = directory / "manifest.json"
        if directory.is_symlink() or manifest_path.is_symlink():
            return False
        manifest = json.loads(manifest_path.read_text())
        if manifest["key"] != key or set(manifest["objects"]) != set(object_names()):
            return False
        if set(p.name for p in directory.iterdir()) != set(object_names()) | {"manifest.json"}:
            return False
        for name in object_names():
            path = directory / name
            if not path.is_file() or path.is_symlink() or sha(path) != manifest["objects"][name]:
                return False
            if output(["lipo", "-archs", str(path)]) != arch:
                return False
        return True
    except (OSError, KeyError, TypeError, ValueError, subprocess.CalledProcessError):
        return False


def build(arch, destination, local_modules):
    cache_base = os.environ.get("LETTER_SWIFT_OBJECT_CACHE")
    if not cache_base:
        require_native(arch)
        # Preserve the ordinary one-shot compilation when caching is not requested.
        guard_flags = ["-D", "LETTER_PERSONAL_PREVIEW"] if PERSONAL else []
        run(["swiftc", "-parse-as-library", *guard_flags, "-O", "-target", arch + "-apple-macos26.0",
             "-module-cache-path", str(local_modules), "-framework", "Cocoa", "-framework", "WebKit",
             *SOURCES, "-lsqlite3", "-o", str(destination)])
        check_executable(destination)
        return

    swift, link_flags, compile_flags, toolchain, key = compiler_inputs(arch)
    cache = Path(cache_base).resolve()
    cache.mkdir(parents=True, exist_ok=True)
    entry = cache / key
    # A module cache is compiler/SDK/target-specific; never share across architectures.
    modules = Path(os.environ.get("LETTER_SWIFT_CACHE", str(local_modules))).resolve()
    modules.mkdir(parents=True, exist_ok=True)
    start = time.monotonic()
    if valid(entry, key, arch):
        print(f"Swift object cache HIT: {len(SOURCES)} objects ({key[:12]})", flush=True)
    else:
        print(f"Swift object cache MISS: compiling {len(SOURCES)} Swift sources ({key[:12]})", flush=True)
        if entry.is_symlink():
            entry.unlink()
        elif entry.exists():
            shutil.rmtree(entry)
        # The output map follows the exact input paths passed to swiftc.
        # The compiler emits one object per primary file, preserving the
        # existing default optimised compilation mode and module identity.
        with tempfile.TemporaryDirectory(prefix="swift-compile-", dir=cache) as tmp:
            work = Path(tmp)
            objects = work / "objects"
            objects.mkdir()
            file_map = work / "output-map.json"
            file_map.write_text(json.dumps({
                source: {"object": str(objects / name)}
                for source, name in zip(SOURCES, object_names())
            }))
            run([swift, *compile_flags, "-module-cache-path", str(modules),
                 "-output-file-map", str(file_map), *SOURCES])
            manifest = {"key": key, "objects": {name: sha(objects / name) for name in object_names()}}
            (objects / "manifest.json").write_text(json.dumps(manifest, sort_keys=True) + "\n")
            if not valid(objects, key, arch):
                raise RuntimeError("Swift compilation produced invalid objects")
            objects.rename(entry)
        print(f"Swift cached compilation seconds: {time.monotonic()-start:.3f}", flush=True)
    link_start = time.monotonic()
    # Re-link on every invocation (including resource-only edits).
    run([swift, *link_flags, *(str(entry / name) for name in object_names()),
         "-o", str(destination)])
    print(f"Swift fresh link seconds: {time.monotonic()-link_start:.3f}", flush=True)
    check_executable(destination)


def check_executable(destination):
    if output(["lipo", "-archs", str(destination)]) != "arm64":
        raise RuntimeError("Wrong architecture in linked Swift executable")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("arch", choices=("arm64",))
    parser.add_argument("--keys", action="store_true")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--module-cache", type=Path)
    args = parser.parse_args()
    if args.keys:
        _, _, _, toolchain, key = compiler_inputs(args.arch)
        print(f"toolchain={toolchain}\nobjects={key}")
    elif args.output and args.module_cache:
        build(args.arch, args.output, args.module_cache)
    else:
        parser.error("specify --keys or --output and --module-cache")


if __name__ == "__main__":
    main()
