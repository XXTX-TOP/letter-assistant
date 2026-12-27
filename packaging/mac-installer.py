"""Build a Finder installer around the exact component expected by the 1.6.9 updater."""
import argparse
import filecmp
from pathlib import Path
import platform
import plistlib
import re
import shutil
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


def check_new_component(component, work):
    # Do not trust an arm64 suffix on a renamed Intel or universal package.
    require(component.name.endswith("-macOS-arm64.pkg"), "新安装包仅支持 Apple Silicon (arm64)")
    require(platform.system() == "Darwin" and platform.machine() == "arm64",
            "请使用原生 Apple Silicon 环境制作安装包，不支持 Rosetta")
    expanded = work/"expanded"
    run("/usr/sbin/pkgutil", "--expand-full", component, expanded)
    binaries = expanded/"Payload"/(TITLE+".app")/"Contents"/"MacOS"
    for name in ("LetterAssistant", "LetterPeer"):
        require(run("/usr/bin/lipo", "-archs", binaries/name).strip() == b"arm64",
                f"{name} 必须是单一 arm64 架构")


def verify(component, setup, work, *, arm_only=False):
    # Expand only the package envelopes. The original compressed application, BOM and
    # installation metadata must be identical, without scripts or duplicate payloads.
    core, outer = work/"core", work/"outer"
    run("/usr/sbin/pkgutil", "--expand", component, core)
    run("/usr/sbin/pkgutil", "--expand", setup, outer)
    expected = {"PackageInfo", "Bom", "Payload"}
    require({p.name for p in core.iterdir()} == expected, "旧版更新包须为无脚本的单层组件包")
    require({p.name for p in outer.iterdir()} == {"Distribution", "Resources", component.name}, "安装包目录异常")
    embedded = outer/component.name
    require({p.name for p in embedded.iterdir()} == expected, "安装包内的组件不完整")
    for name in expected:
        require(filecmp.cmp(core/name, embedded/name, shallow=False), f"组件内容不一致 {name}")
    info = ET.parse(core/"PackageInfo").getroot()
    require(info.get("identifier") == IDENTIFIER and info.get("install-location") == "/Applications", "安装位置或标识不符")
    dist = ET.parse(outer/"Distribution").getroot()
    if arm_only:
        options = dist.find("options")
        require(options is not None and options.get("hostArchitectures") == "arm64", "安装包架构限制不符")
    refs = [ref for ref in dist.findall("pkg-ref") if (ref.text or "").strip()]
    require(len(refs) == 1 and refs[0].get("id") == IDENTIFIER and refs[0].text == "#"+component.name, "组件引用异常")
    require(dist.findtext("title") == TITLE and dist.find("welcome").get("file") == WELCOME.name, "未设置欢迎页")
    require((outer/"Resources"/WELCOME.name).read_bytes() == WELCOME.read_bytes(), "字体提示内容不符")
    meta = plistlib.loads(run("/usr/sbin/installer", "-pkg", setup, "-pkginfo", "-plist"))
    require(meta and meta[0]["Package"] == TITLE, "系统安装器未识别此安装包")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("component", type=Path)
    parser.add_argument("--verify", action="store_true", help="只检查已有的组件包和交互安装包")
    args = parser.parse_args()
    component = args.component.absolute()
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
            options = tree.getroot().find("options")
            if options is None:
                options = ET.SubElement(tree.getroot(), "options")
            options.set("hostArchitectures", "arm64")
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
    print(setup)


if __name__ == "__main__":
    main()
