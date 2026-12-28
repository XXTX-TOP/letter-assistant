"""Read-only stable release checks. Run only in the hosted cloud.yml job."""
import base64
import hashlib
import io
import json
import os
import re
import runpy
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
REPO = "XXTX-TOP/letter-assistant"
SITE = "https://xxtx-top.github.io/letter-assistant/"
ASSETS = runpy.run_path(str(ROOT / "packaging/release_assets.py"))
UPDATE = ASSETS["LEGACY_MANIFEST"]
update_name = ASSETS["update_name"]
SUMS = ASSETS["SUMS"]
JOBS = {
    "regression": ["product-contact", "visual", "word-pane", "regression", "laboratory / laboratory"],
    "platforms": ["common", "build-arm", "apple-silicon", "windows-arm"],
    "windows": ["test"],
    "win-native": ["build-resources", "build (arm64)", "build (x86)", "build (x64)",
                   "verify (x86, windows-2022)", "verify (x64, windows-2025)",
                   "verify (arm64, windows-11-arm)"],
    "peer": [f"peer ({s})" for s in ("letter-mac-arm64-isolated", "ubuntu-24.04",
                                    "windows-11-arm", "windows-2025")],
    "soak": ["offline"],
}
# The controlled release order uses verify_shared_artifacts=false, and the
# proof matrix is intentionally optional; the common producer is not optional.
DISPATCH_SKIPPED = {"platforms": ["shared-editor-proof"]}
# A read-only replay of the already-published v1.6.16 uses its original
# exact job contract. Never use this matrix for a new release receipt.
HISTORICAL_SHA = "27e1c843d6395c465feeedfa597ae288152ba3bf"
HISTORICAL_JOBS = {**JOBS,
                   "peer": [f"peer ({s})" for s in ("macos-26", "ubuntu-24.04", "macos-15-intel",
                                                    "windows-11-arm", "windows-2025")],
                   "regression": ["visual", "word-pane", "regression", "laboratory / laboratory"],
                   "platforms": ["build-arm", "apple-silicon", "intel", "windows-arm"],
                   "win-native": [name for name in JOBS["win-native"] if name != "build-resources"]}
RELEASE_SKIPPED = {"platforms": ["apple-silicon", "shared-editor-proof"],
                   "cloud": ["draft-reader", "release-check", "prepare", "draft-upload"]}
RELEASE_JOBS = {"cloud": ["offline", "word-site"], "windows": JOBS["windows"],
                "platforms": ["common", "build-arm", "windows-arm"]}
ORIGINS = {
    "platforms": {"apple-installer": ["macOS-arm64-Setup.pkg"],
                  "arm64-installer": ["Win10-11-ARM64.msi"]},
    "windows": {"windows-editor-installer": ["Win10-11-Setup.exe", "Daily.html"]},
    "win-native": {f"win-native-{a}": [f"Native-Windows-{a}-Setup.exe"] for a in ("x86", "x64", "arm64")},
}


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def fingerprint(data):
    return hashlib.sha256(data).hexdigest()


def canonical(data):
    return fingerprint(json.dumps(data, sort_keys=True, separators=(",", ":")).encode())


def number(value):
    require(re.fullmatch("[1-9][0-9]{0,18}", str(value)), "invalid numeric ID")
    return int(value)


def unique(items):
    obj = dict(items)
    require(len(items) == len(obj), "duplicate key")
    return obj


def load(data):
    return json.loads(data, object_pairs_hook=unique)


def api(route, binary=False):
    args = ["gh", "api", "--hostname", "github.com", "--method", "GET", f"repos/{REPO}/{route}"]
    # Only release assets negotiate octet-stream. The artifact API redirects to a signed ZIP URL.
    if binary and route.startswith("releases/assets/"):
        args += ["-H", "Accept: application/octet-stream"]
    data = subprocess.check_output(args, timeout=180)
    return data if binary else load(data)


def public(url):
    # No authorization header on public downloads, including redirects.
    return subprocess.check_output(["curl", "-q", "-fsSL", "--proto", "=https", "--retry", "2",
                                    "--max-time", "150", "--max-filesize", "400000000", url], timeout=480)


def summary(message):
    print(message, flush=True)
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as stream:
        print(message, file=stream, end="\n\n")


def ref(name):
    return api("git/ref/" + name)["object"]["sha"]


def validate_input(inv, seal):
    require(set(inv) == {"sha", "tree", "artifacts"}, "unexpected inventory fields")
    for key in ("sha", "tree"):
        require(re.fullmatch("[0-9a-f]{40}", inv[key]), "full commit and tree required")
    require(re.fullmatch("[0-9a-f]{64}", seal), "SHA256SUMS digest required")


def validate_files(files, version):
    required = set(ASSETS["names"](version)) - {update_name(version)}
    if UPDATE in required:
        require(files.get(UPDATE) == {"size": 494, "sha256": ASSETS["LEGACY_SHA"]}, "legacy Mac feed changed")
    require(set(files) == required, "wrong set of unsigned inputs")
    for entry in files.values():
        require(set(entry) == {"size", "sha256"} and type(entry["size"]) is int
                and 0 < entry["size"] <= 400_000_000 and re.fullmatch("[0-9a-f]{64}", entry["sha256"]),
                "bad input size or digest")


def run_list(value):
    parts = value.split(",")
    require(len(parts) == len(JOBS), "expected six pinned workflow runs")
    pairs = [[number(n) for n in item.split("/")] for item in parts]
    require(all(len(x) == 2 for x in pairs) and len({x[0] for x in pairs}) == len(JOBS),
            "duplicate run or missing run attempt")
    return dict(zip(JOBS, pairs))


def check_run(run, workflow, sha, run_id, attempt, event="workflow_dispatch"):
    require(run["id"] == run_id and run["run_attempt"] == attempt and run["event"] == event
            and run["path"].split("@")[0] == f".github/workflows/{workflow}.yml"
            and run["head_sha"] == sha and run["head_repository"]["full_name"] == REPO,
            f"{workflow} run, commit, repository or attempt mismatch")
    require(run["status"] == "completed" and run["conclusion"] == "success",
            f"{workflow} {run_id} is not successful ({run['status']}, {run['conclusion']})")


def checked_jobs(run, expected, skipped=(), *, local_mac=None):
    data = api(f"actions/runs/{run['id']}/attempts/{run['run_attempt']}/jobs?per_page=100")
    require(data["total_count"] == len(data["jobs"]), "incomplete job list")
    if local_mac:
        selected = [j for j in data["jobs"] if j.get("name") == local_mac]
        require(len(selected) == 1, "missing or duplicate local Apple Silicon job")
        job = selected[0]
        labels = job.get("labels")
        vm = "letter-mac-arm64-isolated-release"
        require(isinstance(labels, list) and all(isinstance(s, str) for s in labels)
                and sorted(s.lower() for s in labels) == sorted(["self-hosted", "macos", "arm64", vm])
                and type(job.get("runner_id")) is int and job["runner_id"] > 0
                and isinstance(job.get("runner_name"), str)
                and job["runner_name"].startswith(vm + "-"),
                "missing isolated local Apple Silicon runner evidence")
        require(job.get("run_id") == run["id"] and job.get("run_attempt") == run["run_attempt"]
                and job.get("head_sha") == run["head_sha"], "different local Mac source or attempt")
        steps = job.get("steps")
        require(isinstance(steps, list) and all(isinstance(step, dict) for step in steps),
                "missing local Mac step evidence")
        guards = [step for step in steps if step.get("name") == "Require local Apple Silicon VM before checkout"]
        checkouts = [step for step in steps if str(step.get("name", "")).startswith("Run actions/checkout@")]
        require(len(guards) == len(checkouts) == 1
                and all(s.get("conclusion") == "success" and s.get("status") == "completed"
                        and type(s.get("number")) is int for s in (guards[0], checkouts[0]))
                and 0 < guards[0]["number"] < checkouts[0]["number"],
                "local Mac VM guard or checkout missing, skipped, failed or out of order")
    actual = sorted((j["name"], j["status"], j["conclusion"]) for j in data["jobs"])
    expected = [(name, "completed", "success") for name in expected]
    expected.extend((name, "completed", "skipped") for name in skipped)
    require(actual == sorted(expected), f"unexpected jobs/results in run {run['id']}")


def archive(run_id, name, source_sha=None, source_branch=None):
    items = api(f"actions/runs/{run_id}/artifacts?per_page=100&name={quote(name, safe='')}")
    require(items["total_count"] == len(items["artifacts"]) == 1, f"missing or duplicate artifact {name}")
    item = items["artifacts"][0]
    require(item["name"] == name and not item["expired"] and item["workflow_run"]["id"] == run_id
            and 0 < item["size_in_bytes"] <= 400_000_000, f"invalid {name}")
    if source_sha is not None:
        require(item["workflow_run"]["head_sha"] == source_sha and
                item["workflow_run"]["head_branch"] == source_branch, "artifact source mismatch")
    data = api(f"actions/artifacts/{number(item['id'])}/zip", binary=True)
    require(len(data) == item["size_in_bytes"] and item["digest"] == "sha256:" + fingerprint(data),
            f"artifact checksum failure {name}")
    return zipfile.ZipFile(io.BytesIO(data))


def member(z, name, limit):
    require(z.namelist().count(name) == 1 and 0 < z.getinfo(name).file_size <= limit,
            f"bad archive entry {name}")
    return z.read(name)


def compare(data, expected, name):
    require(len(data) == expected["size"] and fingerprint(data) == expected["sha256"],
            f"wrong bytes for {name}")


# The complete regression job publishes exactly the portable files it built and
# exercised. Keep its manifest independent of the unsigned release inventory.
PORTABLE_MANIFEST = "portable-origin.json"


def portable_sources(version):
    prefix = f"LetterAssistant-{version}-"
    return {prefix + "Offline.html": "LetterAssistant.html",
            prefix + "Assessment.html": "Assessment.html",
            prefix + "Dot.zip": prefix + "Dot.zip",
            prefix + "LayoutLab.zip": prefix + "LayoutLab.zip"}


def portable_members(plan, z, destination, workflow="regression"):
    version = plan["version"]
    files = set(portable_sources(version))
    require(sorted(z.namelist()) == sorted(files | {PORTABLE_MANIFEST}), "unexpected portable archive members")
    origin = load(member(z, PORTABLE_MANIFEST, 16_384))
    run, attempt = plan["runs"][workflow]
    require(set(origin) == {"schema", "sha", "tree", "version", "repo", "branch",
                            "workflow", "run", "attempt", "target", "runner",
                            "toolchain", "files"} and type(origin["schema"]) is int and origin["schema"] == 1,
            "unexpected portable origin schema")
    expected = {"sha": plan["inventory"]["sha"], "tree": plan["inventory"]["tree"],
                "version": version, "repo": REPO, "branch": plan["branch"],
                "workflow": f".github/workflows/{workflow}.yml", "run": run,
                "attempt": attempt, "target": "portable", "runner": ["Linux", "X64"]}
    require(all(origin[k] == v for k, v in expected.items())
            and type(origin["run"]) is int and type(origin["attempt"]) is int,
            "portable origin commit, run, platform or version mismatch")
    tools = origin["toolchain"]
    require(type(tools) is dict and set(tools) == {"python", "node", "machine"}
            and re.fullmatch(r"Python [0-9]+\.[0-9]+\.[0-9]+", tools["python"])
            and re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+", tools["node"]) and tools["machine"] == "x86_64",
            "missing portable toolchain evidence")
    manifest = origin["files"]
    require(type(manifest) is dict and set(manifest) == files, "wrong portable manifest set")
    # Validate all files before copying any of them to the unsigned release.
    verified = {}
    total = 0
    for name in sorted(files):
        info = manifest[name]
        require(type(info) is dict and set(info) == {"size", "sha256"} and type(info["size"]) is int
                and 0 < info["size"] <= 400_000_000 and re.fullmatch("[0-9a-f]{64}", info["sha256"]),
                "bad portable file metadata")
        total += info["size"]
        require(total <= 400_000_000, "oversized portable bundle")
        data = member(z, name, info["size"])
        compare(data, info, name)
        verified[name] = data
    for name, data in verified.items():
        with (destination / name).open("xb") as out:
            out.write(data)
    return origin


def portable_release(plan, destination):
    run, attempt = plan["runs"]["regression"]
    # The successful complete regression has already been checked by suite().
    # Recheck identity at retrieval, so a stale attempt cannot supply a bundle.
    check_run(api(f"actions/runs/{run}"), "regression", plan["inventory"]["sha"], run, attempt)
    with archive(run, f"portable-release-{attempt}", plan["inventory"]["sha"], plan["branch"]) as z:
        origin = portable_members(plan, z, destination)
    check_run(api(f"actions/runs/{run}"), "regression", plan["inventory"]["sha"], run, attempt)
    summary(f"已复用完整回归托管档案 {run}/{attempt} 的 4 件便携成品，无需重复构建。")
    return origin


def origin_bundles(version):
    # Legacy downloads are read only. No job is dispatched for either artifact.
    if "x86_64" in ASSETS["mac_arches"](version):
        return {**ORIGINS, "platforms": {**ORIGINS["platforms"],
                "apple-installer": ["macOS-arm64.pkg", "macOS-arm64-Setup.pkg"],
                "intel-installer": ["macOS-x86_64.pkg", "macOS-x86_64-Setup.pkg"]}}
    return ORIGINS


def origins(plan, destination=None):
    archives = files = 0
    for workflow, bundles in origin_bundles(plan["version"]).items():
        run_id = plan["runs"][workflow][0]
        for bundle, parts in bundles.items():
            archives += 1
            files += len(parts)
            with archive(run_id, bundle) as z:
                for part in parts:
                    name = f"LetterAssistant-{plan['version']}-{part}"
                    entry = "DailyReport.html" if part == "Daily.html" else name
                    if destination is None:
                        expected = plan["inventory"]["artifacts"][name]
                        compare(member(z, entry, expected["size"]), expected, name)
                    else:
                        with (destination / name).open("xb") as out:
                            out.write(member(z, entry, 400_000_000))
    summary(f"已从 {archives} 份托管档案提取 {files} 件原件。" if destination is not None else
            f"{archives} 份托管档案中 {files} 个交付文件与签发前清单一致。")


def dispatch_matrix(sha, *, historical_rehearsal=False):
    if historical_rehearsal and sha == HISTORICAL_SHA:
        return HISTORICAL_JOBS, {}
    if historical_rehearsal and sha == "265fcb0111917f8424f1b63eac97193e70e28082":
        return {**JOBS, "platforms": [*JOBS["platforms"], "intel"],
                "peer": [*JOBS["peer"], "peer (macos-15-intel)"]}, DISPATCH_SKIPPED
    return JOBS, DISPATCH_SKIPPED


def suite(plan, soak=False, *, historical_rehearsal=False):
    jobs, skipped = dispatch_matrix(plan["inventory"]["sha"], historical_rehearsal=historical_rehearsal)
    for name, (rid, attempt) in plan["runs"].items():
        if (name == "soak") != soak:
            continue
        run = api(f"actions/runs/{rid}")
        check_run(run, name, plan["inventory"]["sha"], rid, attempt)
        require(run["head_branch"] == plan.setdefault("branch", run["head_branch"]), "mixed branches")
        # Only the immutable historical rehearsal can read the old hosted ARM receipts.
        mac = {"platforms": "apple-silicon", "peer": "peer (letter-mac-arm64-isolated)"}
        checked_jobs(run, jobs[name], skipped.get(name, ()),
                     local_mac=mac.get(name) if jobs is not HISTORICAL_JOBS else None)
        if soak:
            endurance(run, plan)
        summary(f"[{name} · {rid}/{attempt}](https://github.com/{REPO}/actions/runs/{rid})"
                f" · {len(jobs[name])} 项通过。")


def endurance(run, plan):
    with archive(run["id"], f"offline-endurance-{run['run_attempt']}") as z:
        require(member(z, "revision.txt", 128).decode().strip() == plan["inventory"]["sha"], "wrong soak revision")
        manifest = member(z, "files.sha256", 4096).decode().splitlines()
        digest = plan["inventory"]["artifacts"][f"LetterAssistant-{plan['version']}-Offline.html"]["sha256"]
        require([line for line in manifest if line.endswith("  dist/LetterAssistant.html")] ==
                [digest + "  dist/LetterAssistant.html"], "long test editor differs from release")
        metrics = member(z, "edits.jsonl", 48_000_000)
    # Reuse the existing numeric checks on GitHub, never run the workload again.
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "edits.jsonl"
        path.write_bytes(metrics)
        report = subprocess.check_output([sys.executable, "-IB", "tests/endurance.py", str(path), "120", "projects"],
                                         text=True, timeout=40)
        summary(report)


def proof(run_id, phase):
    """Chain receipts from the same immutable workflow revision, even across retries."""
    run = api(f"actions/runs/{run_id}")
    attempt = number(run["run_attempt"])
    check_run(run, "cloud", os.environ["GITHUB_SHA"], run_id, attempt)
    with archive(run_id, f"stable-{phase}-{attempt}") as z:
        plan = load(member(z, "stable-evidence.json", 100_000))
    require(plan["phase"] == phase and plan["verifier"] == os.environ["GITHUB_SHA"]
            and plan["run"] == run_id and plan["attempt"] == attempt, "mismatched prior gate")
    return plan


def inspect_source(plan):
    inv = plan["inventory"]
    sha = inv["sha"]
    require(api(f"git/commits/{sha}")["tree"]["sha"] == inv["tree"], "source tree mismatch")
    tree = api(f"git/trees/{inv['tree']}?recursive=1")
    require(not tree["truncated"], "truncated source tree")
    hashes = {item["path"]: item["sha"] for item in tree["tree"] if item["mode"] == "100644"}
    # Execute only this reviewed gate's verifier, never code obtained from the draft.
    for name in ("packaging/sign_updates.py", "packaging/update-ed25519.pub",
                 "packaging/release_assets.py", "tests/endurance.py"):
        require(hashes.get(name) == subprocess.check_output(["git", "hash-object", name], text=True).strip(),
                f"review changed verification contract {name}")
    plugin = api(f"contents/.codex-plugin/plugin.json?ref={sha}")
    version = load(base64.b64decode(plugin["content"]))["version"]
    validate_files(inv["artifacts"], version)
    require(load((ROOT / ".codex-plugin/plugin.json").read_text())["version"] == version,
            "dispatch from a verifier branch for the exact release version")
    plan["version"] = version
    require(ref("heads/" + quote(plan["branch"], safe="/")) == sha, "candidate branch moved")
    digest = inv["artifacts"]["LICENSE.txt"]["sha256"]
    require(fingerprint((ROOT / "LICENSE").read_bytes()) == digest and
            hashes["LICENSE"] == subprocess.check_output(["git", "hash-object", "LICENSE"], text=True).strip(),
            "license differs from source")
    summary(f"## v{version} · `{sha}`")


def snapshot(r):
    return canonical([r["id"], r["tag_name"], r["target_commitish"], r["draft"], r["prerelease"],
                      r["name"], r["body"], sorted((a["name"], a["id"], a["digest"], a["size"], a["state"])
                                                  for a in r["assets"])])


def unchanged_content(release):
    r = dict(release, draft=True)
    if "text" not in r:
        r["text"] = canonical([r["name"], r["body"]])
    return snapshot(dict(r, name=r["text"], body=None))


def identity(r, plan, live):
    tag = "v" + plan["version"]
    require(r["id"] == plan["id"] and r["tag_name"] == tag and not r["prerelease"]
            and r["draft"] == (not live) and r["target_commitish"] == plan["inventory"]["sha"],
            "wrong release ID, channel, version or commit")


def release_identity(r, plan, live):
    identity(r, plan, live)
    require(unchanged_content(r) == plan.setdefault("binding", unchanged_content(r)),
            "draft changed, repeat intake")
    table = [a for a in r["assets"] if a["name"] == SUMS]
    require(len(table) == 1 and table[0]["digest"] == "sha256:" + plan["seal"],
            "approved checksum file mismatch")


def verify_files(plan, r, live, extra):
    """Draft GETs are isolated. Verify update signatures using byte-identical hosted packages."""
    version = plan["version"]
    inv = plan["inventory"]["artifacts"]
    by_name = unique([(a["name"], a) for a in r["assets"]])
    require(set(by_name) == set(inv) | {update_name(version), SUMS}, "missing, extra or duplicate assets")
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        for name, a in by_name.items():
            require(a["state"] == "uploaded" and 0 < a["size"] <= 400_000_000, "invalid asset")
            if name in inv:
                require(inv[name]["size"] == a["size"] and "sha256:" + inv[name]["sha256"] == a["digest"],
                        f"wrong original {name}")
            if live:
                url = f"https://github.com/{REPO}/releases/download/v{version}/{quote(name)}"
                data = public(url)
            elif name in (SUMS, UPDATE, update_name(version)):
                data = base64.b64decode(extra[name], validate=True)
            elif name.endswith(("-arm64.pkg", "-x86_64.pkg")) or (
                    name.endswith("-arm64-Setup.pkg") and update_name(version) != UPDATE):
                bundle = "intel-installer" if name.endswith("-x86_64.pkg") else "apple-installer"
                with archive(plan["runs"]["platforms"][0], bundle) as z:
                    data = member(z, name, a["size"])
            else:
                continue  # already downloaded and checked by draft-reader
            require(len(data) == a["size"] and "sha256:" + fingerprint(data) == a["digest"],
                    f"download mismatch for {name}")
            (folder / name).write_bytes(data)
        # Legacy and current clients ask GitHub for Latest by URL. A valid
        # versioned asset alone does not prove both names route to those bytes.
        if live:
            for feed in dict.fromkeys((UPDATE, update_name(version))):
                data = public(f"https://github.com/{REPO}/releases/latest/download/{quote(feed)}")
                require(data == (folder / feed).read_bytes(), f"stale Latest download for {feed}")
        table = (folder / SUMS).read_bytes()
        if live:
            require(table == ASSETS["checksums"](folder, version), "checksum contents or ordering")
        else:
            expected = "".join(by_name[n]["digest"][7:] + "  " + n + chr(10) for n in ASSETS["names"](version))
            require(table == expected.encode("ascii"), "checksum contents or ordering")
        ASSETS["verify_release"]({"tagName": r["tag_name"], "assets": r["assets"]}, table, version)
        subprocess.run([sys.executable, "-IB", "packaging/sign_updates.py", "--verify", "--version", version, "--dist", tmp],
                       check=True, timeout=40)
    summary(f"{'匿名下载' if live else '草稿'} {len(by_name)} 件逐件一致，原 {len(inv)} 件未变，"
            f"Mac 更新验签通过（{'、'.join(ASSETS['mac_arches'](version))}）。")
    summary("SHA256SUMS.txt · " + plan["seal"])


def site_state():
    head = ref("heads/codex/word-pages")
    tree = api(f"git/trees/{head}?recursive=1")
    require(not tree["truncated"], "truncated Word site")
    external = {f["path"]: f["sha"] for f in tree["tree"] if not f["path"].startswith("word/")
                and f["path"] != "word"}
    require({"index.html", "editor/index.html"} <= set(external), "missing editor or homepage")
    return {"head": head, "external": canonical(external)}


def channels(plan, live):
    current = api("releases/latest")
    tag = "v" + plan["version"]
    main = ref("heads/main")
    sha = plan["inventory"]["sha"]
    if "base" not in plan:
        old = current["tag_name"]
        require(re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+", old) and
                tuple(map(int, old[1:].split("."))) < tuple(map(int, tag[1:].split("."))), "downgrade")
        baseline = ref("tags/" + old)
        # A reviewed delivery-only merge can land on main between two stable tags.
        require((main == baseline or api(f"compare/{baseline}...{main}")["status"] == "ahead")
                and api(f"compare/{main}...{sha}")["status"] == "ahead",
                "candidate is not ahead of the current main / latest tag")
        old_key = api(f"contents/packaging/update-ed25519.pub?ref={baseline}")
        require(base64.b64decode(old_key["content"]) == (ROOT / "packaging/update-ed25519.pub").read_bytes(),
                "previous clients cannot verify new update key")
        published = api("releases?per_page=100")
        require(len(published) < 100, "review release pagination")
        plan["base"] = {"tag": old, "sha": baseline, "main": main, "snapshot": snapshot(current),
                        "linux": {r["tag_name"]: snapshot(r) for r in published
                                  if not r["draft"] and re.fullmatch(r"v[0-9.]+-linux\.[0-9]+", r["tag_name"])},
                        "site": site_state()}
        return
    base = plan["base"]
    require(main == (sha if live else base["main"]), "main moved or not updated")
    require(current["tag_name"] == (tag if live else base["tag"]), "unexpected Latest")
    if not live:
        require(snapshot(current) == base["snapshot"], "previous Latest changed")
    require(ref("tags/" + base["tag"]) == base["sha"] and
            snapshot(api("releases/tags/" + base["tag"])) == base["snapshot"], "previous release changed")
    for linux, frozen in base["linux"].items():
        require(snapshot(api("releases/tags/" + linux)) == frozen, "Linux release changed")
    site = site_state()
    if not live:
        require(site == base["site"], "site changed before publication")
        require(all(r["ref"] != "refs/tags/" + tag for r in api(f"git/matching-refs/tags/{tag}")),
                "stable tag exists before publish")
        return
    require(current["id"] == plan["id"] and ref("tags/" + tag) == sha, "wrong published tag or Latest ID")
    require(site["external"] == base["site"]["external"], "unrelated site files changed")
    version = load(public(SITE + "word/version.json?release=" + site["head"]))
    require(version["version"] == plan["version"], "Word site has not updated")
    summary("Latest、主线、标签、旧正式版、Linux 测试版、站点和 Word 版本均已复核。")


def post_jobs(plan):
    sha = plan["inventory"]["sha"]
    records = api(f"actions/runs?event=release&head_sha={sha}&per_page=100")
    for workflow, jobs in RELEASE_JOBS.items():
        found = [r for r in records["workflow_runs"] if r["path"] == f".github/workflows/{workflow}.yml"
                 and r["head_branch"] == "v" + plan["version"]]
        require(len(found) == 1, f"expected one release event for {workflow}")
        run = found[0]
        check_run(run, workflow, sha, run["id"], run["run_attempt"], "release")
        checked_jobs(run, jobs, RELEASE_SKIPPED.get(workflow, []))
        summary(f"[{workflow} · {len(jobs)} 项通过](https://github.com/{REPO}/actions/runs/{run['id']})")
    summary("发布事件未执行 Apple 芯片安装任务，候选阶段单独核验。")


def execute(env):
    phase = env["PHASE"]
    require(env.get("GITHUB_REPOSITORY") == REPO and env.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
            and env.get("RUNNER_ENVIRONMENT") == "github-hosted", "GitHub-hosted dispatch only")
    require(phase in ("origins", "intake", "ready", "public"), "unknown phase")
    if phase in ("origins", "intake") and not env.get("PREVIOUS"):
        plan = dict(id=number(env["RELEASE_ID"]), inventory=load(env["INVENTORY"]),
                    seal=env["SEAL"], runs=run_list(env["RUNS"]), verifier=env["GITHUB_SHA"])
        validate_input(plan["inventory"], plan["seal"])
        suite(plan)
        inspect_source(plan)
        origins(plan)
    else:
        require(not any(env.get(k) for k in ("INVENTORY", "RUNS", "SEAL")),
                "cannot override a sealed receipt")
        previous = number(env["PREVIOUS"])
        src = env.get("SOURCE_PHASE") or "origins"
        require(src in ("origins", "stage"), "bad receipt source")
        plan = proof(previous, {"intake": src, "ready": "intake", "public": "ready"}[phase])
        plan["previous"] = previous
        summary(f"## v{plan['version']} · `{plan['inventory']['sha']}` · 上一回执 {previous}")
    live = phase == "public"
    if live:
        release, extra = api(f"releases/{plan['id']}"), {}
    else:
        release, extra = load(env["DRAFT"])
    if phase == "origins":
        identity(release, plan, False)
    else:
        release_identity(release, plan, live)
    if phase == "intake":
        verify_files(plan, release, False, extra)
    elif phase == "ready":
        suite(plan, soak=True)
        for key, (rid, attempt) in plan["runs"].items():
            if key != "soak":
                check_run(api(f"actions/runs/{rid}"), key, plan["inventory"]["sha"], rid, attempt)
        require(ref("heads/" + quote(plan["branch"], safe="/")) == plan["inventory"]["sha"], "branch moved")
    elif live:
        post_jobs(plan)
        verify_files(plan, release, True, extra)
    channels(plan, live)
    if live:
        release_identity(api(f"releases/{plan['id']}"), plan, live)
    if phase == "ready":
        plan.update(checked_at=int(time.time()), draft_updated_at=release["updated_at"],
                    approved_ids=sorted(a["id"] for a in release["assets"]))
    plan.update(phase=phase, run=number(env["GITHUB_RUN_ID"]), attempt=number(env["GITHUB_RUN_ATTEMPT"]))
    Path("stable-evidence.json").write_text(json.dumps(plan, sort_keys=True, indent=2) + "\n")
    summary({"origins": "只核构建来源和目标草稿，未校验草稿文件，不可发布。",
             "intake": "仅完成签发件核验。待长测及发布前复核，禁止据此发布。",
             "ready": "发布前技术校验通过。仅发布负责人可按已批准的同版同件执行，变更须重验。",
             "public": "公开发布回检完成。"}[phase])


if __name__ == "__main__":
    try:
        execute(os.environ)
    except Exception as error:
        summary(f"**暂停** · {type(error).__name__} · 未签发本阶段回执。")
        raise

