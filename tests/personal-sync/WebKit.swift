import WebKit

// One isolated unit per run. No editor, external documents or iCloud account.
@main @MainActor final class JournalProbe: NSObject, WKNavigationDelegate {
    private var view: WKWebView!
    private var test = ""
    static func main() throws {
        let probe = JournalProbe()
        _ = NSApplication.shared
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        probe.view = WKWebView(frame:.zero,configuration:config)
        probe.view.navigationDelegate = probe
        let word = CommandLine.arguments.contains("--word")
        var parts = ["filing","personal-content","personal-journal"]
        if word {
            parts += ["layout","font-library","marks","letter","rectification","maintenance","request","daily",
                "contract-text","contract","contract-print","resident","interview","assessment",
                "forms","forms-layout","catalog","project","docx","word-archive","word-provenance",
                "word-sections","word-style","word-forms","word-source","word-template",
                "template-preset","personal-sync"]
        }
        let scripts = try parts.map {
            try String(contentsOfFile:"src/\($0).js",encoding:.utf8)
        }
        probe.test = "const dispatchRules = {};\n" + scripts.joined(separator:"\n") + "\n" + #"""
        const A='a'.repeat(64),B='b'.repeat(64),id='d'.repeat(32),rev='e'.repeat(64),hash='f'.repeat(64);
        const data=new Blob(['合成内容']),pending={rev,meta:{id,scope:A},token:''};
        const first=personalJournal.open(filing);
        await first.add(pending,new Map([[hash,data]]));
        await first.close();
        const next=personalJournal.open(filing);
        if((await next.all(A)).length!==1||(await next.all(B)).length!==0||
           await (await next.get(A,hash)).text()!=='合成内容'||await next.get(B,hash))throw Error('scope');
        let refused=false;
        try{
         await next.add({...pending,rev:hash},new Map([[rev,data]]),rows=>{
          if(rows.length===1&&rows[0].rev===rev)throw Error('stale');
         });
        }catch(e){refused=e.message==='stale'}
        if(!refused||await next.get(A,rev)||(await next.all(A)).length!==1)throw Error('rollback');
        await next.mark(A,rev,hash);
        if((await next.all(A))[0].token!==hash||filing.database)throw Error('receipt');
        await next.close();
        return 'PASS • WebKit IndexedDB reopen, isolation, optimistic abort and receipt';
        """#
        if word {
            func rules(_ file: String) throws -> String {
                try String(contentsOfFile:"src/\(file).json",encoding:.utf8)
            }
            let source = try scripts.joined(separator:"\n")
                .replacingOccurrences(of:"JSON.parse('%%FACES%%')",with:rules("faces"))
                .replacingOccurrences(of:"'%%PRINT_RULES%%'",with:rules("print-rules"))
                .replacingOccurrences(of:"'%%WORD_FIELDS%%'",with:rules("word-fields"))
            let check = try String(contentsOfFile:"tests/personal-sync/word-check.js",encoding:.utf8)
            probe.test = "const dispatchRules={};\n" + source + "\n" + check + "\nreturn await checkWordTemplate();"
        }
        probe.view.loadHTMLString("<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'\">",
            baseURL: URL(string:"https://personal-check.invalid/"))
        DispatchQueue.main.asyncAfter(deadline:.now()+12){print("WebKit check timed out");exit(1)}
        withExtendedLifetime(probe) { NSApp.run() }
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webView.callAsyncJavaScript(test,arguments:[:],in:nil,in:.page) { result in
            switch result {
            case .success(let value): print(value); exit(0)
            case .failure(let error): print(error as NSError);exit(1)
            }
        }
    }
}
