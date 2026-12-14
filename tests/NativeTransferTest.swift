import AppKit
import WebKit
import CryptoKit

// One isolated save. The second reply is dropped after it has been written.
// A stale block must not be appended again on the compatibility path.
@main @MainActor final class TransferCheck: NSObject,WKNavigationDelegate {
    var web:WKWebView!
    var window:NSWindow!
    var folder:URL!
    func run() throws {
        folder=FileManager.default.temporaryDirectory.appendingPathComponent("letter-binary-"+UUID().uuidString)
        try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        let page=folder.appendingPathComponent("index.html")
        let script=try String(contentsOfFile:"src/save-client.js",encoding:.utf8)
        let html="""
        <!doctype html><meta http-equiv="Content-Security-Policy"
        content="default-src 'none'; script-src 'unsafe-inline'; connect-src letterfile:;">
        <script>let result;function notify(){};const wordSession={saved(key,ok,out){result=ok&&out.sha}};
        \(script)
        </script>
        """
        try Data(html.utf8).write(to:page)
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let output=folder.appendingPathComponent("sample.docx")
        let files=NativeFiles(page,choose:{name,_ in name=="sample.docx" ? output:nil})
        config.setURLSchemeHandler(files,forURLScheme:"letterfile")
        config.userContentController.addScriptMessageHandler(files,contentWorld:.page,name:"fileStream")
        web=WKWebView(frame:.zero,configuration:config)
        web.navigationDelegate=self
        window=NSWindow(contentRect:NSRect(x:0,y:0,width:300,height:200),styleMask:[],backing:.buffered,defer:false)
        window.contentView=web
        web.loadFileURL(page,allowingReadAccessTo:page)
    }
    func webView(_ browser:WKWebView,didFinish navigation:WKNavigation!) {
        web.callAsyncJavaScript("""
            let direct=0,resumed=0,text=0;
            const transport=window.fetch;
            window.fetch=async (...args)=>{
              const r=await transport(...args);
              if(++direct===2){await r.text();throw Error('ACK lost')}
              return r;
            };
            const wire={postMessage:v=>{
              if(v.op==='resumeText')resumed++;
              if(v.op==='part')text++;
              return webkit.messageHandlers.fileStream.postMessage(v)
            }};
            const content=new Uint8Array(2*384*1024+55);
            for(let n=0;n<content.length;n++)content[n]=n%251;
            const ok=await saveInChunks(wire,new Blob([content]),'sample.docx','job');
            if(!ok||!result||direct!==2||resumed!==1||text!==1)throw Error('wrong path '+[ok,direct,resumed,text]);
            return result;
            """,arguments:[:],in:nil,in:.page){ result in
            do {
                let answer=try result.get() as? String
                let output=self.folder.appendingPathComponent("sample.docx")
                let bytes=try Data(contentsOf:output)
                let expected=Data((0..<2*NativeWriter.maxChunk+55).map{UInt8($0%251)})
                let sha=SHA256.hash(data:bytes).map{String(format:"%02x",$0)}.joined()
                guard bytes==expected,sha==answer else {throw NativeWriter.Failure.incomplete}
                print("2 binary blocks, 1 lost reply, 1 text tail, disk matches",bytes.count,"bytes",sha.prefix(12))
                try FileManager.default.removeItem(at:self.folder)
                exit(0)
            }catch{print(error,(error as NSError).userInfo);exit(4)}
        }
    }
    static func main() throws {
        let app=NSApplication.shared
        app.setActivationPolicy(.prohibited)
        let probe=TransferCheck()
        try probe.run()
        DispatchQueue.main.asyncAfter(deadline:.now()+20){exit(3)}
        withExtendedLifetime(probe){app.run()}
    }
}
