"""Make a local test copy. No Office installation, certificate, or deployment."""
import argparse
import hashlib
import json
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

HERE = Path(__file__).resolve().parent
ORIGIN = "https://localhost:43161/word"
ID = "1dfb8626-4f35-5e05-aa92-c4beed8629b6"
REVIEW = """<section aria-label="合成样函验收">
   <p id="reviewStatus" role="status"></p>
   <button id="reviewDate">预览日期修改</button>
   <button id="confirmDate" class="primary" hidden>确认只改落款日期</button>
   <button id="cancelDate" hidden>取消修改</button>
  </section>
  """


def sha(data):
    return hashlib.sha256(data).hexdigest()


def once(data, old, new):
    if data.count(old) != 1:
        raise ValueError("Check the new packaged pane before rebuilding: " + old)
    return data.replace(old, new)


def build(target):
    # Use the normal build functions without modifying the shared dist directory.
    sys.path.insert(0, str(HERE.parents[1]))
    from office import package

    data = package.contents(ORIGIN)
    original = data["word/manifest.xml"]
    src = original.decode()
    src = once(src, ET.fromstring(original).findtext("{*}Id"), ID)
    src = once(src, 'id="LetterAssistant.Tab"', 'id="LA01.Review.Tab"')
    for attr in ('DisplayName', 'bt:String id="Tab.Label"'):
        before = attr + ' DefaultValue="文书助手"'
        src = once(src, before, attr + ' DefaultValue="文书助手验收"')
    data["word/manifest.xml"] = src.encode()
    script = (HERE / "confirm.js").read_bytes()
    pane = data["word/taskpane.html"].decode()
    pane = once(pane, "</head>", '<script defer src="confirm.js?v=' + sha(script)[:12] + '"></script>\n</head>')
    pane = once(pane, "<main>", "<main>\n<p>LA-01 验收专用 · 请仅打开合成样函副本</p>")
    pane = once(pane, '<button id="disconnect"', REVIEW + '<button id="disconnect"')
    pane = once(pane, "移动光标后仍编辑原位置。", "只选择完整的落款日期，预览后确认。")
    data["word/taskpane.html"] = pane.encode()
    data["word/confirm.js"] = script
    package.site(target / "site", data)
    files = {name: sha(payload) for name, payload in sorted(data.items())
             if name.startswith("word/") and not name.endswith(".md")}
    record = {"origin": ORIGIN, "id": ID, "version": ET.fromstring(src).findtext("{*}Version"),
              "productionManifestAtLocalOriginSHA256": sha(original), "files": files}
    with (target / "candidate.json").open("x", encoding="utf-8") as out:
        json.dump(record, out, indent=2)
    print("Local only.", len(check(target)), "files. Manifest", files["word/manifest.xml"])


def check(root):
    record = json.loads((root / "candidate.json").read_bytes())
    if record["origin"] != ORIGIN or record["id"] != ID:
        raise ValueError("Unexpected private address or identity")
    site = root / "site"
    files = {}
    for name, expected in record["files"].items():
        item = site / name
        if (item.resolve() != item.absolute() or not name.startswith("word/")
                or any(part in ("", ".", "..") for part in name.split("/"))
                or item.suffix not in {".xml", ".html", ".js", ".css", ".json", ".png", ".txt"}):
            raise ValueError("Unexpected local resource")
        data = item.read_bytes()
        if sha(data) != expected:
            raise ValueError("Resource changed: " + name)
        files[name] = data
    doc = ET.fromstring(files["word/manifest.xml"])
    if (doc.findtext("{*}Id") != ID or doc.findtext("{*}Permissions") != "ReadWriteDocument"
            or doc.find("{*}Hosts/{*}Host").get("Name") != "Document"
            or doc.findtext("{*}Version") != record["version"]):
        raise ValueError("Manifest mismatch")
    runtime = doc.find(".//{*}Runtime").get("resid")
    urls = {e.get("id"): e.get("DefaultValue") for e in doc.findall(".//{*}Url")}
    direct = ORIGIN + "/taskpane.html"
    if (doc.find(".//{*}SourceLocation").get("DefaultValue") != direct
            or doc.find(".//{*}FunctionFile").get("resid") != runtime
            or urls[runtime] != direct + "?host=ribbon&rev=" + record["version"]):
        raise ValueError("Pane entry mismatch")
    for el in doc.iter():
        attr = el.get("DefaultValue", "")
        if "://" in attr and not el.tag.endswith("}SupportUrl"):
            asset, _, _ = attr.partition("?")
            if not asset.startswith(ORIGIN + "/") or "word" + asset[len(ORIGIN):] not in files:
                raise ValueError("Manifest resource outside candidate")
    return files


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["build", "check"])
    parser.add_argument("root", type=Path)
    args = parser.parse_args()
    if args.action == "build":
        build(args.root)
    else:
        print("Verified", len(check(args.root)), "local candidate resources")
