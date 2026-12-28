"""Explicit GUI installation worker; no document text is accepted.

Runtime and model installation use separate private staging locations; only
the chosen model's pinned assets are published after full verification.
"""
import argparse
import ctypes
import fcntl
import stat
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
import time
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
        os.fchmod(handle.fileno(), 0o600)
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


# Durable checkpoints are used only for the explicitly selected large Kimi
# model. Each complete segment is hashed before recording; no partial model
# is ever visible to inference. A cancel or transient outage preserves only
# this revision's private staging data; a later explicit download resumes.
KIMI_SEGMENT_BYTES = 32 * 1024**2
KIMI_SEGMENT_ATTEMPTS = 4


def private_resume_directory(path):
    try:
        path.mkdir(mode=0o700)
    except FileExistsError:
        pass
    info = path.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        fail("invalid_resume_state")


def private_resume_file(path, flags, mode=0o600):
    fd = os.open(path, flags | os.O_NOFOLLOW | os.O_NONBLOCK, mode)
    info = os.fstat(fd)
    if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077 or info.st_nlink != 1:
        os.close(fd)
        fail("invalid_resume_state")
    return fd


def checkpoint_write(path, state):
    # Temp siblings are private and exclusive. fsync data before recording
    # the checkpoint; a crash before atomic replace may leave an orphan tail.
    fd, temporary = tempfile.mkstemp(prefix=".checkpoint-", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(state, handle, sort_keys=True, separators=(",", ":"))
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def resume_checkpoint(part, checkpoint, manifest, name, segment_bytes):
    entry = manifest["files"][name]
    identity = {"revision": manifest["revision"], "repository": manifest["repository"],
                "name": name, "size": entry["size"], "sha256": entry["sha256"],
                "segment_bytes": segment_bytes}
    state = {**identity, "segments": []}
    # Never follow symlinks, trust arbitrary file names, or read unbounded JSON.
    if checkpoint.exists() or checkpoint.is_symlink():
        with os.fdopen(private_resume_file(checkpoint, os.O_RDONLY), "r", encoding="utf-8") as handle:
            try:
                raw = handle.read(1024 * 1024 + 1)
                if len(raw) > 1024 * 1024:
                    fail("invalid_resume_state")
                state = json.loads(raw)
            except (ValueError, UnicodeError):
                fail("invalid_resume_state")
        if not isinstance(state, dict) or set(state) != set(identity) | {"segments"} or any(state.get(k) != v for k, v in identity.items()) or not isinstance(state["segments"], list):
            fail("invalid_resume_state")
    fd = private_resume_file(part, os.O_RDWR | (os.O_CREAT if not state["segments"] else 0))
    with os.fdopen(fd, "r+b") as handle:
        count = 0
        if len(state["segments"]) > (entry["size"] + segment_bytes - 1) // segment_bytes:
            fail("invalid_resume_state")
        for segment in state["segments"]:
            expected = min(segment_bytes, entry["size"] - count)
            if (not isinstance(segment, dict) or set(segment) != {"size", "sha256"}
                    or type(segment["size"]) is not int or segment["size"] != expected
                    or not isinstance(segment["sha256"], str)
                    or not re.fullmatch(r"[0-9a-f]{64}", segment["sha256"])):
                fail("invalid_resume_state")
            data = handle.read(expected)
            if len(data) != expected or hashlib.sha256(data).hexdigest() != segment["sha256"]:
                fail("resume_digest_mismatch")
            count += expected
        # The only allowed unrecorded bytes are a partial segment from a crash.
        if os.fstat(handle.fileno()).st_size > min(entry["size"], count + segment_bytes):
            fail("invalid_resume_state")
        handle.truncate(count)
        handle.flush()
        os.fsync(handle.fileno())
    return state, count


def fetch_segment(url, start, end, size, client):
    headers = {"User-Agent": "LetterAssistant-ModelManager", "Accept-Encoding": "identity",
               "Range": f"bytes={start}-{end}"}
    with client.open(urllib.request.Request(url, headers=headers), timeout=45) as response:
        if not trusted_url(response.geturl()):
            fail("unsafe_redirect")
        if (response.status != 206 or response.headers.get("Content-Range") != f"bytes {start}-{end}/{size}"
                or response.headers.get("Content-Length") != str(end-start+1)
                or response.headers.get("Content-Encoding", "identity").lower() != "identity"):
            fail("invalid_segment_range")
        data = bytearray()
        while len(data) <= end-start:
            chunk = response.read(min(1024*1024, end-start+2-len(data)))
            if not chunk:
                break
            data.extend(chunk)
        if len(data) > end-start+1 or response.read(1):
            fail("invalid_segment_range")
        if len(data) != end-start+1:
            raise http.client.IncompleteRead(bytes(), end-start+1)
        return data


def segmented_asset(manifest, name, assets, work, client, downloaded, total, segment_bytes):
    entry = manifest["files"][name]
    target, part, checkpoint = assets / name, work / (name + ".partial"), work / (name + ".json")
    if Path(name).name != name or name.startswith(".") or not re.fullmatch(r"[0-9a-f]{64}", entry.get("sha256", "")):
        fail("invalid_manifest_file")
    if target.exists() or target.is_symlink():
        fd = private_resume_file(target, os.O_RDONLY)
        os.close(fd)
        qwen.file_digest(target, entry)
        if part.exists() or part.is_symlink():
            fail("invalid_resume_state")
        # A crash may have followed the atomic rename but preceded removal of
        # its checkpoint. The complete official digest above is authoritative.
        if checkpoint.exists() or checkpoint.is_symlink():
            fd = private_resume_file(checkpoint, os.O_RDONLY)
            os.close(fd)
            checkpoint.unlink()
        return entry["size"]
    # HF ordinary Git files may ignore Range. They are tiny and can use the
    # existing whole-file checked path, atomically retaining completed ones.
    if entry["size"] <= segment_bytes:
        if checkpoint.exists() or checkpoint.is_symlink():
            fail("invalid_resume_state")
        if part.exists() or part.is_symlink():
            fd = private_resume_file(part, os.O_RDONLY)
            os.close(fd)
            part.unlink()
        if shutil.disk_usage(work).free < total - downloaded + 4 * 1024**3:
            fail("insufficient_disk")
        try:
            count = download_asset(manifest,name,part,downloaded,total,client)
            part.chmod(0o600)
            publish_directory(part,target)
            return count
        finally:
            if part.exists():
                part.unlink()
    state, count = resume_checkpoint(part, checkpoint, manifest, name, segment_bytes)
    # Remaining space measured AFTER validating the staged bytes, not requiring
    # a second entire model on disk when resuming the first download.
    if shutil.disk_usage(work).free < total - downloaded - count + 4 * 1024**3:
        fail("insufficient_disk")
    url = ("https://huggingface.co/" + manifest["repository"] + "/resolve/" +
           manifest["revision"] + "/" + urllib.parse.quote(name) + "?download=true")
    if not trusted_url(url):
        fail("unsafe_download_source")
    with os.fdopen(private_resume_file(part, os.O_RDWR), "r+b") as handle:
        handle.seek(count)
        emit("download", done=downloaded+count, total=total)
        while count < entry["size"]:
            end = min(entry["size"], count+segment_bytes)-1
            for attempt in range(KIMI_SEGMENT_ATTEMPTS):
                try:
                    data = fetch_segment(url, count, end, entry["size"], client)
                    break
                except Exception as error:
                    if not (transient_network_error(error) or isinstance(error, urllib.error.HTTPError) and error.code in (408,429,500,502,503,504)):
                        raise
                    if attempt == KIMI_SEGMENT_ATTEMPTS-1:
                        fail("download_paused")
                    time.sleep(min(4, 2**attempt))
            if handle.write(data) != len(data):
                fail("model_size_mismatch")
            handle.flush()
            os.fsync(handle.fileno())
            state["segments"].append({"size":len(data), "sha256":hashlib.sha256(data).hexdigest()})
            checkpoint_write(checkpoint, state)
            count += len(data)
            emit("download", done=downloaded+count, total=total)
    qwen.file_digest(part, entry)
    # Under this install's exclusive flock: no overwrite, no external path,
    # final file hash verified above. If a crash interrupts publication, leave
    # it visibly incomplete (never eligible for model inference).
    publish_directory(part,target)
    if checkpoint.exists():
        checkpoint.unlink()
    return count


def install_kimi_segmented(destination, manifest, fetch=None, segment_bytes=KIMI_SEGMENT_BYTES):
    if destination.exists() or destination.is_symlink():
        fail("destination_exists")
    if not 1 <= segment_bytes <= KIMI_SEGMENT_BYTES:
        fail("invalid_resume_state")
    root = destination.parent / (".letter-kimilinear-resume-" + manifest["revision"])
    if not re.fullmatch(r"[a-zA-Z0-9-]{1,80}", manifest["revision"]):
        fail("invalid_manifest_file")
    private_resume_directory(root)
    lock = private_resume_file(root / "lock", os.O_CREAT | os.O_RDWR)
    try:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            fail("download_already_active")
        if destination.exists() or destination.is_symlink():
            fail("destination_exists")
        assets, work = root / "assets", root / "parts"
        private_resume_directory(assets)
        private_resume_directory(work)
        names = set(manifest["files"])
        if not {p.name for p in assets.iterdir()} <= names or not {p.name for p in root.iterdir()} <= {"lock","assets","parts"}:
            fail("invalid_resume_state")
        for item in work.iterdir():
            # Only our private checkpoint orphans may be removed. Existing
            # partial/checkpoint pairs are validated individually.
            if item.name.startswith(".checkpoint-"):
                fd = private_resume_file(item, os.O_RDONLY)
                os.close(fd)
                item.unlink()
            elif item.name not in {n+s for n in names for s in (".partial", ".json")}:
                fail("invalid_resume_state")
        total = sum(x["size"] for x in manifest["files"].values())
        done = 0
        client = fetch or opener()
        for name in manifest["files"]:
            done += segmented_asset(manifest,name,assets,work,client,done,total,segment_bytes)
        emit("verify", done=done, total=total)
        if list(work.iterdir()):
            fail("invalid_resume_state")
        qwen.verify_model(assets, manifest)
        publish_directory(assets, destination)
        work.rmdir()
        emit("done", done=total, total=total)
    finally:
        os.close(lock)
    # Keep the empty private lock directory: unlinking a live lock inode could
    # permit competing installers. A subsequent selected model is already installed.



def discard_kimi_resume(destination, manifest):
    # Explicit user-confirmed cleanup only; never delete installed assets or
    # unrelated files. Acquire the SAME lock as download, validate the entire
    # cache structure before deleting anything, and keep the lock inode.
    if not re.fullmatch(r"[a-zA-Z0-9-]{1,80}", manifest["revision"]):
        fail("invalid_manifest_file")
    root = destination.parent / (".letter-kimilinear-resume-" + manifest["revision"])
    if not root.exists() and not root.is_symlink():
        emit("done")
        return
    private_resume_directory(root)
    lock = private_resume_file(root / "lock", os.O_CREAT | os.O_RDWR)
    try:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            fail("download_already_active")
        if not {p.name for p in root.iterdir()} <= {"lock","assets","parts"}:
            fail("invalid_resume_state")
        names = set(manifest["files"])
        removals, folders = [], []
        for folder,nameset in ((root/"assets", names), (root/"parts", {n+s for n in names for s in (".partial",".json")})):
            if not folder.exists() and not folder.is_symlink():
                continue
            private_resume_directory(folder)
            folders.append(folder)
            for item in folder.iterdir():
                if item.name not in nameset and not (folder.name=="parts" and item.name.startswith(".checkpoint-")):
                    fail("invalid_resume_state")
                fd=private_resume_file(item, os.O_RDONLY)
                os.close(fd)
                removals.append(item)
        for item in removals:
            item.unlink()
        for folder in folders:
            folder.rmdir()
        emit("done")
    finally:
        os.close(lock)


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
    if qwen.is_kimi(manifest):
        return install_kimi_segmented(destination, manifest, fetch)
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
    sub.add_parser("discard-kimi-resume")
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
        elif args.command == "discard-kimi-resume":
            discard_kimi_resume(model_destination("kimilinear"), qwen.MODELS["kimilinear"])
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
