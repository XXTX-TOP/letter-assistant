"""Preservation checks. Only the replacement phase runs candidate setups on hosted Windows."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys
import time

EDITOR = {"LetterAssistant.exe", "LetterAssistant.html", "Noto-OFL.txt",
          "Zhuque-OFL.txt", "Font-notice.txt"}
PRODUCTS = {
    "editor": ("XXTXLetterAssistant", EDITOR | {"Uninstall.exe"}),
    "native": ("XXTX-Letter-Native", {"LetterNative.exe", "LetterPeer.exe",
                                      "Licenses.txt", "Go-LICENSE.txt", "Uninstall.exe"}),
    "arm64": ("XXTXLetterAssistant-ARM64", EDITOR),
}


def samples(local, product):
    root = local / "Programs" / PRODUCTS[product][0]
    profile = local / ("XXTX-Letter-Native" if product == "native" else "LA02-Test")
    return root, {
        root / "本地.草稿.json": b'{"synthetic":true,"id":"LA02"}',
        root / "档案" / "原稿.docx": b"synthetic document sentinel",
        root / "档案" / "附件" / "图片.bin": bytes(range(256)),
        profile / "LA02-verify" / "发文台账.csv": "demo,已留存\n".encode(),
    }


def inspect_files(local, fixtures):
    report = {}
    for file, expected in fixtures.items():
        if not file.is_file() or file.is_symlink() or file.read_bytes() != expected:
            raise ValueError(f"User sample missing or changed: {file.name}")
        stat = file.stat()
        report[file.relative_to(local).as_posix()] = [
            sha256(expected).hexdigest(), stat.st_size, stat.st_ino, stat.st_mtime_ns]
    return report


def check(local, runner, product, stage):
    root, fixtures = samples(local, product)
    record = runner / f"LA02-{product}.json"
    if stage == "seed":
        if root.exists() or record.exists() or any(path.exists() for path in fixtures):
            raise ValueError("Expected a clean, isolated runner")
        for path, data in fixtures.items():
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("xb") as dest:
                dest.write(data)
        with record.open("x", encoding="utf8") as dest:
            json.dump(inspect_files(local, fixtures), dest)
        return
    if stage not in ("installed", "removed"):
        raise ValueError("Unrecognized check phase")
    if inspect_files(local, fixtures) != json.loads(record.read_text(encoding="utf8")):
        raise ValueError("Synthetic documents were overwritten or replaced")
    owned = PRODUCTS[product][1]
    if stage == "installed":
        for name in owned:
            path = root / name
            if not path.is_file() or path.is_symlink() or not path.stat().st_size:
                raise ValueError(f"Missing installed component: {name}")
    else:
        remaining = {p for p in root.rglob("*") if p.is_file() or p.is_symlink()}
        if remaining != {f for f in fixtures if root in f.parents}:
            raise ValueError("Program files or unexpected files remain after uninstall")


def wait_removed(root, owned):
    # NSIS may finish cleanup from a temporary process.
    limit = time.monotonic() + 8
    while time.monotonic() < limit and any((root/name).exists() for name in owned):
        time.sleep(0.2)


def locked_removal(local, runner, product, setup):
    """Exercise the real removal retry path only in the existing hosted job."""
    if (sys.platform != "win32" or os.environ.get("GITHUB_ACTIONS") != "true" or
            os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted" or
            local != Path(os.environ["LOCALAPPDATA"]) or runner != Path(os.environ["RUNNER_TEMP"])):
        raise ValueError("Requires the disposable Windows job")
    import winreg
    from tempfile import TemporaryDirectory
    root, fixtures = samples(local, product)
    entry, binary = {"editor": ("XXTXLetterAssistant", "LetterAssistant.exe"),
                     "native": ("XXTXLetterNative", "LetterNative.exe")}[product]
    target, uninstaller = root / binary, root / "Uninstall.exe"
    key = "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\" + entry
    view = winreg.KEY_READ | winreg.KEY_WOW64_32KEY

    def registration():
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key, 0, view) as handle:
            command, state = (winreg.QueryValueEx(handle, name)[0]
                              for name in ("UninstallString", "FileRecords"))
            if command != f'"{uninstaller}"' or state != "1":
                raise ValueError("Missing completed installation or retry entry")
            with winreg.OpenKey(handle, "Files", 0, view) as files:
                return tuple(winreg.QueryValueEx(files, str(path))[0] for path in (target, uninstaller))

    before = registration()
    if not all(before):
        raise ValueError("Empty installation proof")
    keep = {**fixtures, target: target.read_bytes(), uninstaller: uninstaller.read_bytes()}
    evidence = inspect_files(local, keep)
    with TemporaryDirectory(dir=runner) as tmp:
        # Run a copy with _?= last so the exit code belongs to the uninstaller,
        # not its asynchronous launcher. Never run a registry-provided command.
        tool = Path(tmp) / "LA02-remove.exe"
        tool.write_bytes(keep[uninstaller])

        def remove(expected):
            proc = subprocess.run(f'"{tool}" /S _?={root}', cwd=tmp, timeout=60, check=False)
            if proc.returncode != expected:
                raise ValueError(f"Removal returned {proc.returncode}, expected {expected}")

        with target.open("rb"):
            remove(7)
        if registration() != before or inspect_files(local, keep) != evidence:
            raise ValueError("Removal lost the locked file, retry entry, proof or user files")
        remove(0)
    check(local, runner, product, "removed")
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key, 0, view):
            raise ValueError("Stale uninstall entry after successful retry")
    except FileNotFoundError:
        pass
    silent(setup, 0)
    check(local, runner, product, "installed")
    print(product, "locked removal retained the retry entry, unlocked removal and reinstall passed")


def replacements(local, runner, product, setup, run, probe=None):
    """One clean reinstall and two conflicting files on a disposable runner."""
    check(local, runner, product, "removed")
    root, fixtures = samples(local, product)
    for _ in range(2):
        run(setup, 0)
        check(local, runner, product, "installed")
    if probe is not None:
        probe(local, runner, product, setup)
    names = {"editor": ("Font-notice.txt", "Noto-OFL.txt"),
             "native": ("Licenses.txt", "Go-LICENSE.txt")}[product]
    edited, swapped = (root/name for name in names)
    if any(path.stat().st_nlink != 1 for path in (edited,swapped)):
        raise ValueError("Expected regular, isolated license files")
    original, copy = edited.read_bytes(), swapped.read_bytes()
    edited_stat, swapped_stat = edited.stat(), swapped.stat()
    modified = bytes([original[0] ^ 1]) + original[1:]

    def rewrite(data):
        edited.write_bytes(data)
        os.utime(edited, ns=(edited_stat.st_atime_ns, edited_stat.st_mtime_ns))
        if edited.stat().st_ino != edited_stat.st_ino or edited.stat().st_size != edited_stat.st_size:
            raise ValueError("Expected an in-place edit")

    checks = {**fixtures, edited:modified, swapped:copy}
    rewrite(modified)
    changed = inspect_files(local, checks)
    run(setup, 5)
    if inspect_files(local, checks) != changed:
        raise ValueError("Installer changed an edited file")
    rewrite(original)
    replacement = root/"LA02-test-only.tmp"
    with replacement.open("xb") as dest:
        dest.write(copy)
    os.utime(replacement, ns=(swapped_stat.st_atime_ns,swapped_stat.st_mtime_ns))
    replacement.replace(swapped)
    if swapped.stat().st_ino == swapped_stat.st_ino:
        raise ValueError("Expected a distinct file with identical contents")
    same_bytes = {**checks, edited:original}
    changed = inspect_files(local, same_bytes)
    run(setup, 5)
    if inspect_files(local, same_bytes) != changed:
        raise ValueError("Installer overwrote the replacement")
    rewrite(modified)
    changed = inspect_files(local, checks)
    run(root/"Uninstall.exe", 0)
    wait_removed(root, PRODUCTS[product][1] - set(names))
    if inspect_files(local, checks) != changed:
        raise ValueError("Uninstaller removed or modified the replacements")
    remaining = {p for p in root.rglob("*") if p.is_file() or p.is_symlink()}
    if remaining != {p for p in checks if root in p.parents}:
        raise ValueError("Uninstaller left unexpected files")


def silent(tool, expected):
    if (sys.platform != "win32" or os.environ.get("GITHUB_ACTIONS") != "true" or
            os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted" or tool.is_symlink()):
        raise ValueError("Only disposable, hosted Windows machines can run installers")
    result = subprocess.run([str(tool),"/S"],timeout=60,check=False)
    if result.returncode != expected:
        raise ValueError(f"{tool.name} returned {result.returncode}, expected {expected}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("product", choices=tuple(PRODUCTS))
    parser.add_argument("stage", choices=("seed", "installed", "removed", "replacements"))
    parser.add_argument("--setup",type=Path)
    args = parser.parse_args()
    if (sys.platform != "win32" or os.environ.get("GITHUB_ACTIONS") != "true"
            or os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted"):
        parser.error("Use only in a GitHub-hosted Windows job")
    local = Path(os.environ["LOCALAPPDATA"])
    if args.stage == "replacements":
        if not args.setup or args.product == "arm64":
            parser.error("Supply only a fresh editor or native NSIS setup")
        setup = args.setup.resolve(strict=True)
        dist = (Path(os.environ["GITHUB_WORKSPACE"])/"dist").resolve(strict=True)
        if dist not in setup.parents or not setup.name.startswith("LetterAssistant-") or not setup.name.endswith("-Setup.exe"):
            parser.error("Only the candidate from the current workflow is allowed")
        replacements(local, Path(os.environ["RUNNER_TEMP"]), args.product, setup, silent, locked_removal)
        print(args.product, "preserved in-place edit and same-content replacement during reinstall and removal")
        return
    if args.setup:
        parser.error("--setup is valid only for the replacement probe")
    if args.stage == "removed" and args.product != "arm64":
        wait_removed(samples(local,args.product)[0], PRODUCTS[args.product][1])
    check(local, Path(os.environ["RUNNER_TEMP"]), args.product, args.stage)
    print(args.product, args.stage, "4 synthetic files verified")


if __name__ == "__main__":
    main()
