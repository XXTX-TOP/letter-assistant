import AppKit
import WebKit
import CryptoKit

// The shipping page and fileStream handler. Only the choice of the destination
// is scripted. A nonpersistent WebView cannot see actual drafts or preferences.
@main @MainActor final class WorkbenchCopyCheck:NSObject,WKNavigationDelegate {
    var web:WKWebView!
    var window:NSWindow!
    var dir:URL!
    var attempts=[String]()
    var started=false

    func run() throws {
        let fm=FileManager.default
        dir=fm.temporaryDirectory.appendingPathComponent("letter-copy-"+UUID().uuidString)
        try fm.createDirectory(at:dir,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        let page=dir.appendingPathComponent("LetterAssistant.html")
        try fm.copyItem(at:URL(fileURLWithPath:"dist/macos/LetterAssistant.html"),to:page)
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let files=NativeFiles(page,choose:{[weak self] name,_ in
            guard let self else {return nil}
            self.attempts.append(name)
            switch self.attempts.count {
            case 1,2: return self.dir.appendingPathComponent("sample.xlsx")
            case 3: return nil
            case 4: return self.dir.appendingPathComponent("wrong.pdf")
            case 5: return self.dir.appendingPathComponent("bundle.zip")
            default: return nil
            }
        })
        config.setURLSchemeHandler(files,forURLScheme:"letterfile")
        for key in ["fileStream","layoutProof"] {
            config.userContentController.addScriptMessageHandler(files,contentWorld:.page,name:key)
        }
        web=WKWebView(frame:.zero,configuration:config)
        web.navigationDelegate=self
        window=NSWindow(contentRect:NSRect(x:0,y:0,width:1190,height:770),styleMask:[],backing:.buffered,defer:false)
        window.contentView=web
        web.loadFileURL(page,allowingReadAccessTo:page)
    }
    func webView(_ browser:WKWebView,didFinish navigation:WKNavigation!) {
        guard !started else {return}
        started=true
        web.callAsyncJavaScript("""
        const find=q=>document.querySelector(q);
        const wait=async q=>{
            for(let i=0;i<120;i++){
                const el=find(q); if(el)return el;
                await new Promise(done=>setTimeout(done,25));
            }
            throw Error('unavailable '+q+' '+document.body.className);
        };
        try{
            await wait('.la-center[aria-busy="false"]');
            (await wait('[data-lc-action=batch]')).click();
            const button=await wait('#bxDownload');
            if(button.disabled)throw Error('template not selected');
            const answers=[];
            for(let i=0;i<4;i++){
                button.click();
                await wait('#batchDialog[aria-busy="false"]');
                const note=find('#bxNotice');
                answers.push(note.textContent+' / '+note.dataset.problem);
            }
            if(String(answers.map(x=>x.split(' / ').pop()))!=='false,true,false,true')
                throw Error('invalid receipt '+answers.join('|'));
            for(const [name,op] of [['layoutProof','beginCopy'],['fileStream','begin']]){
                let blocked=false;
                try{await webkit.messageHandlers[name].postMessage({op,name:'x.xlsx',size:4})}
                catch{blocked=true}
                if(!blocked)throw Error('accepted wrong channel or operation');
            }
            const blob=new Blob([new Uint8Array(391259).fill(71)]);
            if(await saveWorkbenchCopy(blob,'copy.zip')!==true)throw Error('missing final receipt');
            if(activeSaves!==0)throw Error('save counter leak');
            return 'ok '+answers.join(' | ');
        }catch(e){return 'fail '+String(e)+' at '+String(e.line)}
        """,arguments:[:],in:nil,in:.page){ result in
            do {
                let answer=try result.get() as? String ?? ""
                print(answer)
                let data=try Data(contentsOf:self.dir.appendingPathComponent("sample.xlsx"))
                let transport=try Data(contentsOf:self.dir.appendingPathComponent("bundle.zip"))
                let names=try FileManager.default.contentsOfDirectory(atPath:self.dir.path).sorted()
                guard answer.hasPrefix("ok "), self.attempts.count==5,
                      self.attempts.prefix(4).allSatisfy({ $0.hasSuffix(".xlsx") }),
                      self.attempts.last=="copy.zip",data.prefix(4)==Data([80,75,3,4]),
                      transport==Data(repeating:71,count:391259),
                      names==["LetterAssistant.html","bundle.zip","sample.xlsx"] else {
                    throw NativeWriter.Failure.incomplete
                }
                if CommandLine.arguments.count==2 {
                    try data.write(to:URL(fileURLWithPath:CommandLine.arguments[1]),options:.withoutOverwriting)
                }
                let sha=SHA256.hash(data:data).map{String(format:"%02x",$0)}.joined()
                print("New workbook only, duplicate/cancel/wrong extension protected, cross-channel rejected, multi-chunk verified",data.count,sha)
                try FileManager.default.removeItem(at:self.dir)
                exit(0)
            }catch{print("Save verification failed",error,self.attempts.count);exit(4)}
        }
    }
    static func main() throws {
        let app=NSApplication.shared
        app.setActivationPolicy(.prohibited)
        let test=WorkbenchCopyCheck()
        try test.run()
        DispatchQueue.main.asyncAfter(deadline:.now()+46){print("Save test timed out");exit(3)}
        withExtendedLifetime(test){app.run()}
    }
}
