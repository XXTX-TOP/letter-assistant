"""Build a Finder installer around the exact component expected by the 1.6.9 updater."""
import argparse
import filecmp
from pathlib import Path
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


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def run(*command):
    return subprocess.run(command, stdout=subprocess.PIPE, check=True, timeout=120).stdout


def verify(component, setup, work):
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
    require(component.is_file() and not component.is_symlink()
            and re.fullmatch(r"LetterAssistant-\d+\.\d+\.\d+-macOS-(arm64|x86_64)\.pkg", component.name),
            "请指定原始自动更新组件包")
    setup = component.with_name(component.stem+"-Setup.pkg")
    with tempfile.TemporaryDirectory(prefix="letter-installer-", dir=None if args.verify else component.parent) as temp:
        work = Path(temp).resolve()
        if not args.verify:
            resources = work/"resources"
            resources.mkdir()
            shutil.copyfile(WELCOME, resources/WELCOME.name)
            spec = work/"distribution.xml"
            run("/usr/bin/productbuild", "--synthesize", "--package", component, spec)
            tree = ET.parse(spec)
            title = ET.Element("title")
            title.text = TITLE
            tree.getroot().insert(0, title)
            tree.getroot().insert(1, ET.Element("welcome", {"file": WELCOME.name, "mime-type": "text/html"}))
            tree.write(spec, encoding="utf-8", xml_declaration=True)
            built = work/setup.name
            run("/usr/bin/productbuild", "--distribution", spec, "--resources", resources,
                "--package-path", component.parent, built)
            verify(component, built, work)
            built.replace(setup)
        else:
            verify(component, setup, work)
    print(setup)


if __name__ == "__main__":
    main()
