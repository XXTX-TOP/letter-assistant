"""Small, standalone release-1 client. Install on the signing device from a reviewed copy.

Never run repository build, test or package code on that device. Only the local order
supplies authority. A GitHub issue, branch, artifact or workflow cannot submit an order.
"""
import argparse
import base64
import fcntl
import hashlib
import io
import json
import os
import re
import stat
import subprocess
import sys
import time
import zipfile
from pathlib import Path

REPO = "XXTX-TOP/letter-assistant"
APP = "com.xxtx.letter-assistant"
CONFIG = Path.home() / ".config/letter-assistant"
STATE = CONFIG / "orders"
SIGNING_KEY = CONFIG / "update-ed25519.key"
JOBS = {
    "regression": {"laboratory": "true", "pane_only": "false"},
    "platforms": {"apple_locally": "false"},
    "windows": {"build_from_source": "true"},
    "win-native": {}, "peer": {},
    "soak": {"minutes": "120", "scenario": "projects", "release_file": "false"},
}
AFTER = ("cloud", "windows", "platforms")


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def version_sha(version, sha):
    require(re.fullmatch(r"(?:0|[1-9][0-9]{0,5})(?:\.(?:0|[1-9][0-9]{0,5})){2}", version),
            "expected a canonical three-part stable version")
    require(re.fullmatch("[0-9a-f]{40}", sha), "expected a full lowercase Git commit")
    return "codex/ship-" + version + "-" + sha


def encode(data):
    return base64.b64encode(data).decode("ascii")


def canonical(data):
    return json.dumps(data, separators=(",", ":"), sort_keys=True).encode("ascii")


def signature_input(plan, version, sha, run):
    """Never sign arbitrary bytes from an archive. Reconstruct the update manifest and the order approval."""
    version_sha(version, sha)
    inv = plan["inventory"]
    require(plan["phase"] == "assemble" and plan["version"] == version and
            inv["sha"] == plan["verifier"] == sha and plan["run"] == run and plan["attempt"] == 1
            and plan["branch"] == version_sha(version, sha), "unexpected signing request")
    files = {}
    # Keep this audited client independent of all files in the candidate tree.
    arches = ("arm64",) if tuple(map(int, version.split("."))) >= (1, 6, 19) else ("arm64", "x86_64")
    modern = arches == ("arm64",)
    if modern:
        # This standalone verifier may not import or trust the candidate.
        require(inv["artifacts"].get("LetterAssistant-Updates.json") == {
            "size": 494, "sha256": "8eee77ba3808c6a4eb8f2f49ba9c26a52be153e5b9b4d75d924744171e247a21"},
            "old client manifest must be exactly the public 1.6.18 artifact")
        require("LetterAssistant-Mac26-Updates.json" not in inv["artifacts"], "unexpected unsigned update")
    expected = {f"LetterAssistant-{version}-macOS-{arch}{suffix}.pkg"
                for arch in arches for suffix in (("-Setup",) if modern else ("", "-Setup"))}
    require({k for k in inv["artifacts"] if k.lower().endswith(".pkg")} == expected,
            "wrong Mac package set for this release")
    for arch in arches:
        suffix = "-Setup.pkg" if modern else ".pkg"
        item = inv["artifacts"][f"LetterAssistant-{version}-macOS-{arch}{suffix}"]
        require(type(item["size"]) is int and 1_000_000 <= item["size"] <= 100_000_000
                and re.fullmatch("[0-9a-f]{64}", item["sha256"]), "invalid signing input")
        files[arch] = {"bytes": item["size"], "sha256": item["sha256"]}
    index = {"app": APP, "schema": 1, "version": version, "files": files}
    if modern:
        index.update(schema=2, minimumSystemVersion="26.0")
    payload = canonical(index)
    # Domain-separated approval covers the other assets, reports and rollback point too.
    authorization = b"letter-assistant/stable-order/v1\n" + hashlib.sha256(canonical(plan)).digest()
    return payload, authorization


def sign(plan, version, sha, run):
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    payload, authorization = signature_input(plan, version, sha, run)
    require(SIGNING_KEY.resolve() == SIGNING_KEY, "unsafe signing key path")
    with os.fdopen(os.open(SIGNING_KEY, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
        info = os.fstat(stream.fileno())
        require(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and not info.st_mode & 0o077
                and info.st_nlink == 1 and info.st_size == 32, "unsafe signing key")
        signer = Ed25519PrivateKey.from_private_bytes(stream.read(32))
    return {"update": {"payload": encode(payload), "signature": encode(signer.sign(payload))},
            "order": encode(signer.sign(authorization))}


class TransportError(RuntimeError):
    """GitHub may have accepted the operation despite a lost response."""


def api(route, *, method="GET", body=None, raw=False):
    args = ["/opt/homebrew/bin/gh" if sys.platform == "darwin" else "gh", "api", "--hostname", "github.com", "--method", method, "-H", "X-GitHub-Api-Version: 2026-03-10", f"repos/{REPO}/{route}"]
    if body is not None:
        args += ["--input", "-"]
    for attempt in range(4):
        try:
            data = subprocess.check_output(args, input=canonical(body) if body is not None else None,
                                           timeout=90, stderr=subprocess.PIPE,
                                           env={**os.environ, "GH_PROMPT_DISABLED": "1", "GH_PAGER": "cat"})
            return data if raw else json.loads(data)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired, json.JSONDecodeError) as error:
            # Never retry an explicit refusal or blindly re-send a mutating request.
            code = re.search(rb"HTTP ([0-9]{3})", getattr(error, "stderr", b"") or b"")
            if code and 400 <= int(code[1]) < 500:
                raise RuntimeError(f"GitHub refused {method} {route.split('?')[0]} ({int(code[1])})") from error
            if method != "GET" or attempt == 3:
                raise TransportError(f"GitHub {method} {route.split('?')[0]} failed; reconcile before retry") from error
            time.sleep(15 * (attempt + 1))


def receipt(rid, phase):
    """Read small control records only. No installer download on the signing device."""
    dest = f"stable-{phase}-1"
    result = api(f"actions/runs/{rid}/artifacts?name={dest}&per_page=100")
    require(result["total_count"] == 1, "missing or ambiguous receipt")
    item, = result["artifacts"]
    require(item["name"] == dest and not item["expired"] and 0 < item["size_in_bytes"] < 128_000,
            "invalid receipt metadata")
    data = api(f"actions/artifacts/{int(item['id'])}/zip", raw=True)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        name = "stable-evidence.json"
        require(z.namelist() == [name] and z.getinfo(name).file_size < 128_000, "invalid receipt file")
        record = json.loads(z.read(name))
    require(record["phase"] == phase and record["run"] == rid and record["attempt"] == 1,
            "stale receipt")
    return record


def save(path, data):
    temp = path.with_suffix(".new")
    with os.fdopen(os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o600), "wb") as stream:
        stream.write(canonical(data))
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temp, path)


class Controller:
    def __init__(self, path, order):
        self.path, self.state = path, order
        self.v, self.sha = order["version"], order["sha"]
        self.branch = version_sha(self.v, self.sha)
        self.tag = "v" + self.v

    def record(self, **changes):
        if "status" in changes and changes["status"] != "HOLD":
            self.state.pop("reason", None)
        self.state.update(changes)
        save(self.path, self.state)
        print(time.strftime("%Y-%m-%d %H:%M:%S"), self.tag, *changes.keys(),
              changes.get("status", ""), flush=True)

    def pin(self):
        if self.state.get("pinned"):
            return
        current = api("releases/latest")["tag_name"]
        require(current.startswith("v") and tuple(map(int, current[1:].split("."))) <
                tuple(map(int, self.v.split("."))), "already released or not an upgrade")
        target = "refs/heads/" + self.branch
        found = [r for r in api("git/matching-refs/heads/" + self.branch) if r["ref"] == target]
        if not found:
            found = [api("git/refs", method="POST", body={"ref": target, "sha": self.sha})]
        require(len(found) == 1 and found[0]["object"]["sha"] == self.sha, "release ref conflict")
        self.record(pinned=True)

    def start(self, key, inputs):
        if key in self.state["runs"]:
            return
        workflow = key if key in JOBS else "cloud"
        if workflow == "cloud":
            inputs = dict(inputs, phase=key)
        require(api("git/ref/heads/" + self.branch)["object"]["sha"] == self.sha, "ref moved")
        # Do not blindly re-dispatch if the connection dropped after GitHub accepted the POST.
        if self.state.get("dispatching"):
            require(self.state["dispatching"] == key, "unknown pending dispatch")
            runs = api(f"actions/workflows/{workflow}.yml/runs?head_sha={self.sha}&event=workflow_dispatch&per_page=100")
            prior = set(self.state["runs"].values())
            candidates = [r["id"] for r in runs["workflow_runs"] if r["head_branch"] == self.branch
                          and r["id"] not in prior and r["created_at"] >= self.state["sent_at"]
                          and (workflow != "cloud" or r["display_title"] == f"stable {key} {self.branch}")]
            require(len(candidates) == 1, "ambiguous dispatch; manual incident review required")
            rid = candidates[0]
        else:
            self.record(dispatching=key, sent_at=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()))
            result = api(f"actions/workflows/{workflow}.yml/dispatches", method="POST",
                         body={"ref": self.branch, "inputs": inputs})
            rid = result["workflow_run_id"]
        require(type(rid) is int and rid > 0 and rid not in self.state["runs"].values(), "bad run ID")
        self.record(runs={**self.state["runs"], key: rid}, dispatching=None, status=f"{key} {rid}")

    def wait(self, keys, seconds, event="workflow_dispatch"):
        pending = {k for k in keys if k not in self.state["finished"]}
        deadline = time.monotonic() + seconds
        while pending:
            require(time.monotonic() < deadline, "timed out waiting for GitHub")
            for key in list(pending):
                rid = self.state["runs"][key]
                run = api(f"actions/runs/{rid}")
                wf = key.removeprefix("live-") if event == "release" or key in JOBS else "cloud"
                require(run["run_attempt"] == 1 and run["head_sha"] == self.sha and run["event"] == event
                        and run["head_branch"] == (self.tag if event == "release" else self.branch)
                        and run["path"].split("@")[0] == f".github/workflows/{wf}.yml",
                        "different workflow, attempt or candidate")
                if run["status"] == "completed":
                    require(run["conclusion"] == "success", f"{key} did not pass; run {rid}")
                    self.record(finished=self.state["finished"] + [key])
                    pending.remove(key)
            if pending:
                time.sleep(100 if pending == {"soak"} else 45)

    def step(self, phase, **inputs):
        self.start(phase, inputs)
        self.wait([phase], 1800)
        data = receipt(self.state["runs"][phase], phase)
        require(data["verifier"] == self.sha and data["version"] == self.v and data["inventory"]["sha"] == self.sha,
                "receipt for a different order")
        if phase in ("intake", "ready", "public"):
            require(data["id"] == self.state["draft"], "unexpected draft reference")
        if "previous" in inputs:
            require(str(data["previous"]) == inputs["previous"], "receipt chain mismatch")
        return data

    def publish(self, ready):
        # Release as the device's authenticated release-1 account. The published
        # event must reach the existing Pages and platform workflows.
        rid = int(ready["id"])
        require(rid == self.state["draft"], "unexpected release ID")
        current = api(f"releases/{rid}")
        require(current["id"] == rid and current["tag_name"] == self.tag and not current["prerelease"]
                and current["target_commitish"] == self.sha, "target changed")
        main = api("git/ref/heads/main")["object"]["sha"]
        require(sorted(a["id"] for a in current["assets"]) == ready["approved_ids"], "draft files replaced")
        if not current["draft"]:
            require(self.state.get("publishing") and main == self.sha, "unexpected third-party publication")
            self.record(status="PUBLISHED")
            return
        require(-60 <= time.time() - ready["checked_at"] <= 600, "ready receipt expired; request a fresh gate")
        require(api("releases/latest")["tag_name"] == ready["base"]["tag"], "latest changed")
        require(current["updated_at"] == ready["draft_updated_at"], "draft changed after check")
        require(main == ready["base"]["main"] or (main == self.sha and self.state.get("publishing")),
                "main advanced")
        self.record(publishing=True)
        if main != self.sha:
            api("git/refs/heads/main", method="PATCH", body={"sha": self.sha, "force": False})
        api(f"releases/{rid}", method="PATCH", body={"draft": False, "make_latest": "true"})
        self.record(status="PUBLISHED")

    def follow(self):
        for _ in range(15):
            rows = api(f"actions/runs?event=release&head_sha={self.sha}&per_page=100")["workflow_runs"]
            selected = {}
            for name in AFTER:
                matches = [r["id"] for r in rows if r["head_branch"] == self.tag
                           and r["path"] == f".github/workflows/{name}.yml"]
                require(len(matches) <= 1, "ambiguous release jobs")
                if matches:
                    selected["live-" + name] = matches[0]
            if len(selected) == len(AFTER):
                require(all(self.state["runs"].get(k, rid) == rid for k, rid in selected.items()),
                        "release run changed during recovery")
                self.record(runs={**self.state["runs"], **selected})
                self.wait(selected, 3600, "release")
                return
            time.sleep(30)
        raise ValueError("release events missing")

    def run(self):
        if self.state["status"] == "DONE":
            return
        if not self.state.get("publishing"):
            self.pin()
            self.start("preflight", {"version": self.v})
            self.wait(["preflight"], 900)
            for key, inputs in JOBS.items():
                self.start(key, inputs)
            self.wait(JOBS, 6 * 3600)
            runs = ",".join(str(self.state["runs"][k]) + "/1" for k in JOBS)
            plan = self.step("assemble", runs=runs, version=self.v, previous=str(self.state["runs"]["preflight"]))
            rid = self.state["runs"]["assemble"]
            envelope = sign(plan, self.v, self.sha, rid) if "stage" not in self.state["runs"] else {}
            draft = self.step("stage", previous=str(rid), envelope=canonical(envelope).decode())
            self.record(draft=draft["id"])
            intake = self.step("intake", release_id=str(draft["id"]), previous=str(draft["run"]),
                               source_phase="stage")
            ready = self.step("ready", release_id=str(draft["id"]), previous=str(intake["run"]))
            self.record(ready=ready)
        for attempt in range(3):
            try:
                self.publish(self.state["ready"])
                break
            except TransportError:
                if attempt == 2:
                    raise
                # Read the pinned release and main again before any further write.
                time.sleep(10 * (attempt + 1))
        self.follow()
        self.step("public", previous=str(self.state["ready"]["run"]))
        self.record(status="DONE")


def main():
    require(sys.platform == "darwin" and not os.environ.get("CI"), "use the designated Mac, not a CI runner")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["submit", "resume", "status", "archive-failed", "_worker"])
    parser.add_argument("version")
    parser.add_argument("commit")
    args = parser.parse_args()
    version_sha(args.version, args.commit)
    os.umask(0o077)
    STATE.mkdir(parents=True, mode=0o700, exist_ok=True)
    require(STATE.resolve() == STATE and STATE.stat().st_uid == os.getuid()
            and not STATE.stat().st_mode & 0o077, "private order directory required")
    file = STATE / (args.version + ".json")
    if args.action == "status":
        state = json.loads(file.read_bytes())
        require(state["sha"] == args.commit, "different order")
        print(json.dumps(state, indent=2))
        return
    with (STATE / ".active").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX if args.action == "_worker" else fcntl.LOCK_EX | fcntl.LOCK_NB)
        if args.action == "submit":
            require(not file.exists(), "order exists, use status or resume")
            require(all(json.loads(p.read_bytes())["status"] == "DONE" for p in STATE.glob("*.json")),
                    "previous order requires review")
            save(file, dict(version=args.version, sha=args.commit, status="SUBMITTED", runs={}, finished=[]))
        order = json.loads(file.read_bytes())
        require(order["sha"] == args.commit and order["version"] == args.version, "different order")
        if args.action == "archive-failed":
            require(order["status"] == "HOLD" and not order.get("publishing"),
                    "cannot archive an active or potentially public order")
            # Local record only. Preserve the evidence and never remove remote state.
            archive = STATE / "failed"
            archive.mkdir(mode=0o700, exist_ok=True)
            require(not archive.is_symlink(), "unsafe archive path")
            file.rename(archive / f"{args.version}-{args.commit}-{time.time_ns()}.json")
            return
        if args.action != "_worker":
            require(order["status"] != "DONE", "already delivered")
            with (STATE / (args.version + ".log")).open("ab") as log:
                proc = subprocess.Popen([sys.executable, "-IB", str(Path(__file__).resolve()), "_worker",
                                         args.version, args.commit], start_new_session=True,
                                        stdin=subprocess.DEVNULL, stdout=log, stderr=log, cwd=STATE)
            print(args.version, args.commit, "worker", proc.pid, "log", log.name)
            return
        client = Controller(file, order)
        try:
            for retry in range(3):
                try:
                    client.run()
                    break
                except TransportError:
                    if retry == 2:
                        raise
                    time.sleep(30 * (retry + 1))
        except Exception as error:
            client.record(status="HOLD", reason=str(error)[:250])
            raise


if __name__ == "__main__":
    main()

