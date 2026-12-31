// Isolated native home, real SwiftUI state, WKWebView and writer. PDF and OFD
// windows are not dependencies of this route. Refuse any attempt to open them.
import AppKit
import WebKit
@MainActor final class NativePDFReview {
    var didOpenLocal:((URL)->Void)?
    func presentApproved(_ bytes:Data) throws { fatalError("Unexpected PDF open") }
}
@MainActor final class OfflineOFDReader {
    var didOpenLocal:((URL)->Void)?
    func presentApproved(_ bytes:Data) async -> Bool { fatalError("Unexpected OFD open") }
}

@main @MainActor final class HostCheck:NSObject,WKScriptMessageHandler {
    var web:WKWebView!
    var window:NSWindow!
    var host:MacCenterHost!
    var root:NSView!
    var started=false
    var outputs=0
    let dir=FileManager.default.temporaryDirectory.appendingPathComponent("center-workbench-"+UUID().uuidString)
    enum Problem:Error { case missing(String) }
    func require(_ value:Bool,_ label:String) throws {
        if !value {throw Problem.missing(label)}
    }
    func launch() throws {
        let fm=FileManager.default
        try fm.createDirectory(at:dir,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        let page=dir.appendingPathComponent("LetterAssistant.html")
        try fm.copyItem(at:URL(fileURLWithPath:"dist/macos/LetterAssistant.html"),to:page)
        let files=NativeFiles(page,choose:{[weak self] name,_ in
            guard let self,name.hasSuffix(".xlsx") else { return nil }
            self.outputs+=1
            return self.dir.appendingPathComponent("native.xlsx")
        })
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.setURLSchemeHandler(files,forURLScheme:"letterfile")
        config.userContentController.addScriptMessageHandler(files,contentWorld:.page,name:"fileStream")
        config.userContentController.add(self,name:"letterCenter")
        let frame=NSRect(x:0,y:0,width:1220,height:805)
        web=WKWebView(frame:frame,configuration:config)
        window=NSWindow(contentRect:frame,styleMask:[.titled,.resizable,.closable],backing:.buffered,defer:false)
        window.title="Disposable offline test"
        let original=NSViewController()
        root=NSView(frame:frame);original.view=root
        web.translatesAutoresizingMaskIntoConstraints=false
        root.addSubview(web)
        let guide=root.safeAreaLayoutGuide
        NSLayoutConstraint.activate([web.leadingAnchor.constraint(equalTo:guide.leadingAnchor),
            web.trailingAnchor.constraint(equalTo:guide.trailingAnchor),
            web.topAnchor.constraint(equalTo:guide.topAnchor),
            web.bottomAnchor.constraint(equalTo:guide.bottomAnchor)])
        window.contentViewController=original
        host=MacCenterHost(window,web:web,transfers:files,pdf:NativePDFReview(),
            ofd:OfflineOFDReader(),library:CenterLocalFiles(testDirectory:dir.appendingPathComponent("local"))){_,_ in}
        web.loadFileURL(page,allowingReadAccessTo:page)
    }
    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage) {
        guard message.frameInfo.isMainFrame,let data=message.body as? [String:Any] else {return}
        host.receive(data)
        if !started,(data["event"] as? String)=="home",
           let snapshot=data["snapshot"] as? [String:Any],snapshot["busy"] as? Bool==false {
            started=true
            Task { do { try await self.verify(); exit(0) }
                catch { print("FAIL",error,(error as NSError).userInfo); exit(4) } }
        }
    }
    func check(_ js:String) async throws -> Bool {
        try await web.callAsyncJavaScript(js,arguments:[:],in:nil,contentWorld:.page) as? Bool == true
    }
    func until(_ label:String,_ f:()async throws->Bool) async throws {
        for _ in 0..<120 {
            if try await f(){return}
            try await Task.sleep(nanoseconds:35_000_000)
        }
        throw Problem.missing(label)
    }
    func verify() async throws {
        try require(host.visible && !host.loaded && web.window == nil,"initial centre")
        let originalCenter=window.contentViewController
        let originalFrame=window.frame
        host.shortcut("unrelated")
        try require(!host.presentingTools,"unknown tool")
        for (id,selector) in [("batch","#batchDialog"),("smart","#formatDialog"),("tabs","dialog.lt-work")] {
            host.shortcut(id)
            try require(host.presentingTools && host.opening && host.visible && web.window === window,"show "+id)
            host.shortcut("open")
            try await until(id+" dialog"){
                try await self.check("""
                const modal=document.querySelector('\(selector)');
                return !!modal?.open&&!modal.inert&&modal.getBoundingClientRect().height>30&&
                  getComputedStyle(modal).visibility==='visible'&&letterDocumentCenter.state().home;
                """)
            }
            try require(window.attachedSheet==nil,"reentrant panel")
            if id=="batch" {
                let ok=try await check("""
                  document.querySelector('#bxDownload').click();
                  for(let i=0;i<120;i++){
                    if(document.querySelector('#batchDialog').ariaBusy==='false')
                      return document.querySelector('#bxNotice').dataset.problem==='false';
                    await new Promise(done=>setTimeout(done,30));
                  }
                  return false
                  """)
                let bytes=try Data(contentsOf:dir.appendingPathComponent("native.xlsx"))
                try require(ok && bytes.prefix(4)==Data([80,75,3,4]) && outputs==1,"native receipt")
            }
            host.requestToolClose()
            try await until(id+" return"){!self.host.presentingTools}
            try require(window.contentViewController===originalCenter && window.frame==originalFrame
                && web.superview===root && web.window==nil && root.constraints.filter{$0.firstItem === web}.count==4,
                "restore ownership "+id)
            print("PASS",id,"native home > window > original home; unchanged frame and constraints")
        }
        _=try await check("await letterDocumentCenter.action('create','');return true")
        try await until("editor"){!self.host.visible && self.web.window === self.window}
        let open=try await check("""
        const f=document.getElementById('body');
        f.value='示例文字，尚未另存。';f.dispatchEvent(new Event('input',{bubbles:true}));
        return f.value==='示例文字，尚未另存。'&&!letterDocumentCenter.state().home;
        """)
        try require(open,"synthetic body")
        host.goHome()
        try await until("home with active draft"){self.host.visible && self.web.window==nil}
        try await until("home controls"){self.host.shortcut("batch");return self.host.presentingTools}
        try await until("batch with draft"){try await self.check("return !!document.getElementById('batchDialog')?.open")}
        host.requestToolClose()
        try await until("centre after draft"){!self.host.presentingTools}
        _=try await check("await letterDocumentCenter.action('resume');return true")
        try await until("editor resumed"){!self.host.visible && self.web.window === self.window}
        let intact=try await check("return document.getElementById('body').value==='示例文字，尚未另存。'&&!letterDocumentCenter.state().home")
        try require(intact && outputs==1,"draft after tools")
        print("PASS synthetic editor > home > batch > home > resume, text intact, no other save target")
        try FileManager.default.removeItem(at:dir)
    }
    static func main() throws {
        let app=NSApplication.shared
        app.setActivationPolicy(.prohibited)
        let probe=HostCheck()
        try probe.launch()
        DispatchQueue.main.asyncAfter(deadline:.now()+55){print("Timeout");exit(3)}
        withExtendedLifetime(probe){app.run()}
    }
}
