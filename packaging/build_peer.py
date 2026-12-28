"""Pack the same standalone peer for the supported desktop architectures."""
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys

ROOT=Path(__file__).resolve().parent.parent
TARGETS={"arm64":"arm64","amd64":"amd64","x86_64":"amd64","x64":"amd64","x86":"386"}


def build(system,architecture,target,notice):
    if system not in ("darwin","windows") or architecture not in TARGETS:
        raise SystemExit("Unsupported desktop platform")
    if system == "darwin" and (architecture != "arm64" or platform.system() != "Darwin"
                                or platform.machine() != "arm64"):
        raise SystemExit("Mac peers require native Apple Silicon (arm64), without Rosetta")
    go=os.environ.get("LETTER_GO","go")
    env=dict(os.environ, GOOS=system,GOARCH=TARGETS[architecture],CGO_ENABLED="0",
             GOWORK="off",GOTOOLCHAIN="local",GOPROXY="off",GOFLAGS="")
    src=ROOT/"collab"
    if system == "darwin":
        host = subprocess.check_output([go, "env", "GOHOSTOS", "GOHOSTARCH"], cwd=src, env=env, text=True)
        if host.splitlines() != ["darwin", "arm64"]:
            raise SystemExit("The Mac peer requires a native arm64 Go toolchain")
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
