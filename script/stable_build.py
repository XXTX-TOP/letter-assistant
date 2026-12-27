"""Hosted assembly and staging. No key or publishing credential in the builder job."""
import base64
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import mac_runner_policy
import stable_gate as gate
from release_order import canonical, signature_input, version_sha

require = gate.require
ROOT = gate.ROOT
OUT = ROOT / "stable-files"
REPORT = ROOT / "stable-evidence.json"


def notes(version):
    rows = next(s for s in gate.load((ROOT / "src/handbook.json").read_bytes()) if s[0] == "更新日志")
    entries = [item[1].split(None, 1)[1] for item in rows[1:] if len(item) == 2
               and item[1].split(None, 1)[:1] == [version] and len(item[1].split(None, 1)) == 2]
    require(entries, "no version-specific release notes in the handbook")
    mac_install = ("Mac 新版要求 Apple 芯片和 macOS 26 或更高版本。首次请手动安装 arm64-Setup.pkg，此后可在应用内更新。Intel 或旧系统请保留 [1.6.18](https://github.com/XXTX-TOP/letter-assistant/releases/tag/v1.6.18)。"
                   if gate.ASSETS["mac_arches"](version) == ("arm64",)
                   else "Mac 初次安装请选择对应架构的 Setup.pkg。")
    return (f"## 工作联系函助手 {version}\n\n" + "\n\n".join(entries)
            + "\n\n更新前请备份草稿和台账。" + mac_install +
            "应用内更新清单有独立签名，安装包未使用 Apple 开发者证书签名，未经 Apple 公证。"
            "Windows 安装包未做 Authenticode 签名。\n\n"
            "本软件限非商业使用。请参阅 LICENSE.txt。真实分页请在 Word 或 WPS 中复核。\n")


def command(*args):
    subprocess.run([sys.executable, "-B", *args], check=True, timeout=180,
                   env={k: v for k, v in os.environ.items() if k not in ("GH_TOKEN", "GITHUB_TOKEN")})


def inventory(folder, version):
    names = set(gate.ASSETS["names"](version)) - {gate.update_name(version)}
    require(not folder.is_symlink() and {p.name for p in folder.iterdir()} == names, "unsigned inventory differs")
    return {name: {"sha256": gate.ASSETS["sha"](folder / name), "size": (folder / name).stat().st_size}
            for name in sorted(names)}


def build(plan, folder, *, historical_rehearsal=False):
    version = plan["version"]
    folder.mkdir()
    gate.origins(plan, folder)
    if historical_rehearsal:
        # Read-only replay of older published tags predating the portable artifact.
        # Actual release assembly must never fall back to a rebuild.
        command("build.py", "--forms")
        command("build_cloud.py")
        command("office/package.py")
        for name, source in gate.portable_sources(version).items():
            shutil.copyfile(ROOT / "dist" / source, folder / name)
    else:
        plan["portable_origin"] = gate.portable_release(plan, folder)
    shutil.copyfile(ROOT / "LICENSE", folder / "LICENSE.txt")
    if gate.update_name(version) != gate.UPDATE:
        # Keep older clients on the exact last compatible signed release.
        legacy = ROOT / "packaging/legacy-updates-1.6.18.json"
        require(gate.ASSETS["sha"](legacy) == gate.ASSETS["LEGACY_SHA"], "invalid 1.6.18 feed")
        with (folder / gate.UPDATE).open("xb") as dest:
            dest.write(legacy.read_bytes())
    files = inventory(folder, version)
    gate.validate_files(files, version)
    return files


def preflight(env):
    mac_runner_policy.check(ROOT)
    sha, version = env["GITHUB_SHA"], env["VERSION"]
    require(gate.ASSETS["mac_arches"](version) == ("arm64",), "historical Mac releases are read-only")
    require(version_sha(version, sha) == env["GITHUB_REF_NAME"], "not the immutable order ref")
    require(gate.load((ROOT / ".codex-plugin/plugin.json").read_bytes())["version"] == version, "wrong version")
    inv = {"sha": sha, "tree": subprocess.check_output(["git", "rev-parse", "HEAD^{tree}"], text=True).strip()}
    plan = dict(phase="preflight", run=gate.number(env["GITHUB_RUN_ID"]), attempt=1, verifier=sha,
                version=version, inventory=inv, branch=env["GITHUB_REF_NAME"],
                notes=gate.fingerprint(notes(version).encode()))
    gate.channels(plan, False)
    require(gate.ref("heads/" + plan["branch"]) == sha, "order ref moved")
    require(not any(r["ref"] == "refs/tags/v" + version for r in gate.api("git/matching-refs/tags/v" + version)),
            "tag already exists")
    REPORT.write_bytes(canonical(plan))
    gate.summary("版本、说明、提交、更新公钥与旧渠道已锁定。允许开始构建及长测。")


def assemble(env):
    previous = gate.number(env["PREVIOUS"])
    plan = gate.proof(previous, "preflight")
    version, inv = plan["version"], plan["inventory"]
    require(version == env["VERSION"] and plan["branch"] == env["GITHUB_REF_NAME"]
            == version_sha(version, env["GITHUB_SHA"]), "preflight for different order")
    plan.update(phase="assemble", previous=previous, run=gate.number(env["GITHUB_RUN_ID"]),
                runs=gate.run_list(env["RUNS"]))
    gate.suite(plan)
    gate.channels(plan, False)
    inv["artifacts"] = build(plan, OUT)
    gate.inspect_source(plan)
    gate.suite(plan, soak=True)
    require(plan["notes"] == gate.fingerprint(notes(version).encode()), "preflight notes changed")
    REPORT.write_bytes(canonical(plan))
    gate.summary("原始交付件已组装，同提交长测通过。等待受控设备签署指定发布单。")


def signed_files(plan, envelope, folder, public_key):
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
    require(inventory(folder, plan["version"]) == plan["inventory"]["artifacts"], "unsigned file changed")
    payload, ticket = signature_input(plan, plan["version"], plan["verifier"], plan["run"])
    public = Ed25519PublicKey.from_public_bytes(public_key)
    public.verify(base64.b64decode(envelope["order"], validate=True), ticket)
    update = envelope["update"]
    require(set(update) == {"payload", "signature"} and
            base64.b64decode(update["payload"], validate=True) == payload, "unbound Mac update")
    public.verify(base64.b64decode(update["signature"], validate=True), payload)
    with (folder / gate.update_name(plan["version"])).open("xb") as dest:
        dest.write(canonical(update) + b"\n")
    table = gate.ASSETS["checksums"](folder, plan["version"])
    (folder / gate.SUMS).write_bytes(table)
    return gate.fingerprint(table)


def stage(env):
    rid = gate.number(env["PREVIOUS"])
    plan = gate.proof(rid, "assemble")
    require(plan["branch"] == env["GITHUB_REF_NAME"] == version_sha(plan["version"], env["GITHUB_SHA"]),
            "wrong staging branch")
    gate.channels(plan, False)
    gate.inspect_source(plan)
    OUT.mkdir()
    with gate.archive(rid, "unsigned-1") as z:
        files = plan["inventory"]["artifacts"]
        require(sorted(z.namelist()) == sorted(files), "unexpected files in build")
        for name, meta in files.items():
            (OUT / name).write_bytes(gate.member(z, name, meta["size"]))
    key = base64.b64decode((ROOT / "packaging/update-ed25519.pub").read_text().strip(), validate=True)
    plan["seal"] = signed_files(plan, gate.load(env["ENVELOPE"]), OUT, key)
    command("packaging/sign_updates.py", "--verify", "--dist", str(OUT))
    require(plan["notes"] == gate.fingerprint(notes(plan["version"]).encode()), "release notes changed")
    plan.update(phase="stage", previous=rid, run=gate.number(env["GITHUB_RUN_ID"]), attempt=1)
    REPORT.write_bytes(canonical(plan))
    gate.summary("发布单、签名和全量文件已复核，允许上传未公开草稿。")


def release_files(plan):
    inv = plan["inventory"]["artifacts"]
    names = gate.ASSETS["names"](plan["version"]) + [gate.SUMS]
    require({p.name for p in OUT.iterdir()} == set(names), "unapproved file in upload")
    require(gate.ASSETS["sha"](OUT / gate.SUMS) == plan["seal"] and
            gate.ASSETS["checksums"](OUT, plan["version"]) == (OUT / gate.SUMS).read_bytes(),
            "seal mismatch before upload")
    for name, info in inv.items():
        require(gate.ASSETS["sha"](OUT / name) == info["sha256"], "changed file before upload")
    return names


def upload(env):
    # A server may have accepted a draft or a file before the response was lost.
    # Reconcile the exact existing draft and skip its matching files on retry.
    for attempt in range(3):
        try:
            return upload_once(env)
        except (subprocess.TimeoutExpired, TimeoutError, subprocess.CalledProcessError):
            if attempt == 2:
                raise
            time.sleep(10 * (attempt + 1))


def upload_once(env):
    """Only creates drafts and adds missing approved assets. No public release operation here."""
    plan = gate.load(REPORT.read_bytes())
    sha, version = env["GITHUB_SHA"], plan["version"]
    require(plan["verifier"] == sha and plan["run"] == gate.number(env["GITHUB_RUN_ID"])
            and plan["phase"] == "stage" and plan["branch"] == env["GITHUB_REF_NAME"] == version_sha(version, sha),
            "invalid upload binding")
    names = release_files(plan)
    tag, title, body = "v" + version, "工作联系函助手 v" + version, notes(version)
    require(gate.fingerprint(body.encode()) == plan["notes"], "notes changed")
    gate.channels(plan, False)
    all_releases = gate.api("releases?per_page=100")
    require(len(all_releases) < 100, "incomplete release list")
    matches = [r for r in all_releases if r["tag_name"] == tag]
    if not matches:
        request = dict(tag_name=tag, target_commitish=sha, name=title, body=body, draft=True, prerelease=False)
        raw = subprocess.check_output(["gh", "api", "--hostname", "github.com", "--method", "POST",
                                       f"repos/{gate.REPO}/releases", "--input", "-"],
                                      input=canonical(request), timeout=60)
        matches = [gate.load(raw)]
    require(len(matches) == 1, "more than one draft")
    draft = matches[0]
    plan["id"] = gate.number(draft["id"])
    gate.identity(draft, plan, False)
    require(draft["name"] == title and draft["body"] == body, "different draft text")
    assets = gate.unique([(a["name"], a) for a in draft["assets"]])
    require(set(assets) <= set(names), "unexpected existing assets")
    for name in names:
        path = OUT / name
        if name in assets:
            a = assets[name]
            require(a["digest"] == "sha256:" + gate.ASSETS["sha"](path)
                    and a["state"] == "uploaded" and a["size"] == path.stat().st_size, "draft collision")
            continue
        # Only an explicit, versioned allowlist can reach uploads.github.com.
        url = f"https://uploads.github.com/repos/{gate.REPO}/releases/{plan['id']}/assets?name={name}"
        subprocess.run(["curl", "-q", "-fsS", "--max-time", "180", "--proto", "=https",
                        "-H", "@-", "-H", "Content-Type: application/octet-stream",
                        "--data-binary", "@" + str(path), "-o", os.devnull, url],
                       input=("Authorization: Bearer " + env["GH_TOKEN"] + "\n").encode(), check=True)
    draft = gate.api(f"releases/{plan['id']}")
    gate.release_identity(draft, plan, False)
    gate.ASSETS["verify_release"]({"tagName": tag, "assets": draft["assets"]},
                                  (OUT / gate.SUMS).read_bytes(), version)
    require(draft["name"] == title and draft["body"] == body, "draft changed")
    REPORT.write_bytes(canonical(plan))
    gate.summary(f"未公开草稿 {plan['id']} 已上传。需继续执行 intake 与 ready。")


if __name__ == "__main__":
    require(os.environ["RUNNER_ENVIRONMENT"] == "github-hosted" and os.environ["GITHUB_REPOSITORY"] == gate.REPO
            and os.environ["GITHUB_EVENT_NAME"] == "workflow_dispatch" and os.environ["GITHUB_RUN_ATTEMPT"] == "1",
            "hosted first-attempt dispatch required")
    {"preflight": preflight, "assemble": assemble, "stage": stage, "upload": upload}[sys.argv[1]](os.environ)

