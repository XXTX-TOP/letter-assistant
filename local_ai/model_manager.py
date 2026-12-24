"""Explicit GUI installation worker; no document text is accepted.

Runtime and model installation use separate private staging locations; only
the chosen model's pinned assets are published after full verification.
"""
import argparse
import ctypes
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import platform
import shutil
import signal
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request

HERE = Path(__file__).resolve().parent
SPEC = json.loads((HERE / "qwen_runtime.json").read_text())
MODULE = importlib.util.spec_from_file_location("letter_qwen_review", HERE / "qwen.py")
qwen = importlib.util.module_from_spec(MODULE)
MODULE.loader.exec_module(qwen)
LOCK = HERE / "requirements-macos-arm64-py312.txt"
HOME = Path.home()
ACTIVE_CHILD = None


def emit(phase, **data):
    print(json.dumps({"phase": phase, **data}), flush=True)


def fail(code):
    raise qwen.Rejected(code)


def interrupted(_signum, _frame):
    raise KeyboardInterrupt()


def model_destination(model, home=HOME):
    if model not in qwen.MODELS:
        fail("unknown_model")
    return home / (".letter-" + model + "-model")


def trusted_url(url):
    value = urllib.parse.urlsplit(url)
    host = value.hostname or ""
    return (value.scheme == "https" and not value.username and not value.password and
            (host == "huggingface.co" or host.endswith(".huggingface.co") or host.endswith(".hf.co")))


class VerifiedRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not trusted_url(newurl):
            fail("unsafe_redirect")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def opener():
    # Do not inherit a proxy or authenticate from the user's environment.
    return urllib.request.build_opener(urllib.request.ProxyHandler({}), VerifiedRedirect())


def download_asset(manifest, name, target, downloaded, total, fetch):
    entry = manifest["files"][name]
    if Path(name).name != name or name.startswith("."):
        fail("invalid_manifest_file")
    expected = entry["size"]
    url = ("https://huggingface.co/" + manifest["repository"] + "/resolve/" +
           manifest["revision"] + "/" + urllib.parse.quote(name) + "?download=true")
    if not trusted_url(url):
        fail("unsafe_download_source")
    count = 0
    with fetch.open(urllib.request.Request(url, headers={"User-Agent": "LetterAssistant-ModelManager"}), timeout=45) as response:
        if not trusted_url(response.geturl()):
            fail("unsafe_redirect")
        with target.open("xb") as handle:
            while chunk := response.read(1024 * 1024):
                count += len(chunk)
                if count > expected:
                    fail("model_size_mismatch")
                handle.write(chunk)
                emit("download", done=downloaded + count, total=total)
    if count != expected:
        fail("model_size_mismatch")
    qwen.file_digest(target, entry)
    return count


def publish_directory(source, destination):
    # Darwin renamex_np with RENAME_EXCL refuses replacing an existing
    # destination even if another process created it after the precheck.
    if destination.exists() or destination.is_symlink():
        fail("destination_exists")
    if sys.platform == "darwin":
        libc = ctypes.CDLL(None, use_errno=True)
        rename = libc.renamex_np
        rename.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]
        rename.restype = ctypes.c_int
        if rename(os.fsencode(source), os.fsencode(destination), 0x00000004) != 0:
            fail("atomic_publish_failed")
    else:
        # Linux only exercises synthetic unit tests; installer CLI requires Mac.
        source.rename(destination)


def install_model(model, destination, manifest=None, fetch=None, staging=None):
    manifest = manifest or qwen.MODELS[model]
    if destination.exists() or destination.is_symlink():
        fail("destination_exists")
    total = sum(entry["size"] for entry in manifest["files"].values())
    # Leave room for full download and a conservative margin; no duplicate
    # copy is required during atomic publication.
    if shutil.disk_usage(destination.parent).free < total + (2 * 1024**3 if qwen.is_deepseek(manifest) else 128 * 1024**2):
        fail("insufficient_disk")
    with tempfile.TemporaryDirectory(prefix=".letter-qwen-model-install-", dir=staging or destination.parent) as temporary:
        stage = Path(temporary) / "assets"
        stage.mkdir(mode=0o700)
        client = fetch or opener()
        done = 0
        for name in manifest["files"]:
            done += download_asset(manifest, name, stage / name, done, total, client)
            (stage / name).chmod(0o600)
        emit("verify", done=done, total=total)
        qwen.verify_model(stage, manifest)
        publish_directory(stage, destination)
    emit("done", done=total, total=total)


def import_model(model, source, destination, staging=None):
    manifest = qwen.MODELS[model]
    if destination.exists() or destination.is_symlink():
        fail("destination_exists")
    qwen.verify_model(source, manifest, strict=False)
    total = sum(entry["size"] for entry in manifest["files"].values())
    if shutil.disk_usage(destination.parent).free < total + (2 * 1024**3 if qwen.is_deepseek(manifest) else 128 * 1024**2):
        fail("insufficient_disk")
    with tempfile.TemporaryDirectory(prefix=".letter-qwen-model-install-", dir=staging or destination.parent) as temporary:
        stage = Path(temporary) / "assets"
        stage.mkdir(mode=0o700)
        done = 0
        for name, entry in manifest["files"].items():
            with (source / name).open("rb") as src, (stage / name).open("xb") as dst:
                while chunk := src.read(1024 * 1024):
                    dst.write(chunk)
                    done += len(chunk)
                    if done > total:
                        fail("model_size_mismatch")
                    emit("import", done=done, total=total)
            (stage / name).chmod(0o600)
        emit("verify", done=done, total=total)
        qwen.verify_model(stage, manifest)
        publish_directory(stage, destination)
    emit("done", done=total, total=total)


def run_locked_pip():
    global ACTIVE_CHILD
    # Invoked by the verified portable Python, installed only in its private
    # staging directory. Never install packages into system/user Python.
    if sys.platform != "darwin" or platform.machine() != "arm64" or platform.python_version() != SPEC["version"]:
        fail("runtime_platform_mismatch")
    python = Path(sys.executable).resolve()
    root = python.parents[2]
    if root.name != "runtime" or not root.parent.name.startswith(".letter-qwen-runtime-install-") or root.parent.parent != HOME.resolve():
        fail("invalid_runtime_staging")
    if python != root / "python/bin/python3.12":
        fail("invalid_runtime_staging")
    target = root / "python/lib/python3.12/site-packages"
    if not target.is_dir():
        fail("invalid_runtime_staging")
    env = {"HOME": str(HOME), "PATH": "/usr/bin:/bin", "PYTHONNOUSERSITE": "1", "PIP_NO_INPUT": "1"}
    command = [str(python), "-I", "-B", "-m", "pip", "--isolated", "install",
               "--index-url", "https://pypi.org/simple", "--require-hashes",
               "--only-binary=:all:", "--disable-pip-version-check", "--no-cache-dir",
               "--target", str(target), "-r", str(LOCK)]
    emit("dependencies")
    child = subprocess.Popen(command, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                             stderr=subprocess.DEVNULL, start_new_session=True)
    ACTIVE_CHILD = child
    try:
        if child.wait() != 0:
            fail("dependency_install_failed")
    except KeyboardInterrupt:
        if child.poll() is None:
            os.killpg(child.pid, signal.SIGTERM)
            try:
                child.wait(timeout=3)
            except subprocess.TimeoutExpired:
                os.killpg(child.pid, signal.SIGKILL)
                child.wait()
        raise
    finally:
        ACTIVE_CHILD = None
    emit("verify_runtime")
    qwen.runtime_check()
    check = subprocess.run([str(python), "-I", "-B", "-m", "pip", "check"], env=env,
                           stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60)
    if check.returncode:
        fail("dependency_check_failed")
    marker = {"id": SPEC["id"], "lock_sha256": hashlib.sha256(LOCK.read_bytes()).hexdigest()}
    with (root / ".letter-runtime-ready").open("x") as handle:
        json.dump(marker, handle, sort_keys=True)
    emit("done")


def main(argv=None):
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("prepare-runtime")
    for name in ("install-model", "verify-model", "import-model"):
        child = sub.add_parser(name)
        child.add_argument("--model", choices=tuple(qwen.MODELS), required=True)
        if name in ("install-model", "import-model"):
            child.add_argument("--staging", type=Path, required=True)
        if name == "import-model":
            child.add_argument("--source", type=Path, required=True)
    args = parser.parse_args(argv)
    signal.signal(signal.SIGTERM, interrupted)
    try:
        if sys.platform != "darwin" or platform.machine() != "arm64":
            fail("apple_silicon_required")
        if args.command in ("install-model","import-model"):
            staging=args.staging
            if (not staging.is_dir() or staging.is_symlink() or staging.resolve().parent != HOME.resolve()
                or not staging.name.startswith(".letter-qwen-model-session-")):
                fail("invalid_model_staging")
        if args.command == "prepare-runtime":
            run_locked_pip()
        elif args.command == "install-model":
            qwen.runtime_check()
            install_model(args.model, model_destination(args.model), staging=staging)
        elif args.command == "import-model":
            import_model(args.model, args.source, model_destination(args.model), staging=staging)
        else:
            emit("verify")
            qwen.verify_model(model_destination(args.model), qwen.MODELS[args.model])
            emit("done")
        return 0
    except KeyboardInterrupt:
        emit("error", code="cancelled")
        return 130
    except qwen.Rejected as exc:
        emit("error", code=exc.args[0])
    except (OSError, ValueError):
        emit("error", code="local_asset_or_network_error")
    except Exception:
        emit("error", code="installation_failed")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
