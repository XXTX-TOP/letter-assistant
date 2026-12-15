"""Build and verify the Finder installer and flat signed-update component."""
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


FONT_EXTENSIONS = {".ttf", ".ttc", ".otf", ".otc", ".woff", ".woff2", ".dfont", ".odttf", ".eot", ".pfa", ".pfb", ".fon", ".fnt", ".suit"}
FONT_DATA = re.compile(rb"data:(?:font/|application/(?:x-)?(?:font|vnd\.ms-fontobject))|letterfont://local/(?:LetterFang|Song)\b", re.I)


def check_resources(root):
    for item in root.rglob("*"):
        require(not item.is_symlink(), f"安装资源含符号链接 {item.name}")
        require(item.suffix.lower() not in FONT_EXTENSIONS, f"安装包夹带字体 {item.name}")
        if not item.is_file():
            continue
        with item.open("rb") as source:
            head = source.read(12)
        sfnt = head.startswith(b"\x00\x01\x00\x00") and 0 < int.from_bytes(head[4:6], "big") <= 4096
        require(not sfnt and head[:4] not in {b"OTTO", b"ttcf", b"wOFF", b"wOF2", b"FDF1"},
                f"安装资源含字体数据 {item.name}")
        if item.suffix.lower() in {".html", ".htm", ".css", ".js"}:
            require(not FONT_DATA.search(item.read_bytes()), f"安装页面仍依赖内置字体 {item.name}")


def check_app(app):
    page = app/"Contents/Resources/LetterAssistant.html"
    require(app.is_dir() and not app.is_symlink() and page.is_file() and page.stat().st_size, "缺少应用或编辑页面")
    check_resources(app)


def verify(component, setup, work):
    # Compare the compressed payload, BOM and metadata before auditing the app itself.
    core, outer = work/"core", work/"outer"
    run("/usr/sbin/pkgutil", "--expand", component, core)
    run("/usr/sbin/pkgutil", "--expand", setup, outer)
    expected = {"PackageInfo", "Bom", "Payload"}
    require({p.name for p in core.iterdir()} == expected, "更新包须为无脚本的单层组件包")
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
    check_resources(outer/"Resources")
    expanded = work/"expanded"
    run("/usr/sbin/pkgutil", "--expand-full", component, expanded)
    payload = expanded/"Payload"
    require([p.name for p in payload.iterdir()] == [TITLE+".app"], "组件包含额外安装项")
    check_app(payload/(TITLE+".app"))
    meta = plistlib.loads(run("/usr/sbin/installer", "-pkg", setup, "-pkginfo", "-plist"))
    require(meta and meta[0]["Package"] == TITLE, "系统安装器未识别此安装包")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("component", type=Path)
    parser.add_argument("--verify", action="store_true", help="只检查已有的组件包和交互安装包")
    parser.add_argument("--check-app", action="store_true", help="检查应用中是否夹带字体")
    args = parser.parse_args()
    if args.check_app:
        require(not args.verify, "请选择检查应用或校验安装包")
        check_app(args.component.absolute())
        return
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
