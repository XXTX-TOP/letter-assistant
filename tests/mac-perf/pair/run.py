"""Run one half of the reviewed PR comparison on the designated disposable VM."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import runpy
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
measure = runpy.run_path(str(HERE / "resources.py"))["measure"]
REPO = "XXTX-TOP/letter-assistant"
RUNNERS = {"vm01": "letter-mac-arm64-isolated-pr-1", "vm02": "letter-mac-arm64-isolated-perf-2"}


class Rejected(RuntimeError):
    """Only fixed, non-sensitive labels may be surfaced in Actions."""


def require(ok, reason):
    if not ok:
        raise Rejected(reason)


def capture(*cmd, cwd=None):
    return subprocess.check_output(cmd, cwd=cwd, stderr=subprocess.DEVNULL,
                                   timeout=15, text=True).strip()


def identity(root, base, role):
    expected = dict(GITHUB_ACTIONS="true", GITHUB_EVENT_NAME="pull_request",
                    GITHUB_REPOSITORY_ID="1494600358", GITHUB_REPOSITORY=REPO,
                    GITHUB_BASE_REF="main", GITHUB_ACTOR_ID="69441812",
                    GITHUB_ACTOR="XXTX-TOP", GITHUB_TRIGGERING_ACTOR="XXTX-TOP",
                    RUNNER_OS="macOS", RUNNER_ENVIRONMENT="self-hosted",
                    RUNNER_NAME=RUNNERS[role], RUNNER_ARCH="ARM64", LETTER_MAC_ISOLATED="1")
    require(all(os.getenv(k) == v for k, v in expected.items())
            and sys.platform == "darwin" and platform.machine() == "arm64"
            and capture("/usr/sbin/sysctl", "-n", "hw.model").startswith("VirtualMac"),
            "runner")
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
    pr = event["pull_request"]
    require(pr["user"]["id"] == 69441812 and pr["base"]["ref"] == "main"
            and pr["number"] == event["number"]
            and os.environ["GITHUB_REF"] == f"refs/pull/{pr['number']}/merge"
            and all(r["id"] == 1494600358 and r["full_name"] == REPO
                    for r in (event["repository"], pr["head"]["repo"], pr["base"]["repo"])),
            "PR")
    old, head, merge = pr["base"]["sha"], pr["head"]["sha"], os.environ["GITHUB_SHA"]
    require(len({old, head, merge}) == 3 and all(re.fullmatch("[a-f0-9]{40}", x)
                                                 for x in (old, head, merge)), "commit")
    for tree, sha in ((base, old), (root, merge)):
        require(Path(capture("git", "rev-parse", "--show-toplevel", cwd=tree)).resolve() == tree
                and capture("git", "rev-parse", "HEAD", cwd=tree) == sha
                and not capture("git", "status", "--porcelain", "-uno", cwd=tree), "checkout")
    # Read the actual commit header even for a depth-one actions/checkout.
    header = capture("git", "--no-replace-objects", "cat-file", "commit", merge, cwd=root)
    require(re.findall(r"^parent (.*)$", header.split("\n\n", 1)[0], re.M) == [old, head],
            "merge parents")
    return old, merge


def machine():
    info = capture("/usr/sbin/ioreg", "-rd1", "-c", "IOPlatformExpertDevice")
    ids = re.findall(r'"IOPlatformUUID"\s*=\s*"([0-9A-Fa-f]{8}-(?:[0-9A-Fa-f]{4}-){3}[0-9A-Fa-f]{12})"', info)
    require(len(ids) == 1 and ids[0].strip("0-"), "VM identity")
    token = hashlib.sha256(("letter-perf-v1/" + ids[0].lower()).encode()).hexdigest()
    version = capture("/usr/bin/sw_vers", "-productVersion")
    build = capture("/usr/bin/sw_vers", "-buildVersion")
    require(re.fullmatch(r"[0-9.]+", version) and re.fullmatch("[0-9A-Za-z]+", build), "OS")
    return dict(machine=token, osVersion=version, build=build, arch="arm64",
                cpus=int(capture("/usr/sbin/sysctl", "-n", "hw.logicalcpu")),
                memoryBytes=int(capture("/usr/sbin/sysctl", "-n", "hw.memsize")))


def plan(role, smoke):
    first = ["base", "candidate"] if role == "vm01" else ["candidate", "base"]
    rounds = 1 if smoke else 3
    return dict(schema=1, role=role, rounds=rounds, pages=[1, 10, 50, 100], warmup=2,
                samples=2 if smoke else 20, burst=3 if smoke else 20,
                order=[s for i in range(rounds) for s in (first[::-1] if i % 2 else first)])


def safe_failure(error):
    # Never forward exception text from the OS, a document, or a JS exception.
    reason = str(error)
    if re.fullmatch(r"PreviewProbe (?:check [0-9]{1,2} (?:setup|1p|10p|50p|100p)|exit -?[0-9]{1,3}|timeout|report missing|did not complete|incomplete resource counters|launch, sampling or output error)", reason):
        return reason
    return type(error).__name__


def execute(command, root, timeout):
    subprocess.run(command, cwd=root, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                   stderr=subprocess.DEVNULL, check=True, timeout=timeout)


def prepare(root, base, work, meta):
    build_programs(root, (("base", base), ("candidate", root)), work)
    config = {k: meta[k] for k in ("pages", "warmup", "samples", "burst")}
    (work / "appkit.js").write_text("const pairConfig=" + json.dumps(config) + ";\n"
                                     + (HERE / "appkit.js").read_text(encoding="utf-8"), encoding="utf-8")


def build_programs(root, trees, work):
    require(not any(k.startswith("LETTER_SHARED_EDITOR_") for k in os.environ), "shared editor")
    for side, tree in trees:
        print("Building", side, flush=True)
        execute([sys.executable, "-B", "build.py", "--macos"], tree, 120)
        target = work / side
        target.mkdir()
        html = tree / "dist/macos/LetterAssistant.html"
        require(not html.is_symlink() and html.resolve() == html and html.is_file(), "page")
        shutil.copyfile(html, target / html.name)
        for font in ("LetterFang.ttf", "Song.ttf"):
            source = root / "fonts" / font
            require(source.resolve() == source and source.is_file(), "font")
            shutil.copyfile(source, target / font)
    print("Compiling PreviewProbe", flush=True)
    execute(["swiftc", "-parse-as-library", "-O", "-D", "LETTER_TEST_FIXTURES",
             "-D", "LETTER_PAIR_PROOF", "-framework", "Cocoa", "-framework", "WebKit",
             "packaging/Updates.swift", "packaging/NativeMedia.swift",
             "tests/mac-perf/PreviewProbe.swift", "-o", work / "probe"], root, 240)


def sanitized(raw):
    # Only timing, shape and proof fields may leave the disposable directory.
    allowed = set("schema clockMinMs clockReads clockStepsMs eventMs cases bursts pages mode position paragraphs samples "
                  "fullMatch previewMatch draftMatch caretMatch pagesAfter editPage count "
                  "dispatchToInput dispatchToFrame inputToDOM inputToFrame confirmToDOM confirmToFrame".split())

    def clean(x):
        if isinstance(x, dict):
            return {k: clean(v) for k, v in x.items() if k in allowed}
        if isinstance(x, list):
            return [clean(v) for v in x]
        require(type(x) in (int, float, bool) or x in (None, "plain", "composition", "middle", "end"),
                "unexpected sample")
        return x

    return clean(raw)


def program_id(command):
    # Hash the built probe, HTML and measurement script, never the output.
    # The same two fixture fonts are staged for both sides in prepare().
    digest = hashlib.sha256()
    for path in command[:3]:
        digest.update(hashlib.sha256(path.read_bytes()).digest())
    return digest.hexdigest()


def save(path, data):
    text = json.dumps(data, allow_nan=False, separators=(",", ":"))
    with path.open("x", encoding="utf-8") as output:
        output.write(text + "\n")


def run(args):
    root, base, out = Path.cwd().resolve(), args.base.resolve(strict=True), args.out
    require(root == HERE.parents[2] and out.is_absolute() and not os.path.lexists(out), "directories")
    old, merge = identity(root, base, args.role)
    meta = dict(plan(args.role, args.smoke), base=old, candidate=merge, **machine())
    out.mkdir(mode=0o700, parents=True)
    save(out / "metadata.json", meta)
    with tempfile.TemporaryDirectory(prefix="letter-perf-") as temp:
        work = Path(temp).resolve()
        prepare(root, base, work, meta)
        for i, side in enumerate(meta["order"]):
            name = f"{side}-{i // 2 + 1}"
            print("Measuring", name, flush=True)
            raw = work / (name + ".json")
            command = [work / "probe", work / side / "LetterAssistant.html", work / "appkit.js", raw]
            measure(command, out / (name + ".resources.json"))
            clean = sanitized(json.loads(raw.read_text(encoding="utf-8")))
            clean["programSHA256"] = program_id(command)
            save(out / raw.name, clean)
    execute([sys.executable, "-IB", HERE / "report.py", out] + (["--smoke"] if args.smoke else []),
            root, 60)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True, type=Path)
    parser.add_argument("--role", required=True, choices=RUNNERS)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--smoke", action="store_true")
    args = parser.parse_args(argv)
    try:
        run(args)
    except Rejected as exc:
        print("Pair check rejected", exc, file=sys.stderr)
        return 1
    except subprocess.CalledProcessError as exc:
        print("Pair step failed", Path(exc.cmd[0]).name, "exit", exc.returncode, file=sys.stderr)
        return 1
    except Exception as exc:
        print("Pair check failed", safe_failure(exc), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
