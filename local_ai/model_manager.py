"""Explicit GUI installation worker; no document text is accepted.

Runtime and model installation use separate private staging locations; only
the chosen model's pinned assets are published after full verification.
"""
import argparse
import ctypes
import hashlib
import http.client
import re
import importlib.util
import json
import os
from pathlib import Path
import platform
import shutil
import signal
import socket
import ssl
import subprocess
import sys
import tempfile
import urllib.error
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


def transient_network_error(error):
    # Network reads/opens only. Do not retry certificate failures, rejected
    # redirects, HTTP status failures, protocol violations or disk writes.
    if isinstance(error, urllib.error.HTTPError):
        return False
    if isinstance(error, urllib.error.URLError):
        error = error.reason
    if isinstance(error, socket.gaierror):
        return error.errno == socket.EAI_AGAIN
    return isinstance(error, (TimeoutError, ConnectionError,
                              http.client.IncompleteRead, ssl.SSLEOFError))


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
    # Keep only this transaction's exclusive private staging file. At most
    # three reconnects, always through the original pinned URL, not an old
    # expiring CDN URL. Every final byte must still match the pinned digest.
    with target.open("xb") as handle:
        for attempt in range(4):
            headers = {"User-Agent": "LetterAssistant-ModelManager", "Accept-Encoding": "identity"}
            if count:
                headers["Range"] = f"bytes={count}-"
            try:
                response = fetch.open(urllib.request.Request(url, headers=headers), timeout=45)
            except Exception as error:
                if not transient_network_error(error):
                    raise
                if attempt == 3:
                    fail("model_size_mismatch")
                continue
            with response:
                if not trusted_url(response.geturl()):
                    fail("unsafe_redirect")
                if response.headers.get("Content-Encoding", "identity").lower() != "identity":
                    fail("model_size_mismatch")
                range_header = response.headers.get("Content-Range")
                if count:
                    match = re.fullmatch(r"bytes ([0-9]+)-([0-9]+)/([0-9]+)", range_header or "")
                    if response.status != 206 or not match:
                        fail("model_size_mismatch")
                    start, end, size = map(int, match.groups())
                    if start != count or size != expected or not start <= end < expected:
                        fail("model_size_mismatch")
                    limit = end + 1
                else:
                    if response.status != 200 or range_header is not None:
                        fail("model_size_mismatch")
                    limit = expected
                length = response.headers.get("Content-Length")
                if length is not None and (
                    not re.fullmatch(r"[0-9]+", length) or int(length) != limit - count
                ):
                    fail("model_size_mismatch")

                # Keep all received partial bytes, but only advance after a
                # successful full write. Disk and verification errors are fatal.
                def write_chunk(chunk):
                    nonlocal count
                    if count + len(chunk) > limit:
                        fail("model_size_mismatch")
                    if handle.write(chunk) != len(chunk):
                        fail("model_size_mismatch")
                    count += len(chunk)
                    emit("download", done=downloaded + count, total=total)

                complete_response = False
                while True:
                    try:
                        chunk = response.read(1024 * 1024)
                    except http.client.IncompleteRead as error:
                        # HTTP framing supplies the exact bytes read before EOF.
                        if error.partial:
                            write_chunk(error.partial)
                        break
                    except Exception as error:
                        if not transient_network_error(error):
                            raise
                        break
                    if not chunk:
                        complete_response = count == limit
                        break
                    write_chunk(chunk)
                if complete_response and count == expected:
                    break
                # A fully sized but incompletely terminated response is not
                # trustworthy. Never request an impossible final byte range.
                if count == expected or attempt == 3:
                    fail("model_size_mismatch")
        else:
            fail("model_size_mismatch")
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
    if shutil.disk_usage(destination.parent).free < total + (4 * 1024**3 if qwen.is_kimi(manifest) else 2 * 1024**3 if qwen.is_deepseek(manifest) else 128 * 1024**2):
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
    if shutil.disk_usage(destination.parent).free < total + (4 * 1024**3 if qwen.is_kimi(manifest) else 2 * 1024**3 if qwen.is_deepseek(manifest) else 128 * 1024**2):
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
            if qwen.is_kimi(qwen.MODELS[args.model]) and qwen.deepseek_memory_bytes() < qwen.KIMI_MIN_MEMORY:
                fail("insufficient_memory")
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
