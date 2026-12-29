import Cocoa
import WebKit

@MainActor
final class OfflineOFDReader: NSObject, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate {
    private var window:NSWindow?
    private var page:URL?
    // A single observer in the isolated client world sees only fixed
    // first-page outcomes. No script handler or editor API in the reader.
    private var ticket:UUID?
    var diagnostic: ((StaticString)->Void)?
    private func finishProbe(_ result:StaticString) {
        guard ticket != nil else {return}
        ticket=nil
        diagnostic?(result)
    }
    private func watch(_ web:WKWebView) {
        guard diagnostic != nil else {return}
        finishProbe("cancel")
        let token=UUID()
        ticket=token
        diagnostic?("start")
        web.callAsyncJavaScript("""
            const el=document.getElementById('file');
            if(!el)return -1;
            return await new Promise(resolve=>{
             const finish=n=>{clearTimeout(timer);observer.disconnect();resolve(n)};
             const read=()=>{
              const n=['ok','review','read','invalid','decode','render'].indexOf(el.dataset.readResult);
              if(n!==-1)finish(n);
             };
             const observer=new MutationObserver(read),timer=setTimeout(()=>finish(6),90000);
             observer.observe(el,{attributes:true,attributeFilter:['data-read-result']});read();
            });
            """,arguments:[:],in:nil,in:.defaultClient) { [weak self,weak web] result in
                guard let self,token==self.ticket else {return}
                guard let web,self.window?.contentView===web,web.url?.standardizedFileURL==self.page,
                      case let .success(raw)=result,let code=raw as? Int else {
                    self.finishProbe("unavailable");return
                }
                let labels:[StaticString]=["ok","review","read","invalid","decode","render","timeout"]
                self.finishProbe(labels.indices.contains(code) ? labels[code]:"unavailable")
            }
    }
    func show() {
        if let window {window.makeKeyAndOrderFront(nil);return}
        guard let page=Bundle.main.url(forResource:"OFDReader",withExtension:"html") else {
            diagnostic?("start");diagnostic?("resource")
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
        finishProbe("cancel")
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
        panel.beginSheetModal(for:window){[weak self,weak webView] result in
            guard let self,let webView,webView===self.window?.contentView,
                  webView.url?.standardizedFileURL==self.page else {completionHandler(nil);return}
            guard result == .OK else {self.diagnostic?("picker");completionHandler(nil);return}
            self.watch(webView)
            completionHandler(panel.urls)
        }
    }
    func webView(_ webView:WKWebView,createWebViewWith configuration:WKWebViewConfiguration,
                 for navigationAction:WKNavigationAction,windowFeatures:WKWindowFeatures)->WKWebView? {nil}
}
