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

@main @MainActor final class HostCheck:NSObject,WKScriptMessageHandler,WKUIDelegate,WKNavigationDelegate {
    var web:WKWebView!
    var window:NSWindow!
    var host:MacCenterHost!
    var root:NSView!
    var started=false
    var outputs=0
    weak var child:WKWebView?
    var childCount=0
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
        config.preferences.javaScriptCanOpenWindowsAutomatically=true // Only this fixture uses scripted clicks.
        config.setURLSchemeHandler(files,forURLScheme:"letterfile")
        config.userContentController.addScriptMessageHandler(files,contentWorld:.page,name:"fileStream")
        config.userContentController.add(self,name:"letterCenter")
        let frame=NSRect(x:0,y:0,width:1220,height:805)
        web=WKWebView(frame:frame,configuration:config)
        web.uiDelegate=self
        web.navigationDelegate=self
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
            ofd:OfflineOFDReader(),library:CenterLocalFiles(testDirectory:dir.appendingPathComponent("local"))){_,_,_ in}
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
    func webView(_ view:WKWebView,createWebViewWith config:WKWebViewConfiguration,for action:WKNavigationAction,
                 windowFeatures:WKWindowFeatures)->WKWebView? {
        guard let pane=host.detach(view,config,action) else {return nil}
        childCount+=1
        child=pane
        return pane
    }
    func webView(_ view:WKWebView,decidePolicyFor action:WKNavigationAction,
                 decisionHandler:@escaping (WKNavigationActionPolicy)->Void) {
        if action.targetFrame==nil {
            decisionHandler(host.permitsDetach(view,action) ? .allow : .cancel)
        } else {
            decisionHandler(action.request.url?.isFileURL==true ? .allow : .cancel)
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
    func checkDetach() async throws {
        let split="""
            document.querySelector('[data-lt-action=detach]').click();
            document.querySelector('.lt-question .lt-options button:last-child').click();
            return true
            """
        _=try await check("""
            const field=document.querySelector('.lt-work .lt-body');
            field.focus();field.value='试写稿';
            field.dispatchEvent(new InputEvent('input',{inputType:'insertText',bubbles:true}));
            field.setSelectionRange(1,3,'backward');
            window.open('about:blank#wrong','_blank');
            return true
            """)
        try require(childCount==0,"wrong popup URL")
        _=try await check(split)
        try await until("draft pane"){self.child?.window != nil}
        guard let first=child,let panel=first.window else {throw Problem.missing("detached window")}
        try require(first !== web && panel !== window && first.configuration.userContentController.userScripts.isEmpty
                    && first.configuration.userContentController !== web.configuration.userContentController
                    && first.url?.isFileURL != true,"isolated window")
        let edit=try await first.callAsyncJavaScript("""
            const field=document.querySelector('.lt-body');
            if(!field||field.value!=='试写稿'||field.selectionStart!==1||field.selectionEnd!==3||
               field.selectionDirection!=='backward'||window.opener||window.webkit?.messageHandlers?.fileStream||
               window.webkit?.messageHandlers?.letterCenter||document.scripts.length)return false;
            field.value='试写稿B';
            field.dispatchEvent(new InputEvent('input',{inputType:'insertReplacementText',bubbles:true}));
            field.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
            return true;
            """,arguments:[:],in:nil,contentWorld:.page) as? Bool
        try require(edit==true,"child state, focus or authority")
        let denied=try await check("window.open('about:blank','_blank');return letterTabs.rejoin()===false")
        try require(denied && childCount==1,"single pane and marked text")
        _=try await first.evaluateJavaScript("document.querySelector('.lt-body').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}))")
        let key=NSEvent.keyEvent(with:.keyDown,location:.zero,modifierFlags:.command,
                                 timestamp:0,windowNumber:panel.windowNumber,context:nil,
                                 characters:"w",charactersIgnoringModifiers:"w",isARepeat:false,keyCode:13)
        guard let key,panel.performKeyEquivalent(with:key) else {throw Problem.missing("Command-W")}

        try await until("child close"){
            try await self.check("return document.querySelector('.lt-stage .lt-body')?.value==='试写稿B'")
        }
        let undo=try await check("""
            const undo=document.querySelector('.lt-tools button');undo.click();
            return document.querySelector('.lt-stage .lt-body').value==='试写稿'
            """)
        try require(undo,"undo after rejoin")
        _=try await check(split)
        try await until("second pane"){self.childCount==2 && self.child?.window != nil}
        _=try await child?.evaluateJavaScript("document.querySelector('.lt-primary').click()")
        try await until("explicit return"){try await self.check("return document.querySelector('.lt-stage .lt-body')?.value==='试写稿'")}
        print("PASS isolated child, secondary requests refused, IME, close, selection, undo, explicit rejoin")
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
                _=try await check("window.open('about:blank','_blank');return true")
                try require(childCount==0,"no batch popup")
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
            if id=="tabs" {try await checkDetach()}
            host.requestToolClose()
            if id=="tabs" {
                try await until("discard confirmation"){
                    try await self.check("const b=document.querySelector('.lt-question .lt-options button:last-child');b?.click();return !!b")
                }
            }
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
