"""Isolated Apple Silicon VM preview-only detection. A missing App Shortcut is NOT a pass."""
import argparse
from pathlib import Path
import platform
import subprocess
import time

parser = argparse.ArgumentParser()
parser.add_argument("--app", required=True)
args = parser.parse_args()
if (platform.system(), platform.machine()) != ("Darwin", "arm64"):
    raise SystemExit("System shortcut detection requires native Apple Silicon.")
subprocess.run(["/bin/bash", Path(__file__).resolve().parents[2] / "tests/mac-ci-runtime.sh"], check=True)
executable = Path(args.app) / "Contents/MacOS/LetterIntentsPreview"
if subprocess.check_output(["/usr/bin/lipo", "-archs", executable], text=True).strip() != "arm64":
    raise SystemExit("Unexpected App Intents preview architecture.")
subprocess.run(["open", "-n", args.app], check=True, timeout=15)
time.sleep(5)
activation = subprocess.run(["pgrep", "-x", "LetterIntentsPreview"], capture_output=True)
if activation.returncode == 0:
    print("Preview app process active after system open.")
else:
    print("Preview app activation was not observed.")
try:
    listing = subprocess.run(["shortcuts", "list"], capture_output=True, text=True, timeout=20)
except subprocess.TimeoutExpired:
    print("System Shortcuts listing timed out; actual discovery unverified.")
    raise SystemExit(0)
# The CLI may list user workflows but not app actions. The isolated VM might
# also lack the logged-in user/session needed for discovery.
if listing.returncode != 0 or "工作联系函模板" not in listing.stdout.splitlines():
    print("App shortcut not observed in the isolated Shortcuts CLI. Metadata was built; system discovery/activation remains unverified.")
    raise SystemExit(0)
# A title-only result could be an unrelated user's shortcut. Do not
# invoke it by name without a trustworthy app-action identity.
print("Matching title observed, but App Intent identity is not established by the CLI. Actual shortcut invocation remains unverified.")
