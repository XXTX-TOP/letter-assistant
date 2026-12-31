"""Type-check production logging bindings and tools, no window/application or model."""
from pathlib import Path
from tempfile import TemporaryDirectory
import platform
import subprocess

if platform.system() != 'Darwin':
    raise SystemExit('A permitted native Mac with the Apple SDK is required.')
# This is a local, focused type check only, never a Mac runner selection.
main = Path('packaging/main.swift').read_text()
code = main[main.index('    private enum LocalTool:'):main.index('    private let localOCR=')]
wire = main[main.index('        localOCR.diagnostic='):main.index('        web.uiDelegate=self')]
assert wire.count('=toolSink(') == 6
source = '''import Cocoa
import WebKit
@MainActor final class BindingsProof {
    var web: WKWebView!
    let transfers: NativeFiles
    init(_ files: NativeFiles) { transfers=files }
    private let localOCR=NativeOCRPanel()
    private let speechTool=NativeSpeechTool()
    private let pdfReview=NativePDFReview()
    private let ofdReader=OfflineOFDReader()
    private let languageTool=NativeLanguageTool()
''' + code + '    func bind() {\n' + wire + '    }\n}\n'
files = ['Updates', 'NativeMedia', 'NativeLanguage', 'NativeSpeech', 'NativePDFReview',
         'OFDReader', 'NativeFiles', 'LayoutProof']
with TemporaryDirectory() as tmp:
    probe = Path(tmp, 'BindingsProof.swift')
    probe.write_text(source)
    subprocess.run(['swiftc','-frontend','-parse','packaging/main.swift'], check=True)
    subprocess.run(['swiftc','-parse-as-library','-typecheck','-target',
                    platform.machine()+'-apple-macos26.0',
                    *('packaging/'+n+'.swift' for n in files),str(probe)], check=True)
print('PASS production tool sinks, target types and fixed bindings, no UI')
