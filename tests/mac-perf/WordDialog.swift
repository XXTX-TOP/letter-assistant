#if !arch(arm64)
#error("These Mac checks require native Apple Silicon.")
#endif

import Cocoa
import WebKit
import CryptoKit

// Hosted fixture only. Use the shipping stream and filename delegate. The
// default path requires genuine responses to both panel actions. The separate
// test-destination build exercises the writer even on a VM where no user can
// approve a remote sheet. It still requires real native cancellation.
@main @MainActor final class WordDialog: NSObject, WKNavigationDelegate {
    let files = FileManager.default
    var web: WKWebView!
    var window: NSWindow!
    var folder: URL!
    var report: URL!
    var page: URL!
    var rows = [[String:Any]]()
    var progress = "setup"
    var probeResults = [String:String]()
    var store: WKWebsiteDataStore!
    var storagePage: URL!
    var previous = [String:String]()
    let names = ["20260102-001-合成单页核对函.docx", "20260102-002-合成附图核对函.docx"]

    static func main() throws {
        let env = ProcessInfo.processInfo.environment
        let localVM = env["RUNNER_ENVIRONMENT"] == "self-hosted" && env["RUNNER_ARCH"] == "ARM64"
            && env["LETTER_MAC_ISOLATED"] == "1" && env["GITHUB_REPOSITORY_ID"] == "1494600358"
        guard localVM, env["GITHUB_ACTIONS"] == "true",
              env["RUNNER_OS"] == "macOS", let tmp = env["RUNNER_TEMP"], tmp.hasPrefix("/"),
              CommandLine.arguments.count == 2 else { exit(64) }
        let root = URL(fileURLWithPath: tmp).resolvingSymlinksInPath()
        let dir = URL(fileURLWithPath: CommandLine.arguments[1]).resolvingSymlinksInPath()
        guard root.path != "/", dir.deletingLastPathComponent().path == root.path,
              dir.lastPathComponent.hasPrefix("word-dialog.") else { exit(64) }
        let probe = WordDialog()
        probe.folder = dir.appendingPathComponent("exports", isDirectory:true)
        try probe.files.createDirectory(at:probe.folder,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        probe.page = dir.appendingPathComponent("app/LetterAssistant.html")
        probe.report = dir.appendingPathComponent("proof.json")
        guard probe.page.resolvingSymlinksInPath().path == probe.page.path,
              !probe.files.fileExists(atPath:probe.report.path) else { exit(64) }
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        guard #available(macOS 14.0, *) else {probe.fail("isolated WebKit profiles require macOS 14")}
        // No default profile, no access to the user's store. The hosted VM is disposable.
        probe.store = WKWebsiteDataStore(forIdentifier: UUID())
        probe.storagePage = dir.appendingPathComponent("app/idb-probe.html")
        try Data("<!doctype html><meta charset=utf-8>".utf8).write(to:probe.storagePage,options:.withoutOverwriting)
        probe.checkStorage(persistent:false)
        DispatchQueue.main.asyncAfter(deadline:.now()+90) { probe.fail("timeout") }
        withExtendedLifetime(probe) { app.run() }
    }

    func record(_ status:String, _ editor:[String:Any] = [:], includeDisk:Bool=false) {
        var data:[String:Any] = ["stage":progress, "status":status, "panels":rows, "editor":editor, "blobReadback":probeResults]
        if includeDisk { data["disk"]=contents() }
        do {
            try JSONSerialization.data(withJSONObject:data,options:[.sortedKeys]).write(to:report,options:.atomic)
        } catch { exit(3) }
    }
    func fail(_ reason:String) -> Never {
        record(reason)
        print("FAIL",progress,reason); fflush(stdout); exit(4)
    }
    func checkStorage(persistent: Bool) {
        let config=WKWebViewConfiguration()
        config.websiteDataStore = persistent ? store : .nonPersistent()
        guard config.websiteDataStore.isPersistent==persistent else {fail("wrong profile")}
        progress=persistent ? "isolated" : "ephemeral"
        web=WKWebView(frame:.zero,configuration:config)
        web.navigationDelegate=self
        web.loadFileURL(storagePage,allowingReadAccessTo:storagePage.deletingLastPathComponent())
    }

    // Same origin and bytes in both modes. Record the failure class only.
    func readback(_ view: WKWebView) {
        let js="""
        let stage='open';
        const read=req=>new Promise((ok,no)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error)});
        try{
          const req=indexedDB.open('synthetic-idb-probe',1);
          req.onupgradeneeded=()=>req.result.createObjectStore('payload');
          const db=await read(req);
          stage='write';
          await new Promise((ok,no)=>{
            const tx=db.transaction('payload','readwrite');
            tx.onabort=()=>no(tx.error);tx.oncomplete=ok;
            tx.objectStore('payload').put(new Blob(['test-body'],{type:'text/plain'}),'key');
          });
          stage='read';
          const file=await read(db.transaction('payload').objectStore('payload').get('key'));
          db.close();
          return file instanceof Blob && (await file.text())==='test-body'?'ok':'mismatch';
        }catch(e){return stage+'-'+String(e?.name||'Error').replace(/[^a-z]/ig,'').slice(0,48)}
        """
        view.callAsyncJavaScript(js,arguments:[:],in:nil,in:.page) { result in
            guard let value=try? result.get() as? String else {self.fail("storage script")}
            self.probeResults[self.progress]=value
            self.record("probe")
            view.navigationDelegate=nil
            if self.progress=="ephemeral" { self.checkStorage(persistent:true) }
            else { self.start() }
        }
    }
    func start() {
        let config=WKWebViewConfiguration()
        config.websiteDataStore = store
        // Only the editor needs this route. The storage probes above stay independent.
        config.userContentController.addUserScript(WKUserScript(source: "window.letterInitialEditor=true;",
            injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page))
        let media=NativeMedia(page)
        config.setURLSchemeHandler(media,forURLScheme:"letterfont")
        config.userContentController.addScriptMessageHandler(media,contentWorld:.page,name:"photoThumbnail")
        let transfer=NativeFiles(page,choose:{ [unowned self] name, host in
            await self.choose(name,host)
        })
        config.setURLSchemeHandler(transfer,forURLScheme:"letterfile")
        config.userContentController.addScriptMessageHandler(transfer,contentWorld:.page,name:"fileStream")
        let frame=NSRect(x:0,y:0,width:1140,height:730)
        web=WKWebView(frame:frame,configuration:config)
        web.navigationDelegate=self
        window=NSWindow(contentRect:frame,styleMask:[.titled,.resizable],backing:.buffered,defer:false)
        window.contentView=web; window.center(); window.makeKeyAndOrderFront(nil)
        progress="navigation"; record("pending")
        web.loadFileURL(page,allowingReadAccessTo:page.deletingLastPathComponent())
    }

    func contents() -> [String:String] {
        guard folder.resolvingSymlinksInPath().path==folder.path else {fail("redirected folder")}
        var result=[String:String]()
        do {
            for url in try files.contentsOfDirectory(at:folder,includingPropertiesForKeys:nil) {
                guard names.contains(url.lastPathComponent), url.resolvingSymlinksInPath().path==url.path,
                      try url.resourceValues(forKeys:[.isRegularFileKey]).isRegularFile==true else {fail("unexpected file")}
                result[url.lastPathComponent]=SHA256.hash(data:try Data(contentsOf:url)).map{String(format:"%02x",$0)}.joined()
            }
        } catch {fail("disk readback")}
        return result
    }

    // macOS 10.15+ hosts Save in another process. NSSavePanel.ok(_:)
    // cannot confirm it programmatically. Exercise the sheet's normal Return
    // path only. Never post to the system or treat key handling as approval.
    func pressReturn(_ panel:NSSavePanel, _ index:Int) {
        let number=panel.windowNumber
        rows[index]["panelClass"]=NSStringFromClass(type(of:panel))
        rows[index]["appActive"]=NSApp.isActive
        rows[index]["keyWindow"]=panel.isKeyWindow
        rows[index]["defaultButton"]=panel.defaultButtonCell == nil ? "absent" :
            (panel.defaultButtonCell?.isEnabled == true ? "enabled":"disabled")
        guard panel.isVisible, panel.sheetParent===window || window.attachedSheet===panel,
              panel.attachedSheet==nil, panel.nameFieldStringValue==names[index/2],
              panel.directoryURL?.resolvingSymlinksInPath().path==folder.path,
              let key=NSEvent.keyEvent(with:.keyDown,location:.zero,modifierFlags:[],
                  timestamp:ProcessInfo.processInfo.systemUptime,windowNumber:number,context:nil,
                  characters:"\r",charactersIgnoringModifiers:"\r",isARepeat:false,keyCode:36)
              else {fail("cannot target Return to the expected sheet")}
        // The out-of-process sheet may lack a local window-number mapping.
        // Deliver only to the retained sheet, never through NSApp or a queue.
        rows[index]["localWindowMapping"]=key.window===panel
        guard key.window==nil || key.window===panel else {fail("unexpected event window")}
        rows[index]["action"]="Return"
        record("pending")
        let handled=panel.performKeyEquivalent(with:key)
        rows[index]["keyEquivalent"]=handled
        // As in normal AppKit dispatch, only an unclaimed key goes to the
        // window's responder chain. Never retry after dismissal or a new sheet.
        if !handled, rows[index]["callback"]==nil, panel.isVisible,
           panel.attachedSheet==nil, key.window==nil || key.window===panel,
           panel.sheetParent===window || window.attachedSheet===panel,
           panel.nameFieldStringValue==names[index/2],
           panel.directoryURL?.resolvingSymlinksInPath().path==folder.path {
            rows[index]["responderDispatch"]=true
            panel.sendEvent(key)
        }
        record("pending")
    }

    func choose(_ name:String,_ host:NSWindow) async -> URL? {
        let index=rows.count, cancel=index%2==0
        guard index<4, host===window, web.window===host, name==names[index/2] else {fail("unexpected destination")}
        let initial=contents()
        if cancel {
            guard initial.count==index/2 else {fail("unexpected file before cancel")}
            previous=initial
        } else if initial != previous {fail("cancel changed disk")}
        let target=folder.appendingPathComponent(name)
        guard initial[name]==nil, target.deletingLastPathComponent().path==folder.path else {fail("occupied target")}
        #if LETTER_WORD_TEST_DESTINATION
        if !cancel {
            // Production still chooses the name and streams the complete file.
            // Never synthesize a panel result or a file/ledger acknowledgement.
            guard !files.fileExists(atPath:target.path), target.resolvingSymlinksInPath().path==target.path,
                  contents()==initial else {fail("destination changed")}
            rows.append(["name":name,"intent":"fixture","visible":false,
                         "response":"test-destination","selectedMs":Date().timeIntervalSince1970*1000])
            progress="test-destination-\(index)"; record("pending")
            return target
        }
        #endif
        let panel=NSSavePanel()
        panel.directoryURL=folder
        progress="sheet-\(index)"
        rows.append(["name":name,"intent":cancel ? "cancel":"save","visible":false])
        record("pending")
        var acted=false
        let selected:URL? = await withCheckedContinuation { continuation in
            NativeSaveName(name).begin(panel,for:host) { url in
                guard acted else {self.fail("panel dismissed before action")}
                self.rows[index]["callback"]=url==nil ? "no URL":"URL"
                continuation.resume(returning:url)
            }
            Task { @MainActor in
                var readyPolls=0
                for _ in 0..<160 {
                    try? await Task.sleep(nanoseconds:50_000_000)
                    let attached=panel.sheetParent===host || host.attachedSheet===panel
                    let visible=panel.isVisible && host.isVisible && attached && !panel.frame.isEmpty
                    let located=panel.directoryURL?.resolvingSymlinksInPath().path==self.folder.path
                    let named=panel.nameFieldStringValue==name
                    self.rows[index]["attached"]=attached
                    self.rows[index]["located"]=located
                    self.rows[index]["named"]=named
                    self.rows[index]["visible"]=visible
                    if visible && self.rows[index]["shownMs"]==nil {
                        self.rows[index]["shownMs"]=Date().timeIntervalSince1970*1000
                    }
                    // Let the sheet finish attaching before sending its action.
                    readyPolls = visible && located && named ? readyPolls+1 : 0
                    if !cancel && readyPolls==1 {
                        if #available(macOS 14.0, *), !NSApp.isActive {NSApp.activate()}
                        if !panel.isKeyWindow {panel.makeKey()}
                    }
                    guard readyPolls>=5 else {continue}
                    guard self.contents()==initial else {self.fail("changed before action")}
                    acted=true
                    self.progress="response-\(index)"; self.record("pending")
                    if cancel {panel.cancel(nil);return}
                    self.pressReturn(panel,index)
                    try? await Task.sleep(nanoseconds:6_000_000_000)
                    guard self.rows[index]["callback"]==nil else {return}
                    self.rows[index]["stillVisible"]=panel.isVisible
                    self.rows[index]["stillAttached"]=panel.sheetParent===host || host.attachedSheet===panel
                    self.rows[index]["nestedSheet"]=panel.attachedSheet != nil
                    self.rows[index]["diskUnchanged"]=self.contents()==initial
                    // Evidence only. Keep the original editor deadline, including
                    // for slow remote sheets. A late callback still has to validate.
                    self.progress="awaiting-native-confirmation-\(index)"
                    self.record("pending")
                    return
                }
                self.fail("no visible attached sheet at expected location")
            }
        }
        if cancel {
            guard selected==nil else {fail("cancel returned a destination")}
        } else {
            guard let selected, selected.isFileURL, selected.lastPathComponent==name,
                  selected.deletingLastPathComponent().resolvingSymlinksInPath().path==folder.path,
                  selected.resolvingSymlinksInPath().path==target.path else {fail("unsafe destination")}
        }
        guard contents()==initial else {fail("disk changed during sheet")}
        rows[index]["response"]=selected==nil ? "cancelled":"approved"
        progress="editor-\(index)"; record("pending")
        return selected
    }

    func webView(_ view:WKWebView,didFinish navigation:WKNavigation!) {
        if progress=="ephemeral" || progress=="isolated" {
            guard view.url?.resolvingSymlinksInPath().path==storagePage.path else {fail("probe page")}
            readback(view);return
        }
        guard progress=="navigation",view.url?.resolvingSymlinksInPath().path==page.path else {fail("page")}
        progress="export";record("pending")
        guard let js=try? String(contentsOfFile:"tests/mac-perf/word-dialog.js",encoding:.utf8) else {fail("fixture")}
        view.callAsyncJavaScript(js,arguments:[:],in:nil,in:.page) { result in
            guard let value=try? result.get() as? String,
                  let data=try? JSONSerialization.jsonObject(with:Data(value.utf8)) as? [String:Any] else {self.fail("script")}
            guard self.probeResults["isolated"]=="ok", data["ok"] as? Bool==true, self.rows.count==4,
                  let hashes=data["hashes"] as? [String:String], hashes.count==2, hashes==self.contents() else {
                self.record("editor or disk mismatch",data,includeDisk:true);exit(5)
            }
            self.progress="zip pending";self.record("saved",data,includeDisk:true);exit(0)
        }
    }
}
