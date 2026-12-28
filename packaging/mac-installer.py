"""Build one volume-checked Setup package for Finder and the macOS 26 updater."""
import argparse
import filecmp
from pathlib import Path
import platform
import plistlib
import re
import shutil
import struct
import subprocess
import tempfile
from xml.etree import ElementTree as ET


HERE = Path(__file__).resolve().parent
WELCOME = HERE/"installer-welcome.html"
TITLE = "工作联系函助手"
IDENTIFIER = "com.xxtx.letter-assistant"
LAST_INTEL_VERSION = (1, 6, 18)


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def run(*command):
    return subprocess.run(command, stdout=subprocess.PIPE, check=True, timeout=120).stdout


def restrict_platform(root):
    options = root.find("options")
    if options is None:
        options = ET.SubElement(root, "options")
    options.set("hostArchitectures", "arm64")
    check = root.find("volume-check")
    if check is None:
        check = ET.SubElement(root, "volume-check")
    versions = check.find("allowed-os-versions")
    if versions is None:
        versions = ET.SubElement(check, "allowed-os-versions")
    if not len(versions):
        ET.SubElement(versions, "os-version", min="26.0")
    verify_platform(root)


def verify_platform(root):
    options = root.findall("options")
    checks = root.findall("volume-check")
    versions = root.findall("volume-check/allowed-os-versions/os-version")
    require(len(options) == 1 and options[0].get("hostArchitectures") == "arm64"
            and len(checks) == 1 and not checks[0].attrib and len(checks[0]) == 1
            and len(checks[0].findall("allowed-os-versions")) == 1
            and not checks[0][0].attrib and len(checks[0][0]) == 1
            and len(versions) == 1 and versions[0].attrib == {"min": "26.0"} and not len(versions[0]),
            "安装包必须仅支持 Apple 芯片及 macOS 26 或更高版本")


def verify_app(payload, version):
    app = payload / (TITLE + ".app")
    contents = app / "Contents"
    binaries = contents / "MacOS"
    for directory in (payload, app, contents, binaries):
        require(not directory.is_symlink() and directory.is_dir(), f"应用目录异常 {directory.name}")
    require(list(payload.iterdir()) == [app], "Payload 只允许包含目标应用")
    # Mirror MacRelease.checkExecutables before installation. lipo alone also
    # reports arm64 for object files and follows symbolic links.
    for name in ("LetterAssistant", "LetterPeer"):
        path = binaries / name
        require(not path.is_symlink() and path.is_file() and (path.stat().st_mode & 0o7777) == 0o755,
                f"{name} 必须是权限为 0755 的普通可执行文件")
        with path.open("rb") as stream:
            header = stream.read(32)
        require(len(header) == 32, f"{name} 文件头不完整")
        magic, cpu, subtype, kind, count, size, _, _ = struct.unpack("<8I", header)
        require((magic, cpu, subtype, kind) == (0xfeedfacf, 0x0100000c, 0, 2)
                and count > 0 and size >= 8 and path.stat().st_size >= 32 + size,
                f"{name} 必须是完整的单一 arm64 Mach-O 可执行文件")
        require(run("/usr/bin/lipo", "-archs", path).strip() == b"arm64",
                f"{name} 必须是单一 arm64 架构")
    plist = contents / "Info.plist"
    require(not plist.is_symlink() and plist.is_file(), "应用信息文件异常")
    info = plistlib.loads(plist.read_bytes())
    require(info.get("LSMinimumSystemVersion") == "26.0" and info.get("CFBundleIdentifier") == IDENTIFIER
            and info.get("CFBundleShortVersionString") == version
            and info.get("CFBundleSupportedPlatforms") == ["MacOSX"]
            and info.get("CFBundleExecutable") == "LetterAssistant"
            and "LSMinimumSystemVersionByArchitecture" not in info,
            "应用最低系统或标识不符")
    for name in ("LetterAssistant", "LetterPeer"):
        metadata = run("/usr/bin/xcrun", "vtool", "-show-build", binaries / name)
        minima = re.findall(rb"(?m)^\s*minos\s+(\S+)", metadata)
        require(re.findall(rb"(?m)^\s*platform\s+(\S+)", metadata) == [b"MACOS"]
                and len(minima) == 1 and re.fullmatch(rb"[1-9]\d?\.\d{1,2}(?:\.\d{1,2})?", minima[0]),
                f"{name} 缺少唯一的 macOS 编译平台和最低系统版本")
        parts = tuple(map(int, minima[0].split(b".")))
        minimum = parts + (0,) * (3 - len(parts))
        # The Go helper may support older systems. It must still run on
        # the main app's advertised minimum, including its first release.
        require(minimum == (26, 0, 0) if name == "LetterAssistant" else minimum <= (26, 0, 0),
                f"{name} 与 macOS 26.0 最低系统要求不符")


def check_new_component(component, work):
    # Do not trust an arm64 suffix on a renamed Intel or universal package.
    require(component.name.endswith("-macOS-arm64.pkg"), "新安装包仅支持 Apple Silicon (arm64)")
    require(platform.system() == "Darwin" and platform.machine() == "arm64",
            "请使用原生 Apple Silicon 环境制作安装包，不支持 Rosetta")
    verify_component_payload(component, work)


def verify_component_payload(component, work):
    expanded = work/"expanded"
    run("/usr/sbin/pkgutil", "--expand-full", component, expanded)
    verify_app(expanded/"Payload", component.name.split("-")[1])


def verify(component, setup, work, *, arm_only=False, embedded_only=False):
    # An unpublished component must match its embedded counterpart byte for byte.
    core, outer = work/"core", work/"outer"
    if not embedded_only:
        run("/usr/sbin/pkgutil", "--expand", component, core)
    run("/usr/sbin/pkgutil", "--expand", setup, outer)
    expected = {"PackageInfo", "Bom", "Payload"}
    if not embedded_only:
        require({p.name for p in core.iterdir()} == expected, "更新组件须为无脚本的单层组件包")
    require({p.name for p in outer.iterdir()} == {"Distribution", "Resources", component.name}, "安装包目录异常")
    embedded = outer/component.name
    require({p.name for p in embedded.iterdir()} == expected, "安装包内的组件不完整")
    if embedded_only:
        expanded = work/"full"
        run("/usr/sbin/pkgutil", "--expand-full", setup, expanded)
        verify_app(expanded/component.name/"Payload", component.name.split("-")[1])
    else:
        for name in expected:
            require(filecmp.cmp(core/name, embedded/name, shallow=False), f"组件内容不一致 {name}")
    info = ET.parse(embedded/"PackageInfo").getroot()
    require(info.get("identifier") == IDENTIFIER and info.get("install-location") == "/Applications", "安装位置或标识不符")
    dist = ET.parse(outer/"Distribution").getroot()
    binding = re.fullmatch(r"LetterAssistant-(\d+\.\d+\.\d+)-macOS-(arm64|x86_64)\.pkg", component.name)
    require(binding and setup.name == component.stem + "-Setup.pkg", "组件文件名或外层安装包不符")
    version, cpu = binding.groups()
    require(info.tag == "pkg-info" and info.get("version") == version, "组件版本不符")
    require(dist.tag == "installer-gui-script", "安装包结构不符")
    if arm_only:
        require(cpu == "arm64", "新版包架构不符")
        verify_platform(dist)
    else:
        # Older productbuild distributions may omit this optional restriction.
        # If present it must not exclude the advertised CPU.
        options = dist.findall("options")
        require(len(options) <= 1, "安装选项重复")
        if options and "hostArchitectures" in options[0].attrib:
            require(cpu in {v.strip() for v in options[0].get("hostArchitectures").split(",")},
                    "旧版安装包未包含声明的架构")
    refs = [ref for ref in dist.findall("pkg-ref") if (ref.text or "").strip()]
    require(len(refs) == 1 and refs[0].get("id") == IDENTIFIER and refs[0].text == "#"+component.name
            and refs[0].get("version") == version, "组件引用或版本异常")
    require(dist.findtext("title") == TITLE and dist.find("welcome").get("file") == WELCOME.name, "未设置欢迎页")
    require((outer/"Resources"/WELCOME.name).read_bytes() == WELCOME.read_bytes(), "字体提示内容不符")
    meta = plistlib.loads(run("/usr/sbin/installer", "-pkg", setup, "-pkginfo", "-plist"))
    require(meta and meta[0]["Package"] == TITLE, "系统安装器未识别此安装包")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("component", type=Path)
    parser.add_argument("--verify", action="store_true", help="只检查已有的组件包和交互安装包")
    parser.add_argument("--verify-setup", action="store_true", help="直接核验发布的完整安装包")
    args = parser.parse_args()
    component = args.component.absolute()
    if args.verify_setup:
        bound = re.fullmatch(r"LetterAssistant-(\d+\.\d+\.\d+)-macOS-arm64-Setup\.pkg", component.name)
        require(not args.verify and bound and component.is_file() and not component.is_symlink()
                and tuple(map(int, bound[1].split("."))) > LAST_INTEL_VERSION, "仅核验新版完整安装包")
        inner = component.with_name(component.name.replace("-Setup.pkg", ".pkg"))
        with tempfile.TemporaryDirectory(prefix="letter-verify-") as temp:
            verify(inner, component, Path(temp), arm_only=True, embedded_only=True)
        print(component)
        return
    # Historical components (including Intel) remain readable with --verify.
    match = re.fullmatch(r"LetterAssistant-(\d+\.\d+\.\d+)-macOS-(arm64|x86_64)\.pkg", component.name)
    require(component.is_file() and not component.is_symlink() and match, "请指定原始自动更新组件包")
    historical = tuple(map(int, match[1].split("."))) <= LAST_INTEL_VERSION
    require(match[2] == "arm64" or (args.verify and historical), "Intel 组件仅可核验 1.6.18 及以前的版本")
    setup = component.with_name(component.stem+"-Setup.pkg")
    with tempfile.TemporaryDirectory(prefix="letter-installer-", dir=None if args.verify else component.parent) as temp:
        work = Path(temp).resolve()
        if not args.verify:
            check_new_component(component, work)
            resources = work/"resources"
            resources.mkdir()
            shutil.copyfile(WELCOME, resources/WELCOME.name)
            spec = work/"distribution.xml"
            run("/usr/bin/productbuild", "--synthesize", "--package", component, spec)
            tree = ET.parse(spec)
            restrict_platform(tree.getroot())
            title = ET.Element("title")
            title.text = TITLE
            tree.getroot().insert(0, title)
            tree.getroot().insert(1, ET.Element("welcome", {"file": WELCOME.name, "mime-type": "text/html"}))
            tree.write(spec, encoding="utf-8", xml_declaration=True)
            built = work/setup.name
            run("/usr/bin/productbuild", "--distribution", spec, "--resources", resources,
                "--package-path", component.parent, built)
            verify(component, built, work, arm_only=True)
            built.replace(setup)
        else:
            verify(component, setup, work, arm_only=not historical)
            if not historical:
                # Matching component bytes alone do not establish a usable payload.
                verify_component_payload(component, work)
    print(setup)


if __name__ == "__main__":
    main()
