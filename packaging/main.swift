import Cocoa
import PDFKit
import UniformTypeIdentifiers
import CryptoKit
import WebKit

@MainActor
final class LetterApp: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler, WKURLSchemeHandler, NSWindowDelegate {
    var window: NSWindow!
    var web: WKWebView!
    var wordDirty=false
#if compiler(>=6.2)
    private var desktop: AnyObject?
#endif
    private let updates = UpdateMenu()
    let page = Bundle.main.url(forResource:"LetterAssistant",withExtension:"html")!
    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu()
        let first = NSMenuItem()
        menu.addItem(first)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "关于工作联系函助手", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        updates.add(to: appMenu)
        appMenu.addItem(withTitle: "退出工作联系函助手", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        first.submenu = appMenu
        let edit = NSMenu(title:"编辑")
        for (label,action,key) in [("撤销","undo:","z"),("重做","redo:","Z"),("剪切","cut:","x"),("复制","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")] {
            edit.addItem(withTitle:label,action:Selector(action),keyEquivalent:key)
        }
        let editItem = NSMenuItem();menu.addItem(editItem);editItem.submenu=edit
        NSApp.mainMenu = menu
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(self,forURLScheme:"letterfont")
        config.userContentController.add(self,name:"saveFile")
        config.userContentController.add(self,name:"wordDirty")
        config.userContentController.add(self,name:"printDoc")
#if compiler(>=6.2)
        if #available(macOS 26, *) {
            config.userContentController.add(self,name:"letterDesktop")
        }
#endif
        web=WKWebView(frame:.zero,configuration:config)
        web.uiDelegate=self
        web.navigationDelegate=self
        let screen=NSScreen.main?.visibleFrame.size ?? NSSize(width:1280,height:800)
        let rect=NSRect(x:0,y:0,width:min(1460,screen.width*0.95),height:min(1010,screen.height*0.91))
        window=NSWindow(contentRect:rect,styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        window.title="工作联系函助手"
        window.delegate=self
        window.minSize=NSSize(width:860,height:590)
#if compiler(>=6.2)
        if #available(macOS 26, *) {
            desktop=MacWorkspace(window:window,web:web,menu:menu)
        } else {
            window.contentView=web
        }
#else
        window.contentView=web
#endif
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
        web.loadFileURL(page,allowingReadAccessTo:page)
    }
    // Only these local resources are exposed. Never interpret the request as a file path.
    func webView(_ webView:WKWebView, start task:WKURLSchemeTask) {
        guard let url=task.request.url else {task.didFailWithError(URLError(.badURL));return}
        let personal=FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/com.xxtx.letter-assistant/Fonts.noindex")
        let resources="/Applications/Microsoft Word.app/Contents/Resources/DFonts/"
        func serve(_ data:Data, type:String) {
            let headers=["Access-Control-Allow-Origin":"null","Content-Type":type,"Cache-Control":"no-store"]
            task.didReceive(HTTPURLResponse(url:url,statusCode:200,httpVersion:nil,headerFields:headers)!)
            task.didReceive(data)
            task.didFinish()
        }
        if url.absoluteString == "letterfont://local/catalog" {
            let list=(try? FileManager.default.contentsOfDirectory(atPath:personal.path)) ?? []
            let ids=list.filter { $0.utf8.count==64 && $0.allSatisfy(\.isHexDigit) }.prefix(100)
            serve(Data(ids.joined(separator:"\n").utf8),type:"text/plain")
            return
        }
        let key=url.lastPathComponent
        if key.utf8.count==64 && key.allSatisfy(\.isHexDigit) && url.absoluteString=="letterfont://local/"+key {
            let file=personal.appendingPathComponent(key)
            guard personal.standardizedFileURL.path==personal.resolvingSymlinksInPath().path,
                  let data=try? MacRelease.data(file, maximum: 20_000_000),
                  SHA256.hash(data:data).map({String(format:"%02x",$0)}).joined()==key else {
                task.didFailWithError(URLError(.cannotDecodeContentData));return
            }
            serve(data,type:"application/octet-stream")
            return
        }
        let paths:[String],limit:Int
        switch url.absoluteString {
        case "letterfont://local/LetterFang", "letterfont://local/Song":
            let face = url.path == "/LetterFang" ? "LetterFang" : "Song"
            paths=[page.deletingLastPathComponent().appendingPathComponent(face+".ttf").path]
            limit=50000000
        case "letterfont://local/simsun":
            paths=[resources+"Simsun.ttc",NSHomeDirectory()+"/Library/Fonts/simsun.ttc","/Library/Fonts/simsun.ttc"]
            limit=50000000
        case "letterfont://local/calibri":
            paths=[resources+"Calibri.ttf"]
            limit=5000000
        default: task.didFailWithError(URLError(.unsupportedURL));return
        }
        for path in paths {
            let file=URL(fileURLWithPath:path)
            guard let size=try? file.resourceValues(forKeys:[.fileSizeKey]).fileSize, size<limit,
                  let data=try? Data(contentsOf:file,options:.mappedIfSafe),data.count<limit else {continue}
            serve(data,type:"application/octet-stream")
            return
        }
        task.didFailWithError(URLError(.fileDoesNotExist))
    }
    func webView(_ webView:WKWebView, stop task:WKURLSchemeTask) {}
    private func confirmClose() -> Bool {
        guard wordDirty else {return true}
        let alert=NSAlert()
        alert.messageText="原稿有未另存的修改"
        alert.informativeText="如需保存，请返回编辑并点「另存 Word」。"
        alert.addButton(withTitle:"返回编辑")
        alert.addButton(withTitle:"放弃修改并退出")
        if alert.runModal() == .alertSecondButtonReturn {wordDirty=false;return true}
        return false
    }
    func windowShouldClose(_ sender:NSWindow) -> Bool { confirmClose() }
    func applicationShouldTerminate(_ sender:NSApplication) -> NSApplication.TerminateReply {
        confirmClose() ? .terminateNow : .terminateCancel
    }
    func applicationDidBecomeActive(_ notification: Notification) { updates.activated() }
    func applicationWillTerminate(_ notification: Notification) { updates.applyOnExit() }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool { true }
    func webView(_ webView:WKWebView, decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping (WKNavigationActionPolicy)->Void) {
        decisionHandler(action.request.url?.resolvingSymlinksInPath() == page.resolvingSymlinksInPath() ? .allow : .cancel)
    }
    func webView(_ webView:WKWebView,runOpenPanelWith parameters:WKOpenPanelParameters,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping ([URL]?)->Void) {
        let panel=NSOpenPanel()
        panel.canChooseDirectories=false
        panel.allowsMultipleSelection=parameters.allowsMultipleSelection
        panel.beginSheetModal(for:window) { response in completionHandler(response == .OK ? panel.urls : nil) }
    }
    func webView(_ webView:WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping (Bool)->Void) {
        let alert=NSAlert()
        alert.messageText=message
        alert.addButton(withTitle:"继续")
        alert.addButton(withTitle:"取消")
        alert.beginSheetModal(for:window){ response in completionHandler(response == .alertFirstButtonReturn) }
    }
    // Capture each measured page once. Print pagination in a WKWebView can reflow fixed
    // controls and produce blank output. Use the existing A4 preview as the page boundary.
    private var exportingPDF=false
    private func printDocument(_ title:String) {
        guard !exportingPDF else {return}
        exportingPDF=true
        let panel=NSSavePanel()
        panel.nameFieldStringValue=String(title.prefix(70)).replacingOccurrences(of:"/",with:"-").replacingOccurrences(of:":",with:"-")+".pdf"
        panel.allowedContentTypes=[.pdf]
        panel.isExtensionHidden=false
        panel.beginSheetModal(for:window) { [weak self] response in
            guard let self=self else {return}
            if response == .OK, let target=panel.url { self.createPDF(target) }
            else { self.exportingPDF=false }
        }
    }
    private func finishPDF(_ ok:Bool) {
        web.evaluateJavaScript(ok ? "finishPDF(true)" : "finishPDF(false)",completionHandler:nil)
        exportingPDF=false
    }
    private func createPDF(_ target:URL) {
        web.callAsyncJavaScript("return await beginPDF(true)",arguments:[:],in:nil,in:.page){[weak self] result in
            guard let self=self else {return}
            guard case .success(let value)=result,let dims=value as? [Int],dims.count==3,dims[0]>0,
                  (dims[1]==595 && dims[2]==842) || (dims[1]==516 && dims[2]==647) || (dims[1]==842 && dims[2]==595) else {self.finishPDF(false);return}
            self.capturePage(0,count:dims[0],size:CGSize(width:dims[1],height:dims[2]),output:PDFDocument(),to:target)
        }
    }
    private func capturePage(_ index:Int,count:Int,size:CGSize,output:PDFDocument,to target:URL) {
        let config=WKPDFConfiguration()
        config.rect=CGRect(origin:CGPoint(x:0,y:CGFloat(index)*size.height),size:size)
        web.createPDF(configuration:config){[weak self] result in
            guard let self=self else{return}
            guard case .success(let data)=result,let doc=PDFDocument(data:data),doc.pageCount==1,let page=doc.page(at:0) else {
                self.finishPDF(false);return
            }
            output.insert(page,at:index)
            if index+1<count {self.capturePage(index+1,count:count,size:size,output:output,to:target);return}
            guard output.pageCount==count,let bytes=output.dataRepresentation(),PDFDocument(data:bytes)?.pageCount==count else {
                self.finishPDF(false);return
            }
            do {try bytes.write(to:target,options:.atomic);self.finishPDF(true)}
            catch {self.finishPDF(false);NSAlert(error:error).beginSheetModal(for:self.window,completionHandler:nil)}
        }
    }
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage) {
        guard message.frameInfo.isMainFrame,web.url?.resolvingSymlinksInPath()==page.resolvingSymlinksInPath() else { return }
#if compiler(>=6.2)
        if #available(macOS 26, *), message.name=="letterDesktop" {
            if let payload=message.body as? [String:Any] { (desktop as? MacWorkspace)?.receive(payload) }
            return
        }
#endif
        if message.name=="printDoc",let name=message.body as? String {
            printDocument(name)
            return
        }
        if message.name=="wordDirty" {
            wordDirty=message.body as? Bool ?? false
            window.isDocumentEdited=wordDirty
            return
        }
        guard message.name=="saveFile",
              let args=message.body as? [String:String],let name=args["name"],let raw=args["data"],
              (name.hasSuffix(".docx") || name.hasSuffix(".json")),name==(name as NSString).lastPathComponent,
              let data=Data(base64Encoded:raw) else { return }
        let request=Int(args["request"] ?? "")
        func completed(_ saved:Bool) {
            if let id=request {
                web.evaluateJavaScript("wordSession.saved('\(id)',\(saved))",completionHandler:nil)
            }
        }
        let panel=NSSavePanel()
        panel.nameFieldStringValue=name
        panel.canCreateDirectories=true
        panel.isExtensionHidden=false
        panel.beginSheetModal(for:window) { [weak self] response in
            guard let self=self else{return}
            guard response == .OK,let url=panel.url else {
                completed(false)
                self.web.evaluateJavaScript("notify('已取消保存')", completionHandler:nil);return
            }
            do {
                try data.write(to:url,options:.atomic)
                completed(true)
                self.web.evaluateJavaScript("notify('文件已保存')",completionHandler:nil)
            } catch {
                completed(false)
                NSAlert(error:error).beginSheetModal(for:self.window,completionHandler:nil)
            }
        }
    }
}
@main
struct Launcher {
    @MainActor static func main() {
        let app=NSApplication.shared
        let handler=LetterApp()
        app.setActivationPolicy(.regular)
        app.delegate=handler
        withExtendedLifetime(handler) { app.run() }
    }
}
