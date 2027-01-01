"""Build only on a developer / packaging machine. Never invoked by a worker."""
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parent


def build(out):
    out.mkdir(parents=True, exist_ok=True)
    src = str(ROOT / "kernels.cpp")
    if sys.platform == "win32":
        target = out / "LetterKernels.dll"
        args = ["cl", "/nologo", "/LD", "/EHsc", "/O2", "/std:c++20", "/fp:strict",
                "/W4", "/WX", src, "/Fe:"+str(target)]
    else:
        args = ["c++", "-std=c++20", "-O3", "-Wall", "-Wextra", "-Werror",
                "-ffp-contract=off", "-fno-fast-math", "-fvisibility=hidden", "-fPIC"]
        if sys.platform == "darwin":
            target = out / "libLetterKernels.dylib"
            args += ["-dynamiclib", "-arch", "arm64", "-mmacosx-version-min=26.0",
                     "-Wl,-install_name,@rpath/libLetterKernels.dylib"]
        else:
            target = out / "libLetterKernels.so"
            args += ["-shared"]
        args += [src, "-o", str(target)]
    subprocess.run(args, cwd=out, check=True)
    return target


if __name__ == "__main__":
    print(build(Path(sys.argv[1]).resolve() if len(sys.argv)>1 else ROOT / "build"))
