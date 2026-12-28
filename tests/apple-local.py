"""Opt-in Apple silicon package check. Run against an unpacked, disposable copy only."""
import argparse
import json
import os
from pathlib import Path
import platform
import plistlib
import re
import subprocess
import sys
from tempfile import TemporaryDirectory


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("package", type=Path)
    args.add_argument("--signed", action="store_true", help="Verify the signed update manifest too")
    args.add_argument("--updates-only", action="store_true", help="Only recheck the packaged bytes and updater")
    opt = args.parse_args()
    pkg = opt.package.resolve(strict=True)
    root = Path(__file__).resolve().parents[1]
    if platform.system() != "Darwin" or platform.machine() != "arm64" or os.getenv("CI"):
        raise SystemExit("请在指定的 Apple 芯片 Mac 上直接运行。")
    if not __debug__ or int(platform.mac_ver()[0].split(".")[0]) < 26:
        raise SystemExit("本次完整平台验证需要 macOS 26 或更高版本，且 Python 需启用断言。")
    version = json.loads((root/".codex-plugin/plugin.json").read_text())["version"]
    if pkg.name != "LetterAssistant-"+version+"-macOS-arm64-Setup.pkg":
        raise SystemExit("安装包与本次代码版本或架构不符。")
    print("Apple silicon", platform.mac_ver()[0], "cores", os.cpu_count(), "package", pkg.name, flush=True)
    with TemporaryDirectory(prefix="letter-apple-") as temp:
        base = Path(temp).resolve()
        home, scratch = base/"home", base/"tmp"
        home.mkdir()
        scratch.mkdir()
        env = dict(PATH=os.environ["PATH"], LANG="en_US.UTF-8", HOME=str(home), CFFIXED_USER_HOME=str(home),
                   TMPDIR=str(scratch), LETTER_APPLE_LOCAL="1", LETTER_APPLE_TEMP=str(base),
                   LETTER_SWIFT_CACHE=str(base/"swift-cache"), PYTHONDONTWRITEBYTECODE="1")
        def run(*cmd, capture=False):
            return subprocess.run(cmd, cwd=root, env=env, check=True,
                                  stdout=subprocess.PIPE if capture else None, text=True, timeout=420).stdout
        run("python3","-B","build.py","--macos")
        run("/usr/sbin/pkgutil","--expand-full",pkg,base/"pkg")
        component = "LetterAssistant-"+version+"-macOS-arm64.pkg"
        if tuple(map(int, version.split("."))) >= (1, 6, 19):
            run("python3", "-B", "packaging/mac-installer.py", pkg, "--verify-setup")
        app = base/"pkg"/component/"Payload/工作联系函助手.app"
        binary = app/"Contents/MacOS/LetterAssistant"
        run("/usr/bin/codesign","--verify","--strict","--deep",app)
        peer = binary.with_name("LetterPeer")
        run("/usr/bin/codesign","--verify","--strict",peer)
        assert (app/"Contents/Resources/Go-LICENSE.txt").stat().st_size > 0
        for executable in (binary, peer):
            assert run("lipo","-archs",executable,capture=True).strip() == "arm64"
        assert re.search(r"platform\s+MACOS\s*$",run("xcrun","vtool","-show-build",binary,capture=True),re.M)
        assert re.search(r"minos\s+26\.0(?:\.0)?\s*$",run("xcrun","vtool","-show-build",binary,capture=True),re.M)
        info = plistlib.loads((app/"Contents/Info.plist").read_bytes())
        assert info["CFBundleSupportedPlatforms"] == ["MacOSX"] and info["CFBundleShortVersionString"] == version
        assert info["LSMinimumSystemVersion"] == "26.0" and "LSMinimumSystemVersionByArchitecture" not in info
        resources = app/"Contents/Resources"
        assert (resources/"LetterAssistant.html").read_bytes() == (root/"dist/macos/LetterAssistant.html").read_bytes()
        assert (resources/"LICENSE.txt").read_bytes() == (root/"LICENSE").read_bytes()
        for name in ["Song.ttf","LetterFang.ttf","Font-notice.txt","Noto-OFL.txt","Zhuque-OFL.txt"]:
            assert (resources/name).read_bytes() == (root/"fonts"/name).read_bytes()
        expected = base/"CandidateWord.xml"
        run(sys.executable,"-B","office/package.py","--word-manifest",expected)
        assert (resources/"LetterAssistant.xml").read_bytes() == expected.read_bytes()
        print("Verified Mach-O platform, bundle platform, Word manifest, signature and installed resources in staging", flush=True)
        if not opt.updates_only:
            run("bash","tests/native.sh")
            run("bash","tests/desktop.sh")
        run("swiftc","-parse-as-library","-target","arm64-apple-macos26.0","-module-cache-path",base/"swift-cache",
            "-framework","Cocoa","-framework","WebKit","packaging/Updates.swift","tests/UpdateTest.swift","-o",base/"UpdateQA")
        run(base/"UpdateQA",pkg,*(["--release"] if opt.signed else []))
        print("Apple silicon check passed", "updater only" if opt.updates_only else "native, desktop and updater")


if __name__ == "__main__":
    main()
