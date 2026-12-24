"""Reviewed test routes. The scheduler can start source validation only, never publish or sign."""

from __future__ import annotations

import hashlib
import json
import re
from fnmatch import fnmatchcase
from typing import Any

from script.delivery import checks

ROOT = checks.ROOT
REPO = "XXTX-TOP/letter-assistant"
BASE_URL = f"https://github.com/{REPO}/actions/runs/"
SHA = re.compile(r"[0-9a-f]{40}")
HASH = re.compile(r"[0-9a-f]{64}")
# Only workflow_dispatch on these refs enables the two native receipt cases.
RECEIPT_BRANCHES = {"codex/desk2-integration", "codex/desk2-qa-1220", "codex/desk2-proof-1220"}
RECEIPTS = ("draft-receipts (macos-15-intel, x86_64)", "draft-receipts (macos-26, arm64)")
WIN = ("x86, windows-2022", "x64, windows-2025", "arm64, windows-11-arm")
BUILD = ("build (x86)", "build (x64)", "build (arm64)")
LINUX_JOBS = (
    "linux-desktop (ubuntu-22.04, amd64, x86_64)",
    "linux-desktop (ubuntu-22.04-arm, arm64, aarch64)",
    "linux-parity",
)
# Workflow files, fixed harmless parameters, required jobs, functional boundaries.
SUITES: dict[str, tuple[str, dict[str, str], tuple[str, ...], str]] = {
    "pane": (
        "regression",
        {"pane_only": "true", "laboratory": "false"},
        ("delivery", "word-pane"),
        "增量交接检查、Word 窗格和离线编辑器",
    ),
    "editor": (
        "regression",
        {"pane_only": "false", "laboratory": "false"},
        ("delivery", "word-pane", "visual", "regression"),
        "文书引擎、字体、存储、视觉和三轮配对性能",
    ),
    "layout": (
        "regression",
        {"pane_only": "false", "laboratory": "true"},
        ("delivery", "word-pane", "visual", "regression", "laboratory / laboratory"),
        "完整编辑器加百份版式实验",
    ),
    "lab": (
        "layout-lab",
        {"start": "1", "count": "100", "pdf_offset": "0"},
        ("laboratory",),
        "单独复查版式样本和 PDF",
    ),
    "linux": (
        "platforms",
        {"linux_only": "true", "apple_locally": "false", "tag": ""},
        LINUX_JOBS,
        "双架构安装、离线保存、重开、卸载及 OFD 逐页比对",
    ),
    "linux-rootfs": (
        "platforms",
        {"linux_only": "true", "linux_rootfs": "true", "apple_locally": "false", "tag": ""},
        (
            *LINUX_JOBS,
            "linux-loong (loongarch64)",
            "linux-loong (loong64)",
            "linux-community / rootfs (beige, amd64)",
            "linux-community / rootfs (beige, arm64)",
            "linux-community / rootfs (nile, amd64)",
            "linux-community / rootfs (nile, arm64)",
            "linux-community / rootfs (yangtze, amd64)",
            "linux-community / rootfs (buster, amd64)",
            "linux-community / rootfs (buster, arm64)",
            "linux-community / rootfs (bionic, amd64)",
            "linux-community / rootfs (bionic, arm64)",
            "linux-community / layout",
        ),
        "九个系统用户空间及跨系统排版，另验龙芯新旧世界安装、重开和导出",
    ),
    "desktop": (
        "platforms",
        {"linux_only": "false", "apple_locally": "false", "tag": ""},
        ("apple-silicon", "intel", "build-arm", "windows-arm"),
        "macOS 两种架构和 Windows ARM 构建及安装验证",
    ),
    "windows": (
        "windows",
        {"build_from_source": "true"},
        ("test",),
        "Windows 源码打包、卸载、历史文件保护",
    ),
    "win-core": (
        "win-native",
        {},
        (*BUILD, *(f"verify ({item})" for item in WIN)),
        "Windows 原生核心三架构",
    ),
    "win-pair": ("win-pair", {}, (*BUILD, *(f"measure ({item})" for item in WIN)), "Windows 配对性能"),
    "engine": ("engine-compare", {}, ("paired",), "文档引擎同机配对"),
    "peer": (
        "peer",
        {},
        tuple(
            f"peer ({item})"
            for item in ("ubuntu-24.04", "macos-26", "macos-15-intel", "windows-2025", "windows-11-arm")
        ),
        "多平台协作、竞态和冲突恢复",
    ),
    "soak": (
        "soak",
        {"scenario": "projects", "minutes": "120", "release_file": "false"},
        ("offline",),
        "离线长时间编辑",
    ),
    "letters": (
        "soak",
        {"scenario": "letters", "minutes": "120", "release_file": "false"},
        ("offline",),
        "长函和附图稳定性",
    ),
}
# Source validation and post-release verification are intentionally separate.
# cloud.yml consumes the existing public release and can deploy the Word site on release events.
OFFICIAL = ("platforms.yml", "windows.yml", "cloud.yml", "packaging/release_assets.py")
# Entries are additive. '*' includes subdirectories; a change can affect several surfaces.
# owner, patterns, related suite(s), additional review. No pattern can skip a release gate.
MODULES = {
    "controls": (
        "coord",
        ("script/delivery/*", "tests/delivery/*", ".github/actions/*"),
        ("pane",),
        "任务数据、回执和程序权限",
    ),
    "guidance": ("coord", ("*.md", "docs/*"), (), "事实与运行链接"),
    "word": (
        "dev01",
        ("office/*", "tests/layout/word-*", "tests/WordAddin*", "script/check_word_pages.py"),
        ("pane",),
        "Word 和 WPS 原生宿主",
    ),
    "layout": (
        "dev01",
        (
            "src/*docx*",
            "src/*layout*",
            "src/*preview*",
            "src/print-rules*",
            "src/project.js",
            "src/government.js",
            "src/official-rules.js",
            "src/ofd*",
            "tests/layout/*",
            "tests/letter.cjs",
            "tests/visual.py",
        ),
        ("layout",),
        "版心、段落、同页、签章预留与宿主实测",
    ),
    "live-preview": (
        "dev06",
        ("src/preview.js", "tests/preview-input.cjs", "tests/live-preview*.cjs"),
        ("editor",),
        "输入法组词、预览、切换和重开，保留真实输入法确认",
    ),
    "fonts": (
        "dev07",
        (
            "fonts/*",
            "src/*font*",
            "src/song*",
            "src/vendor/*",
            "packaging/*font*",
            "*fonts.py",
            "tests/*font*",
        ),
        ("layout",),
        "来源、许可、缺字和嵌入字节",
    ),
    "archive": (
        "dev05",
        (
            "src/*draft*",
            "src/*vault*",
            "src/*backup*",
            "src/*filing*",
            "src/*archive*",
            "src/*register*",
            "src/daily*",
            "tests/*draft*",
            "tests/*daily*",
            "tests/integration/*",
            "tests/independent/*",
            "tests/*vault*",
            "tests/filing*",
            "tests/register*",
        ),
        ("editor",),
        "旧稿、四图、跨项目隔离和异常回退",
    ),
    "peer": (
        "dev03",
        ("collab/*", "src/peer*", "tests/peer*", "packaging/*eer*"),
        ("peer",),
        "真实跨网环境、断线与隐私",
    ),
    "linux-rootfs": (
        "dev02",
        (
            "tests/linux/rootfs/*",
            ".github/workflows/linux-rootfs.yml",
            "packaging/linux/build.py",
            "packaging/linux/preflight.sh",
        ),
        ("linux-rootfs",),
        "社区镜像和目标桌面实测分别核验",
    ),
    "linux": (
        "dev02",
        ("packaging/linux/*", "tests/linux/*", "tests/linux-parity.py"),
        ("linux",),
        "UOS V20、麒麟 V10 及处理器组合实机",
    ),
    "windows": (
        "dev02",
        ("packaging/*win*", "tests/windows*", "packaging/*.nsi", "windows-native/*"),
        ("windows",),
        "原目录所有权和卸载",
    ),
    "native": (
        "dev02",
        ("windows-native/*", ".github/workflows/win-native.yml"),
        ("win-core",),
        "原生依赖与指令集",
    ),
    "mac": (
        "dev06",
        (
            "packaging/*.swift",
            "packaging/*mac*",
            "tests/*.swift*",
            "tests/native*",
            "tests/mac-installed.sh",
            "tests/mac-quit-hook.cjs",
            "tests/apple*",
            "tests/desktop*",
        ),
        ("desktop",),
        "实窗输入、签名、授权与升级",
    ),
    "security": (
        "dev11",
        (
            "src/*guard*",
            "src/*security*",
            "packaging/*sign*",
            "packaging/*update*",
            "packaging/*elease*",
            "tests/release*",
            "LICENSE",
        ),
        ("layout",),
        "安全与分发审批",
    ),
    "build": (
        "dev02",
        (
            "build*.py",
            "distribution_fonts.py",
            "script/delivery/incremental.py",
            ".codex-plugin/*",
            "packaging/rc*/*",
            "skills/*",
        ),
        ("layout",),
        "打包输入、清单及私有资源隔离",
    ),
    "lab": (
        "dev04",
        ("tests/engine/*", ".github/workflows/engine-compare.yml"),
        ("engine",),
        "可重复的引擎对比",
    ),
    "stability": ("dev04", ("tests/soak*", "tests/endurance*"), ("soak",), "持续编辑与内存压力"),
    "workflow": ("dev11", (".github/workflows/*",), (), "工作流权限和触发条件"),
}
EXTRA = {
    "live-preview": ("desktop", "windows", "linux"),
    "layout": ("linux", "desktop", "windows"),
    "fonts": ("linux", "desktop", "windows"),
    "security": ("linux", "desktop", "windows", "peer"),
    "archive": ("desktop", "windows", "linux", "peer"),
    "build": ("desktop", "windows", "linux"),
    "editor": ("linux", "desktop", "windows"),
    "native": ("win-pair",),
    "word": ("editor",),
    "peer": ("desktop",),
}
STAGES = ("change", "merge", "daily", "candidate", "release")


def digest(data: Any) -> str:
    return hashlib.sha256(
        json.dumps(data, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()
    ).hexdigest()


def modules(path: str) -> set[str]:
    if path.endswith(".md"):
        return {"guidance"}
    matched = {
        key for key, (_, patterns, _, _) in MODULES.items() if any(fnmatchcase(path, p) for p in patterns)
    }
    if path.startswith("src/") or path.startswith("tests/") and not matched:
        matched.add("editor")
    if path.startswith("packaging/") and not matched:
        matched.add("build")
    return matched or {"unknown"}


def compact(selected: set[str]) -> list[str]:
    selected = selected.copy()
    if "linux-rootfs" in selected:
        selected.discard("linux")
    if "lab" in selected and selected.intersection({"pane", "editor"}):
        selected.add("layout")
    if "layout" in selected:
        selected.difference_update({"editor", "pane", "lab"})
    if "editor" in selected:
        selected.discard("pane")
    return sorted(selected)


def route(files: list[str], stage: str = "change") -> dict:
    if stage not in STAGES:
        raise ValueError("unknown testing stage")
    affected = set().union(*(modules(p) for p in files)) if files else {"unknown"}
    selected: set[str] = set()
    later: set[str] = set()
    review = set(checks.plan(files)["review"])
    for key in affected:
        if key in MODULES:
            _, _, suites, why = MODULES[key]
            selected.update(suites)
            review.add(why)
        elif key == "editor":
            selected.add("editor")
        elif key == "unknown":
            selected.add("layout")
            later.update({"linux", "desktop", "windows", "peer"})
            review.add("未分类改动须全量审查")
        later.update(EXTRA.get(key, ()))
    for name in files:
        if name.startswith(".github/workflows/"):
            workflows = {
                lane
                for lane, (workflow, *_) in SUITES.items()
                if name == f".github/workflows/{workflow}.yml"
            }
            if "layout" in workflows:
                workflows = {"layout"}
            selected.update(workflows or {"editor"})
    if stage in {"merge", "daily", "candidate", "release"}:
        selected.update(later)
        selected.add("layout")
    if stage in {"daily", "candidate", "release"}:
        selected.update({"linux", "desktop", "windows", "peer", "win-core"})
    if stage in {"candidate", "release"}:
        selected.update({"engine", "win-pair", "letters", "soak"})
    return {
        "stage": stage,
        "file_count": len(files),
        "modules": sorted(affected),
        "selected": compact(selected),
        "at_integration": sorted(set(compact(selected | later)) - set(compact(selected))),
        "review": sorted(review),
        "release_checks": list(OFFICIAL) if stage == "release" else [],
    }


def jobs(lane: str, ref: str) -> list[str]:
    workflow, _, expected, _ = SUITES[lane]
    if workflow == "regression" and ref in RECEIPT_BRANCHES:
        return [*expected, *RECEIPTS]
    if lane == "desktop" and ref == "codex/desk2-integration":
        return ["desktop-preview (arm64, macos-26)", "desktop-preview (x86_64, macos-15-intel)"]
    return list(expected)


def task(lane: str, sha: str, ref: str, baseline: str) -> dict:
    if not SHA.fullmatch(sha) or not SHA.fullmatch(baseline) or not re.fullmatch(r"codex/[\w./-]+", ref):
        raise ValueError("use a codex branch and full revision and baseline IDs")
    workflow, params, _, _ = SUITES[lane]
    # Git SHA binds all source, CI, action definitions and version files. The
    # explicit digest keeps dependency changes visible in the receipt.
    files = [
        ROOT / f".github/workflows/{workflow}.yml",
        ROOT / "build.py",
        ROOT / ".codex-plugin/plugin.json",
    ]
    if lane == "layout":
        files.append(ROOT / ".github/workflows/layout-lab.yml")
    if lane == "linux-rootfs":
        files.extend(
            [ROOT / ".github/workflows/linux-rootfs.yml", ROOT / "tests/linux/rootfs/sources.json"]
        )
    if lane in {"linux", "linux-rootfs"}:
        files.extend([ROOT / "packaging/linux/runtime.py", ROOT / "packaging/linux/abi.py", ROOT / "tests/linux/ofd-reader.xml"])
    dependencies = {str(p.relative_to(ROOT)): hashlib.sha256(p.read_bytes()).hexdigest() for p in files}
    return {
        "schema": "letter-test-request/1",
        "repo": REPO,
        "sha": sha,
        "suite": lane,
        "ref": ref,
        "workflow": workflow + ".yml",
        "parameters": params,
        "jobs": jobs(lane, ref),
        "baseline": baseline,
        "dependencies": dependencies,
    }


def baseline(lane: str) -> str:
    if lane == "win-pair":
        target = re.findall(
            r"(?m)^\s+PAIR_BASE: '([a-f0-9]{40})'", (ROOT / ".github/workflows/win-pair.yml").read_text()
        )
        if len(target) != 1:
            raise ValueError("missing paired baseline")
        return target[0]
    # Mirror the existing paired benchmark, exclude RC and LAN tags.
    tags = (
        checks.git("tag", "--merged", "HEAD^", "--list", "v[0-9]*", "--sort=-version:refname")
        .decode()
        .splitlines()
    )
    stable = next((t for t in tags if re.fullmatch(r"v\d+\.\d+\.\d+", t)), None)
    if not stable:
        raise ValueError("missing previous release tag and history")
    return checks.git("rev-parse", "--verify", stable + "^{commit}").decode().strip()


def lane_for(workflow: str, inputs: dict) -> str:
    values = {k: str(v).lower() if isinstance(v, bool) else str(v) for k, v in inputs.items()}
    # GitHub includes newly added default-false inputs even on the old paths.
    if workflow == "platforms.yml":
        for option in ("linux_rootfs", "verify_shared_artifacts"):
            if values.get(option) == "false":
                del values[option]
    for lane, (name, params, _, _) in SUITES.items():
        if name + ".yml" == workflow and params == {
            **{k: "" for k, v in params.items() if not v},
            **values,
        }:
            return lane
    raise ValueError("no exact, reviewed source suite for these inputs")
