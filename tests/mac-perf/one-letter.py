"""One offline Mac letter. No host applications, window, or comparison loop."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory


ROOT = Path(__file__).resolve().parents[2]
PROBE = Path("tests/mac-perf/PreviewProbe.swift")
FIXTURE = PROBE.with_name("one-letter.js")


def main():
    if len(sys.argv) != 1 or sys.platform != "darwin" or os.getenv("RUNNER_ENVIRONMENT") or os.getenv("CI"):
        raise SystemExit("Only a single local Mac check is supported. Use Compare document engines for CI.")
    commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    with TemporaryDirectory(prefix="letter-one-") as folder:
        work = Path(folder)
        # Do not use dist/, installed apps, untracked files or a mutable working
        # copy. Archive the recorded revision, including the fixture and fonts.
        parts = [".codex-plugin/plugin.json", "build.py", "distribution_fonts.py", "LICENSE",
                 "fonts", "src", "packaging/brand.png", "packaging/handbook.py", "packaging/Updates.swift",
                 "packaging/NativeMedia.swift", PROBE, FIXTURE]
        archive = work / "inputs.tar"
        subprocess.run(["git", "archive", "-o", archive, commit, "--", *parts], cwd=ROOT, check=True)
        subprocess.run(["tar", "-xf", archive], cwd=work, check=True)
        subprocess.run([sys.executable, "-B", "build.py", "--macos"], cwd=work, stdout=sys.stderr, check=True)
        page = work / "dist/macos/LetterAssistant.html"
        for font in ("LetterFang.ttf", "Song.ttf"):
            shutil.copyfile(work / "fonts" / font, page.parent / font)
        binary = work / "probe"
        subprocess.run(["swiftc", "-parse-as-library", "-O", "-D", "LETTER_TEST_FIXTURES",
                        "-framework", "Cocoa", "-framework", "WebKit",
                        "packaging/Updates.swift", "packaging/NativeMedia.swift", PROBE, "-o", binary],
                       cwd=work, check=True)
        report = work / "one.json"
        subprocess.run([binary, page, work / FIXTURE, report], cwd=work,
                       stdout=sys.stderr, check=True, timeout=24)
        data = json.loads(report.read_bytes())
        if data["hosted"] or data["visible"] or not data["fullMatch"] or data["timing"]["all"]["n"] != 24:
            raise SystemExit("Incomplete isolated document check")
        data["commit"] = commit
        data["pageSha256"] = hashlib.sha256(page.read_bytes()).hexdigest()
        print(json.dumps(data, sort_keys=True))


if __name__ == "__main__":
    main()
