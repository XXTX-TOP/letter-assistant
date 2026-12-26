"""Opt-in real Apple Silicon proof; fixed synthetic text only, no live data."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
PROFILE = "(version 1) (allow default) (deny network*)"
parser = argparse.ArgumentParser()
parser.add_argument("--model", choices=("qwen25", "qwen3", "deepseek14", "kimilinear"), required=True)
parser.add_argument("--model-dir", type=Path, required=True)
parser.add_argument("--python", type=Path, required=True)
args = parser.parse_args()
# Prove actual OS policy denial before any inference.
check = subprocess.run(["/usr/bin/sandbox-exec", "-p", PROFILE, "/usr/bin/python3", "-c",
                        "import socket; socket.socket().connect(('127.0.0.1', 9))"],
                       capture_output=True, timeout=15)
assert check.returncode != 0 and (b"PermissionError" in check.stderr or b"Operation not permitted" in check.stderr), "Network isolation not proved"
sample = {"action": "polish", "text": "示例事项拟于2026年12月25日办理，预计费用100.20元，尚未审批。"}
command = ["/usr/bin/sandbox-exec", "-p", PROFILE, str(args.python), "-I", "-B",
           str(ROOT / "local_ai/qwen.py"), "review", "--model", args.model,
           "--model-dir", str(args.model_dir)]
environment = {"HOME": str(Path.home()), "PATH": "/usr/bin:/bin", "HF_HUB_OFFLINE": "1",
               "TRANSFORMERS_OFFLINE": "1", "HF_HUB_DISABLE_TELEMETRY": "1",
               "DO_NOT_TRACK":"1","TOKENIZERS_PARALLELISM":"false","PYTHONNOUSERSITE":"1"}
start = time.monotonic()
result = subprocess.run(command, input=json.dumps(sample, ensure_ascii=False).encode(),
                        capture_output=True, timeout=(610 if args.model == "kimilinear" else 310 if args.model == "deepseek14" else 180), env=environment)
elapsed = time.monotonic() - start
try:
    payload = json.loads(result.stdout)
except ValueError:
    raise SystemExit("Local process did not return JSON (possible hosted runtime limitation).") from None
if result.returncode != 0 or not payload.get("ok"):
    raise SystemExit(f"Local model execution failed: {payload.get('error', 'unknown')}")
text = "".join(payload["suggestion"].split())
assert "2026年12月25日" in text, "Date preservation failed"
assert "100.20元" in text, "Amount preservation failed"
assert any(x in text for x in ("尚未审批", "未审批", "待审批", "尚未批准", "未获审批", "尚未通过审批")), "Unapproved status preservation failed"
assert "<think>" not in text and "</think>" not in text
print(f"PASS real {args.model} isolated MLX inference; date/amount/unapproved status preserved; wall seconds {elapsed:.2f}")
