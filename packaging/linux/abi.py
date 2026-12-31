"""Read-only ELF checks for the Linux preview. Does not execute the inspected binaries."""
from pathlib import Path
import json
import os
import re
import subprocess
import sys

from runtime import LOONG, PLATFORMS, digest, require

# Both v1.6.12-linux.2 artifacts needed GLIBC_2.25 and no libstdc++ symbol
# versions. Keep that stricter floor even when building on newer runners.
# The C++ values are diagnostic ceilings, never permission to add a dependency.
LIMITS = {"GLIBC": (2, 25), "GLIBCXX": (3, 4, 25), "CXXABI": (1, 3, 11)}
INTERPRETERS = {"amd64": "/lib64/ld-linux-x86-64.so.2", "arm64": "/lib/ld-linux-aarch64.so.1"}
INTERPRETERS.update({k: v["loader"] for k, v in LOONG.items()})
# Direct system providers only. A new SONAME requires a matching Debian provider
# and testing on both old rootfs targets, even for an optional helper.
PROVIDERS = {
    "libgdk-pixbuf2.0-0": "libgdk_pixbuf-2.0.so.0",
    "libpulse0": "libpulse.so.0", "libffi8": "libffi.so.8",
    "libc6": "libc.so.6 libdl.so.2 libpthread.so.0 librt.so.1 libm.so.6 libresolv.so.2",
    "libgcc-s1 | libgcc1": "libgcc_s.so.1",
    "libudev1": "libudev.so.1",
    "libglib2.0-0": "libglib-2.0.so.0 libgobject-2.0.so.0 libgio-2.0.so.0",
    "libnss3": "libnss3.so libnssutil3.so libsmime3.so",
    "libnspr4": "libnspr4.so",
    "libexpat1": "libexpat.so.1", "zlib1g": "libz.so.1",
    "libatk1.0-0": "libatk-1.0.so.0", "libatk-bridge2.0-0": "libatk-bridge-2.0.so.0",
    "libcups2": "libcups.so.2", "libdbus-1-3": "libdbus-1.so.3", "libdrm2": "libdrm.so.2",
    "libgtk-3-0": "libgtk-3.so.0 libgdk-3.so.0", "libgbm1": "libgbm.so.1",
    "libasound2": "libasound.so.2", "libpango-1.0-0": "libpango-1.0.so.0",
    "libcairo2": "libcairo.so.2", "libx11-6": "libX11.so.6", "libx11-xcb1": "libX11-xcb.so.1",
    "libxcb1": "libxcb.so.1", "libxcomposite1": "libXcomposite.so.1",
    "libxdamage1": "libXdamage.so.1", "libxext6": "libXext.so.6", "libxfixes3": "libXfixes.so.3",
    "libxkbcommon0": "libxkbcommon.so.0", "libxrandr2": "libXrandr.so.2",
    "libxss1": "libXss.so.1", "libxtst6": "libXtst.so.6", "libatspi2.0-0": "libatspi.so.0",
}
SYSTEM = {soname: package for package, names in PROVIDERS.items() for soname in names.split()}


def check_providers(records, depends):
    # Explicit dependency on a real provider, not just an indirect effect of GTK.
    declared = {entry.strip().split()[0] for entry in depends.split(",") if entry.strip() and "|" not in entry}
    if "libgcc-s1 | libgcc1" in {entry.strip() for entry in depends.split(",")}:
        declared.add("libgcc-s1 | libgcc1")
    actual = {SYSTEM[n] for r in records.values() for n in r["needed"] if n in SYSTEM}
    require(actual <= declared, "undeclared providers " + ", ".join(sorted(actual - declared)))
    return sorted(actual)


def inspect(text, arch, siblings):
    needed = sorted(set(re.findall(r"\(NEEDED\)[^\n]*\[([^\]]+)\]", text)))
    interp = re.findall(r"Requesting program interpreter: ([^\]]+)\]", text)
    require(not interp or interp == [INTERPRETERS[arch]], f"wrong ELF interpreter {interp}")
    paths = re.findall(r"\((?:RUNPATH|RPATH)\)[^\n]*\[([^\]]*)\]", text)
    for path in paths:
        for d in path.split(":"):
            require(re.fullmatch(r"(?:\$ORIGIN|\$\{ORIGIN\})(?:/[A-Za-z0-9_+-]+)*", d),
                    f"unsafe loader search path {path!r}")
    loader = Path(INTERPRETERS[arch]).name
    require("libstdc++.so.6" not in needed, "new direct libstdc++ dependency")
    for soname in needed:
        require(soname in SYSTEM or soname == loader or
                (soname in siblings and any(d in ("$ORIGIN", "${ORIGIN}") for p in paths for d in p.split(":"))),
                f"unreviewed dependency {soname}")
    # Only VERNEED represents requirements. A library's VERDEF lists exports.
    names = []
    active = False
    for line in text.splitlines():
        if line.startswith("Version "):
            active = line.startswith("Version needs section ")
        if active:
            names.extend(re.findall(r"\bName:\s+(\S+)", line))
    req = {}
    for name in sorted(set(names)):
        family = name.split("_", 1)[0]
        if family not in LIMITS:
            continue
        m = re.fullmatch(r"([A-Z]+)_([0-9]+(?:\.[0-9]+)+)", name)
        require(m, "unknown or nonpublic ABI " + name)
        version = tuple(map(int, m.group(2).split(".")))
        ceiling = LOONG[arch]["glibc"] if arch in LOONG and family == "GLIBC" else LIMITS[family]
        require(version <= ceiling, f"newer symbol {name}")
        require(family == "GLIBC", "new C++ runtime requirement " + name)
        req.setdefault(family, []).append(m.group(2))
    for versions in req.values():
        versions.sort(key=lambda v: tuple(map(int, v.split("."))))
    return {"needed": needed, "search": paths, "versions": req, "interpreter": interp}


def report(root, arch):
    records = {}
    candidates = []
    for f in sorted(root.rglob("*")):
        require(not f.is_symlink(), "unexpected symlink " + f.name)
        if not f.is_file():
            continue
        with f.open("rb") as stream:
            header = stream.read(64)
        if header[:4] != b"\x7fELF":
            continue
        require(header[4:7] == b"\x02\x01\x01" and int.from_bytes(header[18:20], "little")
                == PLATFORMS[arch][2], "ELF platform mismatch " + f.name)
        require(not re.match(r"(ld-linux|libc\.so|libstdc\+\+|libpthread\.so|libgcc_s)", f.name),
                "unexpected runtime override " + f.name)
        if arch in LOONG:
            require(int.from_bytes(header[48:52], "little") == LOONG[arch]["flags"],
                    "wrong LoongArch object ABI at " + f.name)
        candidates.append(f)
    errors = []
    for f in candidates:
        key = f.relative_to(root).as_posix()
        info = subprocess.check_output(["readelf", "-W", "-l", "-d", "-V", str(f)], text=True,
                                       env={**os.environ, "LC_ALL": "C"})
        print("ELF imports", key, re.findall(r"\(NEEDED\)[^\n]*\[([^\]]+)\]", info), flush=True)
        try:
            records[key] = inspect(info, arch, {p.name for p in candidates if p.parent == f.parent})
        except ValueError as err:
            # Diagnostic only. Do not substitute an exported symbol for a requirement.
            syms = subprocess.check_output(["readelf", "-Ws", str(f)], text=True, env={**os.environ, "LC_ALL":"C"})
            imports = [line.split(" UND ", 1)[1].strip() for line in syms.splitlines()
                       if " UND " in line and re.search(r"@(GLIBC_|GLIBCXX_|CXXABI_)", line)]
            matches = [name for name in imports if name.split("@")[-1].split()[0] in str(err)]
            print(key, "imports", sorted(set(matches or imports))[:20])
            errors.append(f"{key}: {err}")
    require(not errors, " | ".join(errors))
    main = records.get("opt/letter-assistant-preview/electron", {})
    require(main.get("versions", {}).get("GLIBC") and main["interpreter"], "missing main executable ABI")
    versions = {k: sorted({v for item in records.values() for v in item["versions"].get(k, [])},
                          key=lambda v: tuple(map(int, v.split(".")))) for k in LIMITS}
    print("ELF files", arch, len(records), "requirements", versions, flush=True)
    return {"arch": arch, "versions": versions, "files": records}


def verify(deb, dest):
    import tempfile
    arch = subprocess.check_output(["dpkg-deb", "-f", str(deb), "Architecture"], text=True).strip()
    require(arch in PLATFORMS, "unsupported package architecture")
    with tempfile.TemporaryDirectory() as directory:
        subprocess.run(["dpkg-deb", "-x", str(deb), directory], check=True)
        data = report(Path(directory), arch)
        depends = subprocess.check_output(["dpkg-deb", "-f", str(deb), "Depends"], text=True)
        data["providers"] = check_providers(data["files"], depends)
        info = json.loads((Path(directory)/"usr/share/letter-assistant-preview/build.json").read_text())
        require(info["arch"] == arch and info["commit"] == os.environ["GITHUB_SHA"], "package identity")
        require(info["abi"] == {k: v[-1] for k, v in data["versions"].items() if v}, "build.json ABI mismatch")
        data["commit"] = info["commit"]
        data["sha256"] = digest(deb)
        dest.write_text(json.dumps(data, indent=2, sort_keys=True)+"\n")


if __name__ == "__main__":
    require(os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted", "hosted only")
    verify(Path(sys.argv[1]), Path(sys.argv[2]))
