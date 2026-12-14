import Cocoa
import PDFKit
import UniformTypeIdentifiers
import CryptoKit
import WebKit

@MainActor
final class LetterApp: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler, NSWindowDelegate {
    var window: NSWindow!
    var web: WKWebView!
    var wordDirty=false
#if compiler(>=6.2)
    private var desktop: AnyObject?
#endif
    private let updates = UpdateMenu()
    private lazy var peers = NativePeer(page)
    private lazy var vault = NativeVault(page)
    private lazy var transfers = NativeFiles(page)
    let page = Bundle.main.url(forResource:"LetterAssistant",withExtension:"html")!
    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu()
        let first = NSMenuItem()
        menu.addItem(first)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "关于工作联系函助手", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        let preview=Bundle.main.bundleIdentifier=="com.xxtx.letter-assistant.preview"
        if !preview {updates.add(to: appMenu)}
        appMenu.addItem(withTitle: "退出工作联系函助手", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        first.submenu = appMenu
        let edit = NSMenu(title:"编辑")
        for (label,action,key) in [("撤销","undo:","z"),("重做","redo:","Z"),("剪切","cut:","x"),("复制","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")] {
            edit.addItem(withTitle:label,action:Selector(action),keyEquivalent:key)
        }
        let editItem = NSMenuItem();menu.addItem(editItem);editItem.submenu=edit
        NSApp.mainMenu = menu
        let config = WKWebViewConfiguration()
        let media=NativeMedia(page)
        config.setURLSchemeHandler(media,forURLScheme:"letterfont")
        config.userContentController.addScriptMessageHandler(media,contentWorld:.page,name:"photoThumbnail")
        config.userContentController.add(self,name:"saveFile")
        config.setURLSchemeHandler(transfers,forURLScheme:"letterfile")
        config.userContentController.addScriptMessageHandler(transfers,contentWorld:.page,name:"fileStream")
        config.userContentController.addScriptMessageHandler(vault,contentWorld:.page,name:"letterVault")
        if #available(macOS 12,*) {
            config.userContentController.addScriptMessageHandler(peers,contentWorld:.page,name:"letterPeer")
        }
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
        window.title=preview ? "工作联系函助手 · 预览版" : "工作联系函助手"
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
        let help=NSMenu(title:"帮助")
        let helpEntry=NSMenuItem()
        menu.addItem(helpEntry)
        helpEntry.submenu=help
        let manual=help.addItem(withTitle:"使用手册",action:#selector(showGuide(_:)),keyEquivalent:"/")
        manual.identifier = .init("guideButton")
        manual.keyEquivalentModifierMask=[.command,.shift]
        manual.target=self
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
        web.loadFileURL(page,allowingReadAccessTo:page)
    }
    @objc private func showGuide(_ sender: Any?) {
        window.makeFirstResponder(web)
        web.evaluateJavaScript("letterGuide.show()",completionHandler:nil)
    }
    private func confirmClose() -> Bool {
        if peers.running {
            let prompt=NSAlert()
            prompt.messageText="退出同网协作？"
            prompt.informativeText="本次共享将中断。若仍有未同步的修改，请先返回编辑器核对状态并保存草稿。"
            prompt.addButton(withTitle:"返回文稿")
            prompt.addButton(withTitle:"结束协作并退出")
            guard prompt.runModal() == .alertSecondButtonReturn else{return false}
            // Only applicationWillTerminate should end the session. A later
            // unsaved-Word prompt can still send the user back to the editor.
        }
        guard wordDirty else {return true}
        let alert=NSAlert()
        alert.messageText="原稿有未另存的修改"
        alert.informativeText="如需保存，请返回编辑并点「另存 Word」。"
        alert.addButton(withTitle:"返回编辑")
        alert.addButton(withTitle:"放弃修改并退出")
        if alert.runModal() == .alertSecondButtonReturn {wordDirty=false;return true}
        return false
    }
    private var closeCheck: UUID?
    private var approvedClose=false
    private var closeTimeout: Timer?
    func windowShouldClose(_ sender:NSWindow) -> Bool {
        if approvedClose {return true}
        if closeCheck == nil {DispatchQueue.main.async {NSApp.terminate(nil)}}
        return false
    }
    func applicationShouldTerminate(_ sender:NSApplication) -> NSApplication.TerminateReply {
        if approvedClose {return .terminateNow}
        if closeCheck != nil {return .terminateLater}
        guard let web,web.url != nil else {return confirmClose() ? .terminateNow : .terminateCancel}
        let token=UUID()
        closeCheck=token
        // terminateLater runs a modal event loop. Its timeout cannot depend
        // on a normal-mode timer or a reply from a stalled WebContent process.
        let timer=Timer(timeInterval:12,target:self,selector:#selector(quitTimedOut(_:)),userInfo:token,repeats:false)
        closeTimeout=timer
        RunLoop.main.add(timer,forMode:.modalPanel)
        RunLoop.main.add(timer,forMode:.default)
        web.callAsyncJavaScript("return await window.letterFinishWrites()",arguments:[:],in:nil,in:.page) { [weak self] result in
            guard let self,self.closeCheck == token else {return}
            let message=(try? result.get() as? String) ?? "未能确认最后一次保存。请返回文稿检查。"
            self.completeClose(message)
        }
        return .terminateLater
    }
    @objc private func quitTimedOut(_ timer:Timer) {
        guard let token=timer.userInfo as? UUID,closeCheck==token else {return}
        completeClose("等候保存超过十二秒。当前文稿可能尚未写入，请返回编辑检查。")
    }
    private func completeClose(_ message:String) {
        closeTimeout?.invalidate();closeTimeout=nil
        closeCheck=nil
        var allowed=message.isEmpty
        if !allowed {
            let prompt=NSAlert()
            prompt.messageText="退出可能丢失未完成的内容"
            prompt.informativeText=message
            prompt.addButton(withTitle:"返回编辑")
            prompt.addButton(withTitle:"仍然退出")
            allowed=prompt.runModal() == .alertSecondButtonReturn
        }
        approvedClose=allowed && confirmClose()
        NSApp.reply(toApplicationShouldTerminate:approvedClose)
    }
    func applicationDidBecomeActive(_ notification: Notification) { updates.activated() }
    func applicationWillTerminate(_ notification: Notification) { peers.finish();vault.stopWatching();updates.applyOnExit() }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {peers.finish();vault.suspendTransfer()}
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
            else {
                self.web.evaluateJavaScript("filing.finishPDF(false)",completionHandler:nil)
                self.exportingPDF=false
            }
        }
    }
    private func finishPDF(_ ok:Bool) {
        if !ok {web.evaluateJavaScript("filing.finishPDF(false)",completionHandler:nil)}
        web.evaluateJavaScript(ok ? "finishPDF(true)" : "finishPDF(false)",completionHandler:nil)
        exportingPDF=false
    }
    private func createPDF(_ target:URL) {
        let before:String
        do {before=try NativeWriter.identity(target)}
        catch {finishPDF(false);NSAlert(error:error).beginSheetModal(for:window,completionHandler:nil);return}
        web.callAsyncJavaScript("return await beginPDF(true)",arguments:[:],in:nil,in:.page){[weak self] result in
            guard let self=self else {return}
            guard case .success(let value)=result,let dims=value as? [Int],dims.count==3,dims[0]>0,
                  (dims[1]==595 && dims[2]==842) || (dims[1]==516 && dims[2]==647) || (dims[1]==842 && dims[2]==595) else {self.finishPDF(false);return}
            self.capturePage(0,count:dims[0],size:CGSize(width:dims[1],height:dims[2]),output:PDFDocument(),to:target,expecting:before)
        }
    }
    private func capturePage(_ index:Int,count:Int,size:CGSize,output:PDFDocument,to target:URL,expecting:String) {
        let config=WKPDFConfiguration()
        config.rect=CGRect(origin:CGPoint(x:0,y:CGFloat(index)*size.height),size:size)
        web.createPDF(configuration:config){[weak self] result in
            guard let self=self else{return}
            guard case .success(let data)=result,let doc=PDFDocument(data:data),doc.pageCount==1,let page=doc.page(at:0) else {
                self.finishPDF(false);return
            }
            output.insert(page,at:index)
            if index+1<count {self.capturePage(index+1,count:count,size:size,output:output,to:target,expecting:expecting);return}
            guard output.pageCount==count,let bytes=output.dataRepresentation(),PDFDocument(data:bytes)?.pageCount==count else {
                self.finishPDF(false);return
            }
            Task {
                do {
                    let sha=try await NativeWriter().save(target,bytes:bytes,expecting:expecting)
                    await self.archivePDF(bytes,name:target.lastPathComponent,sha:sha)
                    self.finishPDF(true)
                } catch {self.finishPDF(false);NSAlert(error:error).beginSheetModal(for:self.window,completionHandler:nil)}
            }
        }
    }
    private func archivePDF(_ bytes:Data,name:String,sha:String)async {
        // Only confirmed saves enter the ledger. Keep the document in print
        // state until every chunk has been accepted.
        func transfer(_ text:String,_ args:[String:Any])async->Bool {
            await withCheckedContinuation { continuation in
                web.callAsyncJavaScript(text,arguments:args,in:nil,in:.page) { result in
                    if case .success(let answer)=result,answer as? Bool == true {continuation.resume(returning:true)}
                    else {continuation.resume(returning:false)}
                }
            }
        }
        let token=transfers.offer(bytes)
        defer {transfers.release(token)}
        if await transfer("return await filing.receivePDF(token,name,length,sha)",
                          ["token":token,"name":name,"length":bytes.count,"sha":sha]) {return}
        transfers.release(token)
        var valid=true
        for (index,offset) in stride(from:0,to:bytes.count,by:NativeWriter.maxChunk).enumerated() {
            let limit=min(offset+NativeWriter.maxChunk,bytes.count)
            let raw=bytes[offset..<limit].base64EncodedString()
            if !(await transfer("return filing.pdfData(data,index)===length",["data":raw,"index":index,"length":limit-offset])) {
                valid=false;break
            }
        }
        _=await transfer("filing.finishPDF(true,name,count,sha);return true",["name":name,"count":valid ? bytes.count:0,"sha":sha])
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
              (name.hasSuffix(".docx") || name.hasSuffix(".dotx") || name.hasSuffix(".json")),name==(name as NSString).lastPathComponent,
              let data=Data(base64Encoded:raw) else { return }
        let request=Int(args["request"] ?? "")
        func completed(_ saved:Bool) {
            if let id=request {
                web.evaluateJavaScript("wordSession.saved('\(id)',\(saved))",completionHandler:nil)
            }
        }
        let panel=NSSavePanel()
        NativeSaveName(name).begin(panel,for:window) { [weak self] destination in
            guard let self=self else{return}
            guard let url=destination else {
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
