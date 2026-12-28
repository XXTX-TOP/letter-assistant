"""Check only the built preview's launch. Shortcut discovery is a separate observation."""
import argparse
import os
from pathlib import Path
import platform
import plistlib
import subprocess
import tempfile

parser = argparse.ArgumentParser()
parser.add_argument("--app", type=Path, required=True)
args = parser.parse_args()
if (platform.system(), platform.machine()) != ("Darwin", "arm64"):
    raise SystemExit("System shortcut detection requires native Apple Silicon.")
subprocess.run(["/bin/bash", Path(__file__).resolve().parents[2] / "tests/mac-ci-runtime.sh"], check=True)
app = args.app.resolve(strict=True)
base = Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
if app != base / "letter-intents-proof/Build/LetterIntentsPreview.app":
    raise SystemExit("Unexpected preview location.")
executable = app / "Contents/MacOS/LetterIntentsPreview"
if not executable.is_file() or executable.resolve(strict=True) != executable:
    raise SystemExit("Unexpected preview executable location.")
if subprocess.check_output(["/usr/bin/lipo", "-archs", executable], text=True).strip() != "arm64":
    raise SystemExit("Unexpected App Intents preview architecture.")
info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
if (info.get("CFBundleIdentifier") != "com.xxtx.letter-assistant.intents-preview" or
        info.get("CFBundleExecutable") != executable.name):
    raise SystemExit("Unexpected application identity.")
subprocess.run(["/usr/bin/codesign", "--verify", "--strict", "--deep", str(app)], check=True)
with tempfile.TemporaryDirectory(dir=base) as temp:
    driver = Path(temp) / "preview-launch"
    subprocess.run(["xcrun", "swiftc", "-parse-as-library", "-target", "arm64-apple-macos26.0",
                    str(Path(__file__).with_name("LaunchPreview.swift")),
                    "-o", str(driver)], check=True)
    subprocess.run([str(driver), str(app)], check=True, timeout=65)
