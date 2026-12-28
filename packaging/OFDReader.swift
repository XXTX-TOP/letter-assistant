import Cocoa
import WebKit

@MainActor
final class OfflineOFDReader: NSObject, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate {
    private var window:NSWindow?
    private var page:URL?
    func show() {
        if let window {window.makeKeyAndOrderFront(nil);return}
        guard let page=Bundle.main.url(forResource:"OFDReader",withExtension:"html") else {
            let alert=NSAlert();alert.messageText="本地 OFD 阅读器资源缺失";alert.runModal();return
        }
        self.page=page.standardizedFileURL
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.preferences.javaScriptCanOpenWindowsAutomatically=false
        let web=WKWebView(frame:.zero,configuration:config)
        web.navigationDelegate=self
        web.uiDelegate=self
        let w=NSWindow(contentRect:NSRect(x:0,y:0,width:1000,height:760),
                       styleMask:[.titled,.closable,.resizable,.miniaturizable],backing:.buffered,defer:false)
        w.title="OFD 本地阅读器（实验版）"
        w.isReleasedWhenClosed=false
        w.delegate=self
        w.contentView=web
        w.center()
        self.window=w
        w.makeKeyAndOrderFront(nil)
        web.loadFileURL(page,allowingReadAccessTo:page)
    }
    func windowWillClose(_ notification:Notification) {
        window?.contentView=nil;window=nil;page=nil
    }
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,
                 decisionHandler:@escaping(WKNavigationActionPolicy)->Void) {
        let local=action.request.url?.standardizedFileURL
        decisionHandler(action.targetFrame?.isMainFrame==true && local==page ? .allow : .cancel)
    }
    func webView(_ webView:WKWebView,runOpenPanelWith parameters:WKOpenPanelParameters,
                 initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping([URL]?)->Void) {
        guard let window,frame.isMainFrame,webView.url?.standardizedFileURL==page else {completionHandler(nil);return}
        let panel=NSOpenPanel()
        panel.canChooseDirectories=false
        panel.canChooseFiles=true
        panel.allowsMultipleSelection=false
        panel.allowedFileTypes=["ofd"]
        panel.beginSheetModal(for:window){result in completionHandler(result == .OK ? panel.urls : nil)}
    }
    func webView(_ webView:WKWebView,createWebViewWith configuration:WKWebViewConfiguration,
                 for navigationAction:WKNavigationAction,windowFeatures:WKWindowFeatures)->WKWebView? {nil}
}
