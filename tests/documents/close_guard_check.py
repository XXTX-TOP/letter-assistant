"""One in-memory interleaving check. The Swift host is compiled without AppKit."""
from pathlib import Path
import argparse
import subprocess
import tempfile

SWIFT = r'''
// No import of AppKit, web views, system panels or input methods.
enum DocumentIssue: Error { case changed, busy }
enum Decision { case alertSecondButtonReturn }
@MainActor
final class NSAlert {
    static var onSecondButton: (() -> Void)?
    var messageText = "", informativeText = ""
    func addButton(withTitle title: String) {}
    func runModal() -> Decision {
        NSAlert.onSecondButton?()
        return .alertSecondButtonReturn
    }
}
@MainActor
final class Window {
    var ready = true, closing = false, released = false, loadID = 1
    var documentIsEdited = false
    struct Editor { var transferBusy = false, wordDirty = false }
    struct Focus { var busy = false }
    struct Model { var content: (generation: Int, hasData: Bool) = (1,true) }
    var editor=Editor(),focus=Focus(),documentModel: Model? = Model()
    var during: ((Window) -> Void)?
    func present(_ err: Error) {}
    func call(_ script: String) async throws -> Any {
        precondition(script.contains("finishWrites"))
        await Task.yield()
        during?(self)
        return ""
    }
    // Insert the actual close method under test verbatim.
<<METHOD>>
    func result() async -> Bool {
        await withCheckedContinuation { done in checkBeforeClosing { done.resume(returning:$0) } }
    }
}
@main
struct Test {
    @MainActor static func main() async {
        let cases: [(String,Bool,(Window)->Void)] = [
          ("clean", true, {_ in}),
          ("new-edit", false, { $0.documentModel?.content.generation += 1 }),
          ("export-started", false, { $0.editor.transferBusy = true }),
          ("menu-started", false, { $0.focus.busy = true }),
          ("reload-started", false, { $0.ready = false }),
          ("reloaded-same-revision", false, { $0.loadID += 1 }),
          ("unbound", false, { $0.documentModel = nil }),
          ("disposed", false, { $0.released = true }),
          ("prompt-and-attachment", false, { w in
              w.editor.wordDirty = true
              NSAlert.onSecondButton = { w.focus.busy = true }
          }),
          ("prompt-and-edit", false, { w in
              w.editor.wordDirty = true
              NSAlert.onSecondButton = { w.documentModel?.content.generation += 1 }
          }),
          ("explicit-discard", true, { $0.editor.wordDirty = true })
        ]
        var failures=0
        for (name,allowed,change) in cases {
            let instance=Window()
            instance.during = change
            let actual=await instance.result()
            NSAlert.onSecondButton=nil
            if actual != allowed || instance.closing { failures+=1 }
            print(name,"window-preflight",actual,"expected",allowed,"checking",instance.closing)
            instance.ready=true;instance.released=false;instance.editor = .init()
            instance.focus.busy=false;instance.during=nil;instance.documentModel = .init()
            let retry=await instance.result()
            if !retry || instance.closing { failures+=1 }
        }
        print("unexpected",failures)
    }
}
'''

def main():
    parser=argparse.ArgumentParser()
    # Limit compilation to the method from this checkout, never a user document.
    window=Path(__file__).resolve().parents[2]/"packaging"/"documents"/"DocumentWindow.swift"
    parser.add_argument("--parent",required=True,type=Path)
    args=parser.parse_args()
    text=window.read_text(encoding='utf-8')
    start=text.index("    func checkBeforeClosing(")
    end=text.index("    @discardableResult func performCommand",start)
    src=SWIFT.replace("<<METHOD>>",text[start:end])
    if any(name in src for name in ("import AppKit","import WebKit","NSApplication.","NSApp.")):
        raise ValueError("unsupported window dependency")
    root=Path(tempfile.mkdtemp(prefix='close-check-',dir=args.parent))
    swift=root/'Close.swift'
    swift.write_text(src,encoding='utf-8')
    binary=root/'probe'
    subprocess.run(['xcrun','swiftc','-parse-as-library','-module-cache-path',str(args.parent/'cache'),str(swift),'-o',str(binary)],check=True,timeout=25)
    run=subprocess.run([str(binary)],capture_output=True,text=True,check=True,timeout=5)
    print(run.stdout,end='')
    if not run.stdout.endswith("unexpected 0\n"):raise SystemExit(1)

if __name__=='__main__':
    main()
