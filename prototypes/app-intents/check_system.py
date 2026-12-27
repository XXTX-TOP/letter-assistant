"""Run only the preview fixture, on a clean, reviewed PR guest."""
import argparse
import os
from pathlib import Path
import plistlib
import subprocess
import tempfile

parser = argparse.ArgumentParser()
parser.add_argument("--app", type=Path, required=True)
args = parser.parse_args()
app = args.app.resolve(strict=True)
if not (os.environ.get("LETTER_MAC_ISOLATED") == "1"
        and os.environ.get("GITHUB_ACTIONS") == "true"
        and os.environ.get("RUNNER_ENVIRONMENT") == "self-hosted"):
    raise SystemExit("An isolated Actions guest is required.")
base = Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
if app != base / "letter-intents-proof/Build/LetterIntentsPreview.app":
    raise SystemExit("Unexpected preview location.")
info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
if info.get("CFBundleIdentifier") != "com.xxtx.letter-assistant.intents-preview":
    raise SystemExit("Unexpected application identity.")
subprocess.run(["/usr/bin/codesign", "--verify", "--strict", "--deep", str(app)], check=True)
with tempfile.TemporaryDirectory(dir=base) as temp:
    driver = Path(temp) / "preview-launch"
    subprocess.run(["xcrun", "swiftc", "-parse-as-library", str(Path(__file__).with_name("LaunchPreview.swift")),
                    "-o", str(driver)], check=True)
    subprocess.run([str(driver), str(app)], check=True, timeout=65)
