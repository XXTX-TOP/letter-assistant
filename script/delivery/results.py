"""Small deterministic reports. Do not include raw logs, local paths, document text or credentials."""

from __future__ import annotations

import html
import json
import re
import xml.etree.ElementTree as ET
from collections import Counter
from datetime import datetime
from pathlib import Path

from script.delivery import catalog, handoff

FAIL = {"failure", "timed_out", "action_required", "startup_failure", "stale"}
LABELS = {
    "success": "成功",
    "failure": "失败",
    "skipped": "跳过",
    "cancelled": "取消",
    "running": "执行中",
    "missing": "未执行",
    "unknown": "待核",
    "timed_out": "超时",
    "action_required": "需处理",
    "blocked": "阻塞",
    "warn": "注意",
    "measured": "观察值",
}
# Failure patterns determine routing, not causality. Never close a defect on a keyword match.
DEFECTS = {
    "HF12": (
        "输入与预览、表格提交及重开",
        ("live-preview", "preview-input", "daily-entry.cjs", "stale page"),
    ),
    "DOC-SIGN": ("签发人、文号同排", ("government.cjs", "government-ui.cjs")),
    "SAVE-2": (
        "照片写入回执与跨窗恢复",
        (
            "draft-receipts",
            "draft-handoff",
            "photo-drafts",
            "photo receipt",
            "mac-quit-hook",
            "mac-installed",
        ),
    ),
    "REG-3": (
        "跨项目、单元和正负楼层",
        ("registration-boundaries", "archive-identity", "registration.cjs"),
    ),
    "DAILY-2": ("户数与销项分母", ("daily-room", "daily-ledger")),
    "FONT-2": ("字体识别、嵌入与子集", ("font", "subset", "glyph")),
    "DOC-EXPORT": ("文档生成和导入往返", ("docx", "import.cjs", "ofd", "linux-parity", "pdf")),
    "PKG-2": (
        "安装、权限及回退",
        ("installer", "windows", "linux-desktop", "apple-silicon", "intel", "build-arm", "packag"),
    ),
    "PERF": ("性能阈值", ("performance", "paired", "perf.cjs", "compare.py", "soak", "endurance")),
    "LAYOUT": ("版式、分页、签名位置", ("visual", "laboratory", "layout", "render")),
    "HOST": ("Word 与 WPS 接口", ("word-pane", "word-", "wps")),
    "PEER": ("协作及冲突", ("peer", "race")),
    "QA": ("测试与构建控制", ("delivery", "qa-", "index")),
}


def classify(text: str) -> list[str]:
    return [code for code, (_, words) in DEFECTS.items() if any(w in text.lower() for w in words)][:3] or [
        "UNKNOWN"
    ]


def duration(start: str, end: str) -> int | None:
    try:
        a, b = (datetime.fromisoformat(s.replace("Z", "+00:00")) for s in (start, end))
        return max(0, int((b - a).total_seconds()))
    except (ValueError, TypeError, AttributeError):
        return None


def state(job: dict) -> str:
    if job.get("status") != "completed":
        return (
            "running"
            if job.get("status") in ("queued", "in_progress", "pending", "waiting", "requested")
            else "unknown"
        )
    return job.get("conclusion") or "unknown"


def breakdown(rows: list[dict]) -> dict:
    counts = Counter(row["state"] for row in rows)
    executed = counts["success"] + sum(counts[k] for k in FAIL)
    return {
        "counts": dict(sorted(counts.items())),
        "executed": executed,
        "total": len(rows),
        "success_rate": round(counts["success"] / executed, 5) if executed else None,
        "failure_rate": round(1 - counts["success"] / executed, 5) if executed else None,
        "covered": round(executed / len(rows), 5) if rows else None,
    }


def required_cases(request: dict, job: str) -> tuple[str, ...]:
    if request["workflow"] == "platforms.yml" and job in {"apple-silicon", "intel"}:
        native = (
            "tests/live-preview.cjs",
            "tests/live-preview-ui.cjs",
            "tests/mac-quit-hook.cjs",
            "tests/native.sh",
            "tests/mac-installed.sh",
            "tests/layout/proof.sh",
        )
        return native + (("tests/desktop.sh",) if job == "apple-silicon" else ())
    if request["workflow"] == "windows.yml" and job == "test":
        return (
            "tests/windows.cjs",
            "tests/live-preview-ui.cjs",
            "tests/import.cjs",
            "tests/project-ui.cjs",
            "tests/marks-ui.cjs",
            "tests/workspace.cjs",
            "tests/resident-ui.cjs",
            "tests/fonts-ui.cjs",
        )
    if request["workflow"] != "regression.yml":
        return ()
    return {
        "word-pane": ("tests/live-preview.cjs", "tests/draft-handoff.cjs"),
        "regression": (
            "tests/live-preview-ui.cjs",
            "tests/compare.py",
            "tests/mac-workspace-sync.cjs",
            "tests/font-availability.cjs",
            "tests/daily-entry.cjs",
        ),
        "visual": ("tests/layout/samples.py",),
        "draft-receipts": (
            "tests/draft-receipts.cjs",
            "tests/font-evidence.cjs",
            "tests/mac-search-sync.py",
        ),
    }.get(job.split(" (")[0], ())


def analyze(request: dict, proof: dict, observations: list[dict], *, pending: bool = False) -> dict:
    """A runner receipt can describe finished checks, only final GitHub evidence can confirm the run."""
    url = catalog.BASE_URL + str(proof["databaseId"])
    if proof.get("url") != url or proof.get("headSha") != request["sha"]:
        raise ValueError("evidence commit or repository mismatch")
    expected = request["jobs"]
    if not expected or len(set(expected)) != len(expected):
        raise ValueError("invalid required jobs")
    actual = proof["jobs"]
    seen = Counter(row["name"] for row in actual)
    rows = []
    for job in actual:
        name = job["name"]
        status = state(job)
        failed = [s["name"][:180] for s in job.get("steps", []) if s.get("conclusion") in FAIL]
        if failed and status == "success":
            status = "failure"
        seconds = duration(job.get("startedAt", ""), job.get("completedAt", ""))
        job_id = job.get("databaseId")
        rows.append(
            {
                "name": name,
                "state": status,
                "required": name in expected,
                "seconds": seconds,
                "url": url + (f"/job/{job_id}" if isinstance(job_id, int) else ""),
                "failed_steps": failed,
                "skipped_steps": [
                    s["name"][:180] for s in job.get("steps", []) if s.get("conclusion") == "skipped"
                ],
            }
        )
    for name in expected:
        if seen[name] != 1:
            rows.append(
                {
                    "name": name,
                    "state": "unknown" if seen[name] else "missing",
                    "required": True,
                    "seconds": None,
                    "url": url,
                    "failed_steps": [],
                    "skipped_steps": [],
                }
            )
    outcomes = [r for r in rows if r["required"]]
    # Keep all skipped jobs in the ledger, but only require the selected lane.
    problems = [
        {
            "name": r["name"],
            "state": r["state"],
            "steps": r["failed_steps"],
            "url": r["url"],
            "related": classify(" ".join([r["name"], *r["failed_steps"]])),
        }
        for r in rows
        if (r["required"] and r["state"] != "success") or r["state"] in FAIL
    ]
    env = {}
    cases = []
    metrics = []
    for entry in observations:
        if (
            entry.get("sha") != request["sha"]
            or entry.get("run") != proof["databaseId"]
            or entry.get("attempt") != proof["attempt"]
        ):
            raise ValueError("environment record does not belong to this attempt")
        name = entry["name"]
        if name in env or seen[name] != 1:
            raise ValueError("unbound environment or duplicate job")
        env[name] = entry["environment"]
        for c in entry.get("cases", []):
            if c["state"] not in (
                "success",
                "failure",
                "skipped",
                "cancelled",
                "blocked",
            ) or not re.fullmatch(r"[A-Za-z0-9_./-]{1,150}", c["name"]):
                raise ValueError("invalid case observation")
            row = {"job": name, "name": c["name"], "state": c["state"], "seconds": c.get("seconds")}
            cases.append(row)
            if row["state"] != "success":
                problems.append(
                    {
                        "name": row["name"],
                        "state": row["state"],
                        "steps": [name],
                        "url": url,
                        "related": classify(row["name"]),
                    }
                )
        metrics.extend(entry.get("performance", []))
    for metric in metrics:
        if metric["state"] == "failure":
            problems.append(
                {
                    "name": metric["label"],
                    "state": "failure",
                    "steps": ["compare.py"],
                    "url": url,
                    "related": ["PERF"],
                }
            )
    missing = [
        n
        for n in expected
        if not env.get(n, {}).get("image_version")
        or not env[n].get("arch")
        or not env[n].get("tools")
        or env[n].get("runner") != "github-hosted"
    ]
    for name in missing:
        problems.append(
            dict(name=name, state="missing", steps=["runner environment"], url=url, related=["QA"])
        )
    # Scheduled source checks must exercise the named regressions. A successful wrapper is insufficient.
    for job in expected:
        for test in required_cases(request, job):
            if not any(c["job"] == job and c["name"] == test for c in cases):
                problems.append(
                    dict(name=test, state="missing", steps=[job], url=url, related=classify(test))
                )
                cases.append(dict(job=job, name=test, state="missing", seconds=None))
    matched = not problems and not missing
    confirmed = False
    if not pending:
        try:
            handoff.check_pass({"sha": request["sha"], "run": proof["databaseId"]}, proof, tuple(expected))
            confirmed = matched
        except (ValueError, KeyError):
            confirmed = False
    elapsed = [r["seconds"] for r in rows if r["seconds"] is not None and r["state"] != "skipped"]
    environment = catalog.digest({name: env.get(name) for name in expected})
    return {
        "schema": "letter-results/1",
        "request": request,
        "request_key": catalog.digest(request),
        "condition_key": catalog.digest([request, environment]),
        "environment_key": environment,
        "environment": env,
        "run": proof["databaseId"],
        "url": url,
        "attempt": proof["attempt"],
        "state": state(proof),
        "verified": confirmed,
        "checks_complete": matched,
        "missing_environments": missing,
        "summary": breakdown(outcomes),
        "seconds": duration(proof.get("createdAt", ""), proof.get("updatedAt", ""))
        if not pending
        else None,
        "runner_seconds": sum(elapsed) if elapsed else None,
        "jobs": rows,
        "case_summary": breakdown(cases),
        "cases": cases,
        "performance": metrics,
        "problems": problems,
    }


def brief(result: dict) -> dict:
    return {
        key: result[key]
        for key in (
            "url",
            "run",
            "attempt",
            "state",
            "verified",
            "checks_complete",
            "summary",
            "case_summary",
            "runner_seconds",
            "environment_key",
            "missing_environments",
            "problems",
        )
    }


def as_xml(result: dict) -> bytes:
    root = ET.Element("testsuites", name="LetterAssistant")
    for title, items in (("jobs", result["jobs"]), ("recorded commands", result["cases"])):
        if not items:
            continue
        suite = ET.SubElement(
            root,
            "testsuite",
            name=title,
            tests=str(len(items)),
            failures=str(sum(i["state"] in FAIL for i in items)),
            skipped=str(sum(i["state"] not in FAIL | {"success"} for i in items)),
        )
        for item in items:
            attrs = {"name": item["name"], "classname": item.get("job", result["request"]["suite"])}
            if item["seconds"] is not None:
                attrs["time"] = str(item["seconds"])
            case = ET.SubElement(suite, "testcase", attrs)
            status = item["state"]
            if status in FAIL:
                ET.SubElement(case, "failure", message=status).text = "\n".join(
                    item.get("failed_steps", [])
                )
            elif status != "success":
                ET.SubElement(case, "skipped", message=status)
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def page(result: dict) -> str:
    q = result["request"]

    def e(v: object) -> str:
        return html.escape(str(v))

    def row(values: list) -> str:
        return "<tr>" + "".join(f"<td>{e(c)}</td>" for c in values) + "</tr>"

    title = "测试证据 · " + e(q["suite"])
    status = (
        "同条件托管回执已核"
        if result["verified"]
        else "已核任务数据，待最终运行回执"
        if result["checks_complete"] and result["state"] == "running"
        else "未获完整通过证据"
    )
    details = "".join(
        row(
            [
                j["name"],
                "必需" if j["required"] else "附列",
                LABELS.get(j["state"], j["state"]),
                j["seconds"] if j["seconds"] is not None else "—",
                " / ".join(j["failed_steps"]) or "—",
                len(j["skipped_steps"]),
            ]
        )
        for j in result["jobs"]
    )
    failures = "".join(row([j["name"], j["state"], "、".join(j["related"])]) for j in result["problems"])
    metrics = "".join(
        row(
            [
                m["label"],
                m["before"],
                m["after"],
                "—" if m["change"] is None else f"{m['change']:+.1%}",
                LABELS.get(m["state"], m["state"]),
            ]
        )
        for m in result["performance"]
    )
    missing = "、".join(result["missing_environments"]) or "无"
    counts = result["summary"]["counts"]
    return f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>{title}</title><style>body{{font:16px/1.65 system-ui;margin:auto;padding:3vw;max-width:1100px;color:#192e40}}table{{width:100%;border-collapse:collapse;margin-bottom:24px}}td,th{{text-align:left;border-bottom:1px solid #ccd8dd;padding:.5em;overflow-wrap:anywhere}}th{{background:#ecf4f3}}code{{overflow-wrap:anywhere}}a{{color:#095b75}}h2{{font-size:1.1em}}</style>
<h1>{title}</h1><p><strong>{status}</strong>　<a href="{e(result["url"])}">GitHub #{result["run"]} · 第 {result["attempt"]} 次</a></p>
<p>提交 <code>{e(q["sha"])}</code><br>基线 <code>{e(q["baseline"])}</code><br>参数 <code>{e(json.dumps(q["parameters"], ensure_ascii=False))}</code></p>
<p>必需任务 {result["summary"]["total"]} 项，成功 {counts.get("success", 0)} 项，实际执行 {result["summary"]["executed"]} 项。运行器累计 {result["runner_seconds"] if result["runner_seconds"] is not None else "待核"} 秒，含并行时间。另记录 {result["case_summary"]["total"]} 条子命令。缺环境证据 {e(missing)}。</p>
<h2>待处理</h2><table><tr><th>异常</th><th>状态</th><th>关联线索</th></tr>{failures}</table>
<h2>运行范围</h2><table><tr><th>作业</th><th>范围</th><th>状态</th><th>秒</th><th>失败步骤</th><th>跳过步骤数</th></tr>{details}</table>
<h2>配对基准</h2><table><tr><th>项目</th><th>基线</th><th>本次</th><th>变化</th><th>判断</th></tr>{metrics}</table>
<p>测试通过只适用于此范围。真实设备、宿主兼容、签章、许可和发布审批另行留证。</p></html>"""


def save(folder: Path, result: dict) -> None:
    folder.mkdir(parents=True, exist_ok=True, mode=0o700)
    for name, content in {
        "results.json": (json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode(),
        "junit.xml": as_xml(result),
        "index.html": page(result).encode(),
    }.items():
        path = folder / name
        if path.is_symlink():
            raise ValueError("refusing linked evidence")
        if not path.exists() or path.read_bytes() != content:
            path.write_bytes(content)
