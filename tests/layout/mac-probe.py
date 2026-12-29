"""One synthetic Mac letter export. No loops over builds, drafts or devices."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import plistlib
import re
import shutil
import subprocess
import tempfile
import uuid
from xml.etree import ElementTree as ET
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
STAGES = ("StartupToEditable", "PDFExport", "PDFPrepare", "PDFCapturePage", "PDFMergePage",
          "PDFSerialize", "PDFVerify", "PDFSave", "PDFArchive")


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def production_sources():
    files = ["main", "MacWorkspace", "MacInspector", "Updates", "NativeMedia", "NativeFiles",
             "NativePeer", "VaultStore", "NativeVault", "NativeFilingSQLite"]
    if (ROOT / "packaging/WorkspaceLabels.swift").is_file():
        files.append("WorkspaceLabels")
    # Earlier comparison trees do not contain the center. In newer trees
    # these three application sources must be linked and fingerprinted together.
    center = ("DocumentCenter", "DocumentCenterFiles", "MacCenterHost")
    if any((ROOT / "packaging" / (name + ".swift")).is_file() for name in center):
        files.extend(center)
    if (ROOT / "packaging/LayoutProof.swift").is_file():
        files.append("LayoutProof")
    if (ROOT / "packaging/NativeHelp.swift").is_file():
        files.append("NativeHelp")
    if (ROOT / "packaging/WordAddin.swift").is_file():
        files.append("WordAddin")
    if (ROOT / "packaging/NativeSpotlight.swift").is_file():
        files.append("NativeSpotlight")
    if (ROOT / "packaging/NativeAI.swift").is_file():
        files.append("NativeAI")
    if (ROOT / "packaging/NativeModelManager.swift").is_file():
        files.append("NativeModelManager")
    for name in ("NativeBodyDelta", "NativeBodyInput", "NativeBodyBridge", "NativeFormControl", "NativeFormBridge", "NativeQuickLook", "NativeThumbnails", "NativeFileIntegrity", "NativeLanguage", "NativeSpeech", "NativeDocKind", "NativeSemanticCompletion", "OFDReader", "NativePDFReview", "NativeOfficeLinks"):
        if (ROOT / "packaging" / (name + ".swift")).is_file():
            files.append(name)
    return [ROOT / "packaging" / (name + ".swift") for name in files]


def probe_source():
    """Substitute only in memory. Fail closed if a production hook changes."""
    source = (ROOT / "packaging/main.swift").read_text(encoding="utf-8")

    def replace(old, new):
        nonlocal source
        require(source.count(old) == 1, "测试副本与应用程序的接口不匹配，请核对探测脚本。")
        source = source.replace(old, new)

    def between(first, last, new):
        begin = source.index(first)
        replace(source[begin:source.index(last, begin)], new)

    # StartupToEditable must enter the same editor as pre-center references.
    # Only the disposable probe changes route. Older apps already open there.
    if "startInEditor" in source or (ROOT / "packaging/MacCenterHost.swift").is_file():
        replace("let startInEditor = hostedStartupProbe", "let startInEditor = true")
    replace("private lazy var transfers = NativeFiles(page)", '''private lazy var transfers = NativeFiles(page,choose:{ name,_ in
        name.hasSuffix(".docx") ? Self.probeURL("docx"):nil
    })''')
    replace("let config = WKWebViewConfiguration()", """let config = WKWebViewConfiguration()
        if #available(macOS 14,*) {config.websiteDataStore = WKWebsiteDataStore(forIdentifier:UUID())}
        else {exit(14)}""")
    for call in ('config.userContentController.addScriptMessageHandler(vault,contentWorld:.page,name:"letterVault")',
                 'config.userContentController.addScriptMessageHandler(peers,contentWorld:.page,name:"letterPeer")',
                 "updates.add(to: appMenu)", "updates.activated()", "updates.applyOnExit()",
                 "NSApp.activate(ignoringOtherApps:true)"):
        replace(call, "")
    replace("app.setActivationPolicy(.regular)", "app.setActivationPolicy(.accessory)")
    replace("window.makeKeyAndOrderFront(nil)", """window.ignoresMouseEvents=true
        window.level=NSWindow.Level(rawValue:Int(CGWindowLevelForKey(.desktopIconWindow))-1)
        window.orderBack(nil)""")
    between("        let panel=NSOpenPanel()", "    func webView(_ webView:WKWebView,runJavaScriptConfirmPanelWithMessage",
            "        completionHandler(nil);exit(12)\n    }\n")
    begin = source.index("        let alert=NSAlert()", source.index("runJavaScriptConfirmPanelWithMessage"))
    replace(source[begin:source.index("    // Capture each measured page", begin)], '''        guard message=="未加载可嵌入的 SimSun 宋体。使用内置备用宋体 Letter Song 导出吗？取消后可选择本机宋体。" else {
            completionHandler(false);exit(12)
        }
        probeFontPrompt=true
        completionHandler(true)
    }
''')
    between("        let panel=NSSavePanel()", "    private func finishPDF(_ ok:Bool)",
            '        createPDF(Self.probeURL("pdf"))\n    }\n')
    replace("web.evaluateJavaScript(script,completionHandler:nil)", """web.evaluateJavaScript(script){ [weak self] _,error in
            guard let self else {return}
            self.probePDFResult=(ok && !self.archiveFailed && error==nil,DispatchTime.now().uptimeNanoseconds)
        }""")
    replace('        guard message.name=="saveFile",', '''        if message.name=="saveFile" {exit(13)}
        guard message.name=="saveFile",''')
    replace("\n}\n@main", "\n" + (HERE / "MacProbe.swift.inc").read_text(encoding="utf-8") + "\n}\n@main")
    return "import Darwin\nimport CoreText\n" + source


def fingerprint(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def command(args, env, cwd, timeout=150):
    # Avoid echoing local paths, WebKit diagnostics, account names or arguments.
    try:
        result = subprocess.run(args, cwd=cwd, env=env, capture_output=True, text=True,
                                errors="replace", timeout=timeout)
    except subprocess.TimeoutExpired:
        raise SystemExit(f"{Path(args[0]).name} 超时，已结束本次测量。") from None
    if result.returncode:
        stopped = re.search(r"^LETTER_PROBE_FAILED ([a-z]+)$", result.stdout, re.M)
        why = "，阶段 " + stopped[1] if stopped else ""
        raise SystemExit(f"{Path(args[0]).name} 运行失败，返回码 {result.returncode}{why}。")
    return result.stdout.strip()


def isolated_app(app, temp, arch, env):
    info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    version = json.loads((ROOT / ".codex-plugin/plugin.json").read_text())["version"]
    allowed = {"com.xxtx.letter-assistant": "LetterAssistant", "com.xxtx.letter-assistant.preview": "LetterPreview"}
    ident = info.get("CFBundleIdentifier")
    require(ident in allowed and info.get("CFBundleExecutable") == allowed[ident] and
            info.get("CFBundleShortVersionString") == version and info.get("CFBundleSupportedPlatforms") == ["MacOSX"],
            "请使用当前提交构建的同版本 macOS 应用。")
    original = app / "Contents/MacOS" / allowed[ident]
    require(original.resolve().is_relative_to(app) and original.is_file(), "找不到应用的原生可执行文件。")
    command(["/usr/bin/codesign", "--verify", "--strict", "--deep", app], env, temp)
    require(arch == "arm64" and command(["/usr/bin/lipo", "-archs", original], env, temp) == arch, "应用与当前处理器不匹配。")
    stage = temp / "LetterProbe.app"
    resources = stage / "Contents/Resources"
    binary = stage / "Contents/MacOS/LetterProbe"
    resources.mkdir(parents=True)
    binary.parent.mkdir()
    for relative in ["dist/macos/LetterAssistant.html", "fonts/LetterFang.ttf", "fonts/Song.ttf"]:
        name = Path(relative).name
        item = app / "Contents/Resources" / name
        require(item.resolve().is_relative_to(app) and item.is_file() and (ROOT / relative).is_file() and
                fingerprint(item) == fingerprint(ROOT / relative), "应用的 HTML 或内置字体与当前构建结果不一致。")
        shutil.copyfile(item, resources / name)
    info.update(CFBundleIdentifier="com.xxtx.letter-assistant.probe." + uuid.uuid4().hex,
                CFBundleName="LetterProbe", CFBundleDisplayName="LetterProbe", CFBundleExecutable="LetterProbe",
                LSUIElement=True)
    info.pop("CFBundleIconFile", None)
    (stage / "Contents/Info.plist").write_bytes(plistlib.dumps(info))
    main = temp / "main.swift"
    main.write_text(probe_source(), encoding="utf-8")
    sources = production_sources()
    command(["/usr/bin/xcrun", "swiftc", "-parse-as-library", "-O", "-target", arch + "-apple-macos26.0",
             "-D", "LETTER_TEST_FIXTURES", "-module-cache-path", temp / "swift-cache",
             "-framework", "Cocoa", "-framework", "WebKit", "-framework", "CoreText", "-framework", "PDFKit", "-lsqlite3",
             main, *sources[1:], "-o", binary], env, temp, 240)
    command(["/usr/bin/codesign", "--force", "--sign", "-", "--options", "runtime", "--timestamp=none", stage], env, temp)
    command(["/usr/bin/codesign", "--verify", "--strict", "--deep", stage], env, temp)
    return binary, {
        "version": version, "input_binary_sha256": fingerprint(original),
        "html_sha256": fingerprint(resources / "LetterAssistant.html"),
        "swift_sources_sha256": hashlib.sha256("".join(map(fingerprint, sources)).encode()).hexdigest(),
        "git_revision": command(["/usr/bin/git", "rev-parse", "HEAD"], env, ROOT),
        "working_tree_modified": bool(command(["/usr/bin/git", "status", "--porcelain"], env, ROOT)),
        "measured_binary": "isolated_optimized_fixture_build",
        "input_signature_verified": True, "bundled_resources_match": True,
    }


def verify_word(file):
    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    rel = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
    expected = {"Letter Fang": "LetterFang.ttf", "Letter Song": "Song.ttf"}
    embedded = []
    with ZipFile(file) as doc:
        require(doc.testzip() is None, "Word 压缩包校验失败。")
        xml = ET.fromstring(doc.read("word/document.xml"))
        text = "".join(el.text or "" for el in xml.iter(w+"t"))
        rows = re.findall(r"(\d{4})项请核实现场情况。", text)
        require(rows == [f"{n:04d}" for n in range(1, 251)], "Word 正文内容、数量或顺序不符。")
        if "word/fontTable.xml" in doc.namelist():
            table = ET.fromstring(doc.read("word/fontTable.xml"))
            rel_path = "word/_rels/fontTable.xml.rels"
            links = {r.get("Id"): r.get("Target") for r in ET.fromstring(doc.read(rel_path))} if rel_path in doc.namelist() else {}
            for font in table.findall(w+"font"):
                entry = font.find(w+"embedRegular")
                if entry is None:
                    continue
                name = font.get(w+"name")
                require(name in expected and name not in embedded and entry.get(rel+"id") in links,
                        "合成稿含非内置字体或无法核对的嵌入关系，已停止。")
                key = bytes.fromhex(entry.get(w+"fontKey").strip("{}").replace("-", ""))[::-1]
                data = bytearray(doc.read("word/" + links[entry.get(rel+"id")]))
                for i in range(32):
                    data[i] ^= key[i % 16]
                require(data == (ROOT / "fonts" / expected[name]).read_bytes(), "Word 嵌入字体与开源资源不符。")
                embedded.append(name)
        require(len(embedded) == len([p for p in doc.namelist() if p.endswith(".odttf")]), "存在无法核对的字体资源。")
    return {"bytes": file.stat().st_size, "verified_body_rows": len(rows),
            "font_embedding": "none" if not embedded else "complete" if set(embedded)==set(expected) else "partial",
            "embedded_fonts_verified": sorted(embedded), "missing_requested_fonts": sorted(set(expected)-set(embedded)),
            "office_rendered_pages": None}


def read_report(output):
    stages = {key: [] for key in STAGES}
    records = []
    for line in output.splitlines():
        if line.startswith("LETTER_STAGE "):
            _, key, ns = line.split()
            require(key in stages and int(ns) > 0, "遇到未知或无效的原生阶段数据。")
            stages[key].append(int(ns))
        elif line.startswith("LETTER_PROBE "):
            records.append(json.loads(line.split(" ", 1)[1]))
        elif line.startswith("LETTER_STAGE_ABORT "):
            raise SystemExit("本次原生导出存在中断阶段。")
    require(len(records) == 1, "缺少单次验收结果或应用重复执行。")
    for key, values in stages.items():
        require(len(values) == (10 if key in ("PDFCapturePage", "PDFMergePage") else 1),
                f"阶段 {key} 的样本数量有误。")
    report = records[0]
    require(report["fixture"]["preview_pages"] == report["pdf"]["pages"] == 10 and
            report["archive"]["verified_outputs"] == 2, "十页预览、PDF 或两份归档核对失败。")
    report.update(stages_ns=stages, startup_to_editable_ms=stages["StartupToEditable"][0] / 1e6)
    report["webkit_minus_core_text_pt"] = report["fixture"]["webkit_width_pt"] - report["core_text_width_pt"]
    word, pdf = report["word"], report["pdf"]
    word["save_transfer"] = "text_fallback" if word["text_chunks"] else "binary"
    word["save_transfer_resumed"] = bool(word["resume_count"])
    pdf["archive_transfer"] = "text_fallback" if report["archive"]["pdf_text_chunks"] else "binary"
    pdf["stage_totals_ms"] = {k: sum(v) / 1e6 for k, v in stages.items() if k.startswith("PDF")}
    pdf["font_inspection_scope"] = "page_font_resources_excluding_nested_forms"
    count, embedded = pdf["page_font_references"], pdf["page_font_references_with_font_file"]
    pdf["page_font_references_without_verified_file"] = count - embedded
    if count == 0:
        pdf["font_embedding"] = "not_observed"
    elif count == embedded and pdf["pages_with_font_resources"] == pdf["pages"]:
        pdf["font_embedding"] = "complete_in_inspected_resources"
    else:
        pdf["font_embedding"] = "partial_or_unverified"
    pdf["body_text_extraction_complete"] = pdf["extracted_body_rows"] == report["fixture"]["paragraphs"]
    return report


def safe_target(value, app):
    dest = value.parent.resolve(strict=True) / value.name
    require(not dest.exists() and not dest.is_symlink() and not dest.is_relative_to(app) and
            not any(p.suffix.lower() == ".app" for p in dest.parents), "输出路径已存在或位于应用内。")
    return dest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--app", type=Path, required=True, help="Current signed, staged .app from packaging/macos.sh")
    parser.add_argument("--output", type=Path, required=True, help="New JSON report file")
    parser.add_argument("--retain-synthetic", type=Path, help="New subdirectory under a temporary directory")
    args = parser.parse_args()
    arch = platform.machine()
    require(platform.system() == "Darwin" and arch == "arm64", "请使用原生 Apple 芯片 Mac。")
    vm = os.getenv("GITHUB_ACTIONS") == "true"
    if vm:
        subprocess.run(["/bin/bash", HERE.parent / "mac-ci-runtime.sh"], check=True)
    else:
        require(os.getenv("LETTER_APPLE_LOCAL") == "1" and not os.getenv("CI") and not os.getenv("GITHUB_ACTIONS"),
                "仅限本机隔离的 Apple 芯片虚拟机或显式指定的 Apple 芯片 Mac 单次验收。")
    require(int(platform.mac_ver()[0].split(".")[0]) >= 14, "隔离 WebKit 持久化配置需要 macOS 14 或更高版本。")
    app = args.app.resolve(strict=True)
    require(app.is_dir() and app.suffix == ".app", "请指定已构建的应用目录。")
    output = safe_target(args.output, app)
    keep = None
    if args.retain_synthetic:
        keep = safe_target(args.retain_synthetic, app)
        roots = [Path("/private/tmp"), Path(tempfile.gettempdir()).resolve()]
        if vm and os.getenv("RUNNER_TEMP"):
            roots.append(Path(os.environ["RUNNER_TEMP"]).resolve())
        require(keep != output and any(keep.is_relative_to(p) for p in roots), "合成稿必须保存在新建的临时子目录。")
    with tempfile.TemporaryDirectory(prefix="letter-mac-probe-") as work:
        temp = Path(work).resolve()
        home, scratch = temp / "home", temp / "tmp"
        home.mkdir()
        scratch.mkdir()
        env = dict(PATH=os.environ["PATH"], LANG="en_US.UTF-8", HOME=str(home), CFFIXED_USER_HOME=str(home),
                   TMPDIR=str(scratch), LETTER_NATIVE_METRICS="1")
        if os.getenv("DEVELOPER_DIR"):
            env["DEVELOPER_DIR"] = os.environ["DEVELOPER_DIR"]
        binary, build = isolated_app(app, temp, arch, env)
        report = read_report(command([binary], env, temp, 120))
        word, pdf = temp / "sample.docx", temp / "sample.pdf"
        report["word"].update(verify_word(word))
        report["pdf"]["bytes"] = pdf.stat().st_size
        report["memory"] = {"scope": "app_process_only", "excluded": ["WebContent", "Networking", "GPU"],
                            "settle_ms": 500, "idle_before_input": report.pop("idle_before_input"),
                            "idle_after_exports": report.pop("idle_after_exports")}
        report["schema"] = "letter-mac-layout-probe/v1"
        report["build"] = build
        report["environment"] = {"host": "local-apple-silicon-vm" if vm else "local-apple-silicon",
            "os": platform.mac_ver()[0], "arch": arch,
            "swift": command(["/usr/bin/xcrun", "swiftc", "--version"], env, temp).splitlines()[0]}
        for name in ["machdep.cpu.brand_string", "hw.model", "hw.logicalcpu", "hw.physicalcpu", "hw.memsize", "kern.osversion"]:
            report["environment"][name] = command(["/usr/sbin/sysctl", "-n", name], env, temp)
        report["synthetic_outputs_retained"] = bool(keep)
        if keep:
            keep.mkdir(mode=0o700)
            for f in (word, pdf):
                with (keep / f.name).open("xb") as dest, f.open("rb") as src:
                    shutil.copyfileobj(src, dest)
        with output.open("x", encoding="utf-8") as fp:
            json.dump(report, fp, ensure_ascii=False, indent=2, sort_keys=True, allow_nan=False)
            fp.write("\n")
        print("Verified one synthetic ten-page Mac preview, Word output, PDF output and matching archive entries.")


if __name__ == "__main__":
    main()
