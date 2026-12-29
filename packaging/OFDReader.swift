import Cocoa
import WebKit
import UniformTypeIdentifiers

@MainActor
final class OfflineOFDReader: NSObject, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate {
    private var window:NSWindow?
    private var page:URL?
    private var loading:WKNavigation?
    private weak var picker:NSOpenPanel?
    private static let maxBytes=32*1024*1024
    private static let chunkBytes=192*1024
    var diagnostic: ((StaticString)->Void)?
    var didOpenLocal: ((URL)->Void)?

    // Exactly one open owns the window. A picker URL stays on the native side,
    // and may be registered only if that selection produces a first page.
    private struct Opening {
        let token:UUID
        let local:URL?
        var bytes:Data?
        let reply:CheckedContinuation<Bool,Never>?
        let timeout:Task<Void,Never>
    }
    private var pending:Opening?
    private func begin(_ token:UUID,local:URL?=nil,bytes:Data?=nil,reply:CheckedContinuation<Bool,Never>?=nil) {
        finishProbe("cancel")
        let timeout=Task { @MainActor [weak self] in
            do {try await Task.sleep(nanoseconds:90_000_000_000)} catch {return}
            self?.abandon(token,"timeout")
        }
        pending=Opening(token:token,local:local,bytes:bytes,reply:reply,timeout:timeout)
        diagnostic?("start")
    }
    private func finishProbe(_ result:StaticString,opened:Bool=false) {
        guard let request=pending else {return}
        pending=nil
        request.timeout.cancel()
        diagnostic?(result)
        if opened,let url=request.local {didOpenLocal?(url)}
        request.reply?.resume(returning:opened)
    }
    private func abandon(_ token:UUID,_ reason:StaticString) {
        guard pending?.token==token else {return}
        let approved=pending?.reply != nil
        finishProbe(reason)
        // A cancelled transfer must not retain its buffer or display late.
        if approved && pending==nil {window?.close()}
    }
    // A single observer in the isolated client world sees only fixed
    // first-page outcomes. No script handler or editor API in the reader.
    private func watch(_ web:WKWebView,token:UUID) {
        guard pending?.token==token else {return}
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
                guard let self,token==self.pending?.token else {return}
                guard let web,self.window?.contentView===web,web.url?.standardizedFileURL==self.page,
                      case let .success(raw)=result,let code=raw as? Int else {
                    self.abandon(token,"unavailable");return
                }
                let labels:[StaticString]=["ok","review","read","invalid","decode","render","timeout"]
                guard labels.indices.contains(code) else {self.abandon(token,"unavailable");return}
                if code==6 {self.abandon(token,"timeout");return}
                // Both outcomes follow a completed paint. Keep the review
                // warning distinct from an unqualified "ok" in diagnostics.
                self.finishProbe(labels[code],opened:code==0 || code==1)
            }
    }

    // Only fixed script and typed arguments cross into WebKit. The transport
    // is private to the isolated world. The existing input change handler
    // still owns preflight, parsing, all resource limits and rendering.
    private static let transfer="""
        const input=document.getElementById('file'),limit=32*1024*1024;
        if(!input||input.type!=='file'||!Number.isSafeInteger(total)||total<1||total>limit||
           !Number.isSafeInteger(offset)||offset<0||offset>=total||
           typeof chunk!=='string'||!chunk.length||chunk.length>262144)return -1;
        if(offset===0){
         if(input.disabled||globalThis.letterOFDTransfer)return -1;
         delete input.dataset.readResult;
         input.disabled=true;
         globalThis.letterOFDTransfer={ticket,bytes:new Uint8Array(total),offset:0};
        }
        const state=globalThis.letterOFDTransfer;
        if(!state||state.ticket!==ticket||state.bytes.length!==total||state.offset!==offset)return -1;
        const block=atob(chunk),end=offset+block.length;
        if(!block.length||end>total)return -1;
        for(let i=0;i<block.length;i++)state.bytes[offset+i]=block.charCodeAt(i);
        state.offset=end;
        if(end===total){
         delete globalThis.letterOFDTransfer;
         const selection=new DataTransfer();
         selection.items.add(new File([state.bytes],'document.ofd',{type:'application/ofd'}));
         state.bytes.fill(0);
         input.files=selection.files;
         if(input.files.length!==1||input.files[0].size!==total)return -1;
         input.disabled=false;
         input.dispatchEvent(new Event('change',{bubbles:true}));
         input.value='';
        }
        return end;
        """
    private func send(_ web:WKWebView,token:UUID,offset:Int) {
        guard let request=pending,request.token==token else {return}
        guard let bytes=request.bytes,window?.contentView===web,web.url?.standardizedFileURL==page,
              offset>=0,offset<bytes.count else {abandon(token,"unavailable");return}
        let total=bytes.count,end=min(total,offset+Self.chunkBytes)
        let chunk=bytes[(bytes.startIndex+offset)..<(bytes.startIndex+end)].base64EncodedString()
        web.callAsyncJavaScript(Self.transfer,arguments:["ticket":token.uuidString,"total":total,"offset":offset,"chunk":chunk],
                                in:nil,in:.defaultClient) { [weak self,weak web] result in
            guard let self,self.pending?.token==token else {return}
            guard let web,self.window?.contentView===web,web.url?.standardizedFileURL==self.page,
                  case let .success(raw)=result,raw as? Int==end else {
                self.abandon(token,"unavailable");return
            }
            if end<total {self.send(web,token:token,offset:end);return}
            self.pending?.bytes=nil
            self.watch(web,token:token)
        }
    }

    // Called only after the document center verifies the local file identity.
    // Never accept a path, a URL or an arbitrary filename from the sender.
    @MainActor func presentApproved(_ bytes:Data) async -> Bool {
        guard !Task.isCancelled,!bytes.isEmpty,bytes.count<=Self.maxBytes else {return false}
        let token=UUID()
        let opened=await withTaskCancellationHandler(operation:{
            await withCheckedContinuation { (reply:CheckedContinuation<Bool,Never>) in
                guard !Task.isCancelled else {reply.resume(returning:false);return}
                begin(token,bytes:bytes,reply:reply)
                if !loadReader(){finishProbe("resource")}
            }
        },onCancel:{[weak self] in
            Task { @MainActor [weak self] in self?.abandon(token,"cancel") }
        })
        return opened && !Task.isCancelled
    }
    func show() {
        if let window {window.makeKeyAndOrderFront(nil);return}
        guard loadReader() else {
            diagnostic?("start");diagnostic?("resource")
            let alert=NSAlert();alert.messageText="本地 OFD 阅读器资源缺失";alert.runModal();return
        }
    }
    private func detach() {
        let panel=picker
        picker=nil;panel?.cancel(nil)
        loading=nil
        if let web=window?.contentView as? WKWebView {
            web.navigationDelegate=nil;web.uiDelegate=nil;web.stopLoading()
        }
        window?.contentView=nil;page=nil
    }
    private func loadReader()->Bool {
        guard let page=Bundle.main.url(forResource:"OFDReader",withExtension:"html") else {return false}
        // Keep the window and its placement, but give each approved transfer
        // a fresh ephemeral view. A previous page cannot satisfy its observer.
        detach()
        self.page=page.standardizedFileURL
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.preferences.javaScriptCanOpenWindowsAutomatically=false
        let web=WKWebView(frame:.zero,configuration:config)
        web.navigationDelegate=self
        web.uiDelegate=self
        let w:NSWindow
        if let window {w=window}
        else {
            w=NSWindow(contentRect:NSRect(x:0,y:0,width:1000,height:760),
                       styleMask:[.titled,.closable,.resizable,.miniaturizable],backing:.buffered,defer:false)
            w.title="OFD 本地阅读器（实验版）"
            w.isReleasedWhenClosed=false
            w.delegate=self
            w.center()
            self.window=w
        }
        w.contentView=web
        w.makeKeyAndOrderFront(nil)
        loading=web.loadFileURL(page,allowingReadAccessTo:page)
        guard loading != nil else {finishProbe("resource");w.close();return false}
        return true
    }
    func windowWillClose(_ notification:Notification) {
        guard let closing=notification.object as? NSWindow,closing===window else {return}
        finishProbe("cancel")
        detach();window=nil
    }
    func webView(_ webView:WKWebView,didStartProvisionalNavigation navigation:WKNavigation!) {
        guard webView===window?.contentView,let request=pending,navigation !== loading else {return}
        abandon(request.token,"cancel")
    }
    func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!) {
        guard webView===window?.contentView,let loading,loading===navigation else {return}
        self.loading=nil
        guard let request=pending,request.bytes != nil else {return}
        guard webView.url?.standardizedFileURL==page else {abandon(request.token,"unavailable");return}
        send(webView,token:request.token,offset:0)
    }
    private func failed(_ web:WKWebView) {
        guard web===window?.contentView,let request=pending else {return}
        abandon(request.token,"unavailable")
    }
    func webView(_ webView:WKWebView,didFail navigation:WKNavigation!,withError error:Error){failed(webView)}
    func webView(_ webView:WKWebView,didFailProvisionalNavigation navigation:WKNavigation!,withError error:Error){failed(webView)}
    func webViewWebContentProcessDidTerminate(_ webView:WKWebView){failed(webView)}
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,
                 decisionHandler:@escaping @MainActor (WKNavigationActionPolicy)->Void) {
        let local=action.request.url?.standardizedFileURL
        decisionHandler(webView===window?.contentView && action.targetFrame?.isMainFrame==true &&
                        page != nil && local==page ? .allow : .cancel)
    }
    func webView(_ webView:WKWebView,runOpenPanelWith parameters:WKOpenPanelParameters,
                 initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping @MainActor ([URL]?)->Void) {
        guard let window,webView===window.contentView,frame.isMainFrame,webView.url?.standardizedFileURL==page,
              picker==nil,pending?.bytes==nil,let ofd=UTType(filenameExtension:"ofd") else {completionHandler(nil);return}
        finishProbe("cancel")
        let panel=NSOpenPanel()
        picker=panel
        panel.canChooseDirectories=false
        panel.canChooseFiles=true
        panel.allowsMultipleSelection=false
        panel.allowedContentTypes=[ofd];panel.allowsOtherFileTypes=false
        panel.beginSheetModal(for:window){[weak self,weak webView] result in
            guard let self,let webView,self.picker===panel,webView===self.window?.contentView,
                  webView.url?.standardizedFileURL==self.page else {completionHandler(nil);return}
            self.picker=nil
            guard result == .OK,let url=panel.url,url.isFileURL,url.pathExtension.lowercased()=="ofd" else {self.diagnostic?("picker");completionHandler(nil);return}
            let token=UUID()
            self.begin(token,local:url)
            self.watch(webView,token:token)
            completionHandler([url])
        }
    }
    func webView(_ webView:WKWebView,createWebViewWith configuration:WKWebViewConfiguration,
                 for navigationAction:WKNavigationAction,windowFeatures:WKWindowFeatures)->WKWebView? {nil}
}
