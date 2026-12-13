"""Pack the same standalone peer for the supported desktop architectures."""
import os
from pathlib import Path
import shutil
import subprocess
import sys

ROOT=Path(__file__).resolve().parent.parent
TARGETS={"arm64":"arm64","amd64":"amd64","x86_64":"amd64","x64":"amd64","x86":"386"}


def build(system,architecture,target,notice):
    if system not in ("darwin","windows") or architecture not in TARGETS:
        raise SystemExit("Unsupported desktop platform")
    go=os.environ.get("LETTER_GO","go")
    env=dict(os.environ, GOOS=system,GOARCH=TARGETS[architecture],CGO_ENABLED="0",
             GOWORK="off",GOTOOLCHAIN="local",GOPROXY="off",GOFLAGS="")
    src=ROOT/"collab"
    target=target.resolve()
    target.parent.mkdir(exist_ok=True,parents=True)
    toolroot=Path(subprocess.check_output([go,"env","GOROOT"],cwd=src,env=env,text=True).strip())
    subprocess.run([go,"build","-trimpath","-buildvcs=false","-ldflags=-s -w -buildid=",
                    "-o",str(target),"."],cwd=src,env=env,check=True)
    shutil.copyfile(toolroot/"LICENSE",notice)
    print(f"Bundled LetterPeer {system} {architecture}, {target.stat().st_size} bytes")


if __name__=="__main__":
    system,arch,name,license_path=sys.argv[1:]
    build(system,arch,Path(name),Path(license_path))
