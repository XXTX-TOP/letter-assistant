import Cocoa
import WebKit

@MainActor
final class LetterApp: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler, WKURLSchemeHandler {
    var window: NSWindow!
    var web: WKWebView!
    let page = Bundle.main.url(forResource:"LetterAssistant",withExtension:"html")!
    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu()
        let first = NSMenuItem()
        menu.addItem(first)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "关于工作联系函助手", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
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
        web=WKWebView(frame:.zero,configuration:config)
        web.uiDelegate=self
        web.navigationDelegate=self
        let screen=NSScreen.main?.visibleFrame.size ?? NSSize(width:1280,height:800)
        let rect=NSRect(x:0,y:0,width:min(1460,screen.width*0.95),height:min(1010,screen.height*0.91))
        window=NSWindow(contentRect:rect,styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        window.title="工作联系函助手"
        window.minSize=NSSize(width:860,height:590)
        window.contentView=web
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
        web.loadFileURL(page,allowingReadAccessTo:page)
    }
    // Only these local resources are exposed. Never interpret the request as a file path.
    func webView(_ webView:WKWebView, start task:WKURLSchemeTask) {
        guard let url=task.request.url else {task.didFailWithError(URLError(.badURL));return}
        let resources="/Applications/Microsoft Word.app/Contents/Resources/DFonts/"
        let paths:[String],limit:Int
        switch url.absoluteString {
        case "letterfont://local/Fang", "letterfont://local/Song":
            let face = url.path == "/Fang" ? "Fang" : "Song"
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
            let headers=["Access-Control-Allow-Origin":"null","Content-Type":"application/octet-stream","Cache-Control":"no-store"]
            task.didReceive(HTTPURLResponse(url:url,statusCode:200,httpVersion:nil,headerFields:headers)!)
            task.didReceive(data)
            task.didFinish()
            return
        }
        task.didFailWithError(URLError(.fileDoesNotExist))
    }
    func webView(_ webView:WKWebView, stop task:WKURLSchemeTask) {}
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
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.name=="saveFile",
              web.url?.resolvingSymlinksInPath()==page.resolvingSymlinksInPath(),
              let args=message.body as? [String:String],let name=args["name"],let raw=args["data"],
              (name.hasSuffix(".docx") || name.hasSuffix(".json")),name==(name as NSString).lastPathComponent,
              let data=Data(base64Encoded:raw) else { return }
        let panel=NSSavePanel()
        panel.nameFieldStringValue=name
        panel.canCreateDirectories=true
        panel.isExtensionHidden=false
        panel.beginSheetModal(for:window) { [weak self] response in
            guard let self=self else{return}
            guard response == .OK,let url=panel.url else {
                self.web.evaluateJavaScript("notify('已取消保存')", completionHandler:nil);return
            }
            do {
                try data.write(to:url,options:.atomic)
                self.web.evaluateJavaScript("notify('文件已保存')",completionHandler:nil)
            } catch {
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
