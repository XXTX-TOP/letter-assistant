/*ENGINE*/
private func hashBytes(_ b:Data)->String { SHA256.hash(data:b).map {String(format:"%02x",$0)}.joined() }
private enum ProbeFailure:Error {case scene,source,initializing,preflight,transfer,artifact,format}
private func pinned(_ f:URL,_ digest:String)throws->Data {
    guard f.standardizedFileURL.path==f.resolvingSymlinksInPath().path else {throw ProbeFailure.source}
    let bytes=try Data(contentsOf:f)
    guard hashBytes(bytes)==digest else {throw ProbeFailure.source}
    return bytes
}

@MainActor
private final class Probe:NSObject,WKURLSchemeHandler,WKNavigationDelegate,WKScriptMessageHandler {
    private let cwd=URL(fileURLWithPath:FileManager.default.currentDirectoryPath,isDirectory:true).standardizedFileURL
    private var html:URL { cwd.appendingPathComponent("src611/dist/macos/LetterAssistant.html") }
    private var web:WKWebView!
    private var initialized=false
    private var stopped=false
    private var signals=0
    private var unexpected=0
    private var fontRequests:[String]=[]
    private var assets:[String:Data]=[:]
    private var originalPages:[Data]=[]
    /*METHODS*/
    func userContentController(_ controller:WKUserContentController,didReceive msg:WKScriptMessage) {
        if msg.name=="printDoc",msg.frameInfo.isMainFrame,msg.frameInfo.request.url?.path==html.path {
            signals+=1
        } else {unexpected+=1}
    }
    func webView(_ v:WKWebView,decidePolicyFor nav:WKNavigationAction,decisionHandler:@escaping (WKNavigationActionPolicy)->Void) {
        if let u=nav.request.url,u.isFileURL,u.standardizedFileURL.path==html.path {decisionHandler(.allow)}
        else {unexpected+=1;decisionHandler(.cancel)}
    }
    func webView(_ v:WKWebView,didFinish nav:WKNavigation!){ initialized=true }
    func webView(_ v:WKWebView,didFail nav:WKNavigation!,withError error:Error){stopped=true}
    func webView(_ v:WKWebView,didFailProvisionalNavigation nav:WKNavigation!,withError error:Error){stopped=true}
    func webViewWebContentProcessDidTerminate(_ webView:WKWebView){stopped=true}
    func webView(_ webView:WKWebView,start task:WKURLSchemeTask) {
        guard let url=task.request.url,let data=assets[url.absoluteString] else {
            unexpected+=1;task.didFailWithError(URLError(.unsupportedURL));return
        }
        fontRequests.append(url.lastPathComponent)
        let headers=["Access-Control-Allow-Origin":"null","Content-Type":"application/octet-stream","Cache-Control":"no-store"]
        task.didReceive(HTTPURLResponse(url:url,statusCode:200,httpVersion:nil,headerFields:headers)!)
        task.didReceive(data);task.didFinish()
    }
    func webView(_ webView:WKWebView,stop task:WKURLSchemeTask){}
    private func isolated()throws {
        guard NSApp.activationPolicy() == .prohibited,web?.window == nil,NSApp.windows.filter({$0.isVisible}).isEmpty else {throw ProbeFailure.scene}
    }
    private func inspect(_ d:Data)throws->[String:Any] {
        guard let pdf=PDFDocument(data:d),pdf.pageCount==1,let p=pdf.page(at:0),let s=p.string else {throw ProbeFailure.artifact}
        let box=p.bounds(for:.mediaBox)
        var found=[String:[[Double]]]()
        for term in ["工","⼯","工作联系函","⼯作联系函","心","⼼","合成服务中心","合成服务中⼼","合成正文核对。设备平台维护。住户门窗。","合成正⽂核对。设备平台维护。住⼾⻔窗。","户","⼾","门","⻔","文","⽂"] {
            let matches=pdf.findString(term,withOptions:[])
            found[term]=matches.map { sel in
                let b=sel.bounds(for:p)
                return [Double(b.minX),Double(b.minY),Double(b.width),Double(b.height)]
            }
        }
        return ["sha256":hashBytes(d),"bytes":d.count,"pageCount":pdf.pageCount,"box":[Double(box.width),Double(box.height)],
                "string":s,"matchBoundsPDFKit":found]
    }
    func run()async throws {
        try isolated()
        let output=cwd.appendingPathComponent("tmp/pdfs",isDirectory:true)
        let target=output.appendingPathComponent("written.pdf")
        guard output.path==output.resolvingSymlinksInPath().path,try NativeWriter.identity(target)=="new" else {throw ProbeFailure.artifact}
        _=try pinned(html,"da24216c24ec820e08579573f74b8ad5d74c68d4a19637c9f57b0f3c9e203c72")
        let draft=try pinned(cwd.appendingPathComponent("inputs/example-1.json"),"32e5b262fd5b5655269a23c3564b4a11f0e4bd161eb57596788f00684fc1c227")
        assets["letterfont://local/LetterFang"]=try pinned(cwd.appendingPathComponent("src611/fonts/LetterFang.ttf"),"f65fc45e6ac03f1bb846f5b11ddb2c6b5c5d4f3ccbeefe9e60eef11c5b58d39e")
        assets["letterfont://local/Song"]=try pinned(cwd.appendingPathComponent("src611/fonts/Song.ttf"),"bcbe047f44c0b3bce2a129e4f515072e1e91e563d3a84e3c6b208a1ac54beaef")
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.preferences.javaScriptCanOpenWindowsAutomatically=false
        if #available(macOS 14.0,*) {config.preferences.inactiveSchedulingPolicy = .none}
        config.setURLSchemeHandler(self,forURLScheme:"letterfont")
        config.userContentController.add(self,name:"printDoc")
        let setup="""
        (()=>{
          const original=window.FontFace;
          window.FontFace=class extends original{
            constructor(name,src,opt) {
              if(typeof src==='string' && /local\\(/i.test(src))throw new DOMException('Synthetic blocked local font','NotAllowedError');
              super(name,src,opt);
            }
          };
          window.__answerLog=[];
          window.__blockedUI=0;
          window.confirm=text=>{
            const allow=/本机未能加载/.test(text)&&/预览将使用备用字体/.test(text)&&/继续导出吗？$/.test(text);
            window.__answerLog.push({allow,reason:allow?'synthetic fallback':'unexpected'});
            return allow;
          };
          window.print=window.alert=window.open=window.prompt=()=>{window.__blockedUI++;throw Error('disabled')};
        })();
        """
        config.userContentController.addUserScript(WKUserScript(source:setup,injectionTime:.atDocumentStart,forMainFrameOnly:true))
        web=WKWebView(frame:NSRect(x:0,y:0,width:1450,height:980),configuration:config)
        web.navigationDelegate=self
        web.loadFileURL(html,allowingReadAccessTo:html)
        for _ in 0..<200 where !initialized && !stopped {try await Task.sleep(nanoseconds:50_000_000)}
        guard initialized,!stopped else {throw ProbeFailure.initializing}
        try isolated()
        let start="""
        await songReady;
        const d=validDraft(sample);
        restore(d);
        await Promise.all([document.fonts.load('14px "Letter Song"','工作联系函'),document.fonts.load('14px "Letter Fang"','工作联系函')]);
        await document.fonts.ready;
        render('',model());
        await $('printPdf').onclick();
        return JSON.stringify({
          sameBody:$('body').value===d.body,hasTitle:$('sheets').textContent.includes('工作联系函'),
          orgInDOM:$('sheets').textContent.split(d.org).length-1,bodyInDOM:$('sheets').textContent.includes(d.body),
          confirmations:window.__answerLog,blocked:window.__blockedUI,printing:filing.printing,sheets:$('sheets').children.length,
          flags:document.body.className,delay:filing.printChanged
        });
        """
        let text:String=try await webPDF { reply in
            web.callAsyncJavaScript(start,arguments:["sample":String(decoding:draft,as:UTF8.self)],in:nil,in:.page){ result in
                reply(result.map {$0 as? String ?? ""})
            }
        }
        guard let status=try JSONSerialization.jsonObject(with:Data(text.utf8)) as? [String:Any] else {throw ProbeFailure.format}
        print("status",text)
        for _ in 0..<40 where signals==0 {try await Task.sleep(nanoseconds:20_000_000)}
        print("bridge",signals,"blocked",unexpected,"bundled",fontRequests)
        guard signals==1,unexpected==0,status["printing"] as? Bool==true,status["sameBody"] as? Bool==true,status["bodyInDOM"] as? Bool==true,status["hasTitle"] as? Bool==true,status["orgInDOM"] as? Int==2,status["blocked"] as? Int==0,status["sheets"] as? Int==1 else {throw ProbeFailure.preflight}
        try isolated()
        let before=try NativeWriter.identity(target)
        guard before=="new" else {throw ProbeFailure.artifact}
        /*PIPELINE*/
        try isolated()
        let stored=try Data(contentsOf:target)
        guard stored==bytes,hashBytes(stored)==sha,originalPages.count==1,dims==[1,595,842],signals==1,unexpected==0,!stopped else {throw ProbeFailure.transfer}
        try originalPages[0].write(to:output.appendingPathComponent("web-page.pdf"),options:.withoutOverwriting)
        let evidence:[String:Any]=[
            "macOS":ProcessInfo.processInfo.operatingSystemVersionString,
            "webKitBuild":Bundle(for:WKWebView.self).object(forInfoDictionaryKey:"CFBundleVersion") as? String ?? "unknown",
            "pdfKitBuild":Bundle(for:PDFDocument.self).object(forInfoDictionaryKey:"CFBundleVersion") as? String ?? "unknown",
            "webViewAttached":web.window != nil,"visibleWindows":NSApp.windows.filter({$0.isVisible}).count,
            "nonPersistent":!web.configuration.websiteDataStore.isPersistent,
            "caption":"v1.6.11 one controlled offline synthetic export, no install or print UI", "start":status,
            "signals":signals,"unexpectedRequests":unexpected,"servedPublicFonts":fontRequests,"dims":dims,
            "input":hashBytes(draft),"writerReceiptMatches":true,"writerSHA":sha,
            "web-page":try inspect(originalPages[0]),"written":try inspect(stored)]
        try JSONSerialization.data(withJSONObject:evidence,options:[.prettyPrinted,.sortedKeys,.withoutEscapingSlashes]).write(to:output.appendingPathComponent("pdfkit.json"),options:.withoutOverwriting)
        print("written",sha,stored.count,"bytes",dims)
        web.configuration.userContentController.removeScriptMessageHandler(forName:"printDoc")
    }
}
@main
struct Entry {
    @MainActor static func main() async {
        _=umask(0o077)
        DispatchQueue.global().asyncAfter(deadline:.now()+32){ _exit(124) }
        let app=NSApplication.shared
        guard app.setActivationPolicy(.prohibited) || app.activationPolicy() == .prohibited else {exit(71)}
        do {try await Probe().run();exit(0)}
        catch {let n=error as NSError; print("STOP",n.domain,n.code,n.localizedDescription.prefix(150));exit(1)}
    }
}
