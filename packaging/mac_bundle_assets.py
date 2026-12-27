"""Stage generated Apple Silicon resources in the build's private bundle."""
from pathlib import Path
import os
import shutil
import stat
import sys


def directory(path):
    if not stat.S_ISDIR(path.lstat().st_mode):
        raise ValueError(f"Expected an unlinked directory: {path}")


def regular(path):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise ValueError(f"Expected a single regular file: {path}")


def stage_model(source, destination):
    """Copy only compiler outputs, never xattrs, links or sidecars."""
    directory(source)
    destination.mkdir()
    destination.chmod(0o755)
    for item in source.iterdir():
        if item.name.startswith("."):
            raise ValueError(f"Unexpected hidden Core ML entry: {item.name}")
        target = destination / item.name
        if stat.S_ISDIR(item.lstat().st_mode):
            stage_model(item, target)
        else:
            regular(item)
            with item.open("rb") as incoming, target.open("xb") as output:
                shutil.copyfileobj(incoming, output)
                os.fchmod(output.fileno(), 0o644)


def finish_signature(app):
    # codesign writes these AFTER all other bundle permissions have been set.
    # Leave the seal's bytes and every executable untouched.
    contents = app / "Contents"
    signature = contents / "_CodeSignature"
    for path in (app, contents, signature):
        directory(path)
    seal = signature / "CodeResources"
    regular(seal)
    signature.chmod(0o755)
    seal.chmod(0o644)


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "stage-model":
        stage_model(Path(sys.argv[2]), Path(sys.argv[3]))
    elif len(sys.argv) == 3 and sys.argv[1] == "finish-signature":
        finish_signature(Path(sys.argv[2]))
    else:
        raise SystemExit("Expected stage-model SOURCE DESTINATION or finish-signature APP")
