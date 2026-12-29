"""Create a non-distributable test application in a separate guest directory."""
from pathlib import Path
import subprocess as sp
import os, plistlib, re, shutil, sys

here = Path(__file__).resolve().parent
root = here.parents[2]
lab = root.parent
assert re.fullmatch(r"/private/tmp/letter-Q3-preview\.[A-Za-z0-9]{8}", str(lab))
assert lab.stat().st_uid == os.getuid() and (lab.stat().st_mode & 0o777) == 0o700
assert sp.check_output(["sysctl","-n","hw.model"],text=True).strip()=="VirtualMac2,1"
assert Path("/Library/LetterPR").is_dir() and not any(Path("/Library",k).exists() for k in ["LetterPerf","LetterVM","LetterRunner","LetterRelease"])
assert sp.run(["pgrep","-x","Runner.Worker"],capture_output=True).returncode==1
assert Path("/dev/console").stat().st_uid==os.getuid()
# Exclude the signed distribution, unknown builds and any unrelated app.
src=Path((lab/"compile.log").read_text().splitlines()[-1]).resolve()
assert src.name=="工作联系函助手.app" and src.parent.parent==lab/"build"
sp.run(["codesign","--verify","--strict","--deep",src],check=True)
# Stable builds also ship continuation.py. Check the ordinary preview
# identity before copying anything into the non-distributable fixture.
info=plistlib.loads((src/"Contents/Info.plist").read_bytes())
assert info.get("CFBundleIdentifier")=="com.xxtx.letter-assistant.preview"
assert info.get("CFBundleExecutable")=="LetterPreview" and "LetterPersonalPreview" not in info
out=lab/sys.argv[1]
assert re.fullmatch(r"check[0-9]{1,5}",out.name) and out.parent==lab
out.mkdir(mode=0o700)
app=out/"Probe.app"
shutil.copytree(src,app,symlinks=True)
assert (app/"Contents/Resources/continuation.py").read_bytes()==(root/"local_ai/continuation.py").read_bytes()
assert (app/"Contents/Resources/LetterAssistant.html").read_bytes()==(root/"dist/macos/LetterAssistant.html").read_bytes()
old=(here/"SystemInput.swift").read_text()
def portion(a,b):
    i=old.index(a)
    return old[i:old.index(b,i)]
helper=portion("    private func log(","    private var focused:")+portion("    private func key(","    private func show()")+portion("    private func snapshot(","    private let process")
helper=helper.replace("!self.control.isComposing","!self.marked").replace("!control.isComposing","!marked").replace("            self.invalidateDisplay()","")
click=portion("        let x = point[0]","        try await wait(\"native overlay\")")
test=(here/"PreviewWindow.swift.inc").read_text().replace("// @LOCAL_EVENT_HELPERS@",helper).replace("// @LOCAL_CLICK@",click)
test=portion("private struct Refusal","@MainActor private final class ProbeWindow")+test
# Compile the same app, handlers, input views and verified worker. Isolate the
# WK store, redirect only the model's home to the synthetic fixture, and add
# an in-process controller that can target its own windows only.
main=(root/"packaging/main.swift").read_text()
def replace(s, old, new, n=1):
    assert s.count(old)==n,old
    return s.replace(old,new)
# Only PreviewProof enters the editor directly. Keep the production probe
# authorization, file URL, model identity and navigation checks intact.
main=replace(main,"let startInEditor = hostedStartupProbe","let startInEditor = true")
main=replace(main,"        let config = WKWebViewConfiguration()","        let config = WKWebViewConfiguration()\n        config.websiteDataStore = .nonPersistent()")
main=replace(main,"    private lazy var semanticCompletion=","    fileprivate lazy var semanticCompletion=")
main=replace(main,"        withExtendedLifetime(handler)",'''        guard (3...4).contains(CommandLine.arguments.count),CommandLine.arguments[2]=="--guest-test",
              CommandLine.arguments.count==3 || ["--men-2","--men-3"].contains(CommandLine.arguments[3]),
              ["body","title","sheet","split","sequence","opening","phrases-body","phrases-sheet","phrases-split",
               "reference-body","reference-sheet","reference-split"].contains(CommandLine.arguments[1]),
              !CommandLine.arguments[1].hasPrefix("reference-") || CommandLine.arguments.count==3 else{ Darwin.exit(64) }
        Task { @MainActor in await PreviewProof(handler).run() }
        withExtendedLifetime(handler)''')
(out/"main.swift").write_text(main+"\n"+test)
semantic=replace((root/"packaging/NativeSemanticCompletion.swift").read_text(),"LocalQwen.configuration(.qwen3)",
    "LocalQwen.configuration(.qwen3,home:Bundle.main.bundleURL.deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent(\"runtime\",isDirectory:true))",2)
(out/"NativeSemanticCompletion.swift").write_text(semantic)
sys.path.insert(0,str(root/"packaging"))
from swift_build import SOURCES
files=[out/Path(p).name if Path(p).name in ("main.swift","NativeSemanticCompletion.swift") else root/p for p in SOURCES]
bin=app/"Contents/MacOS/LetterPreview"
assert bin.is_file() and not bin.is_symlink()
sp.run(["swiftc","-parse-as-library","-target","arm64-apple-macos26.0","-module-cache-path",lab/"cache/swift",
    "-framework","Cocoa","-framework","WebKit",*files,"-lsqlite3","-o",bin],check=True)
sp.run(["codesign","--force","--sign","-","--options","runtime","--entitlements",root/"packaging/word-events.plist",app],check=True)
sp.run(["codesign","--verify","--strict","--deep",app],check=True)
print("PASS private window target",out.name)
