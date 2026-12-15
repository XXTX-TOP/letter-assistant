"""Create a throwaway WebKit test executable. Substitute only UI prompts and window presentation. Isolated profiles and synthetic input only."""
from pathlib import Path
import shutil
import os
base=Path(__import__('sys').argv[1])
base.mkdir(exist_ok=True)
shutil.copyfile('dist/macos/LetterAssistant.html',base/'LetterAssistant.html')
p=Path('packaging/main.swift').read_text()
# The prompt-substitution harness below observes the classic save callback.
# NativeFiles' real stream protocol is exercised independently in NativeFilesTest.
p=p.replace('        config.userContentController.addScriptMessageHandler(transfers,contentWorld:.page,name:"fileStream")','')
# An older draft may explicitly request embedding when no eligible face is available.
first=p.index('        let alert=NSAlert()',p.index('runJavaScriptConfirmPanelWithMessage'))
p=p[:first]+"""        if message == "未找到可嵌入的本机字体。此次仅保存字体名称，继续导出吗？" {completionHandler(true);return}
        // Only these fixtures intentionally export an empty resident form.
        if ["Lift","Pest","Pause","Water","Decor"].contains(sample),
           message.hasPrefix("发文前请核对（1 处）"),
           message.contains("这份业主通知还有待填的时间、地点或内容。") {
            print("Confirmed the explicit blank-form warning for",sample)
            completionHandler(true);return
        }
        print("Unexpected dialog",message)
        exit(8)
    }
"""+p[p.index('    // Capture each measured page'):]
# The PDF result now waits for a committed Blob transaction. WebKit's
# ephemeral store can suspend that transaction indefinitely. Match the desktop
# profile in a unique directory, never the real application database.
p=p.replace('let config = WKWebViewConfiguration()', 'let config = WKWebViewConfiguration();if #available(macOS 14, *) {config.websiteDataStore = WKWebsiteDataStore(forIdentifier: UUID())} else {exit(3)}')
p=p.replace('var window: NSWindow!', '''let boot=Date()
    var pageCount = 0
    let sample=CommandLine.arguments[1]
    var window: NSWindow!
    func ms()->Int {Int(-boot.timeIntervalSinceNow * 1000)}''').replace('window.makeKeyAndOrderFront(nil)','').replace('NSApp.activate(ignoringOtherApps:true)','').replace('app.setActivationPolicy(.regular)','app.setActivationPolicy(.prohibited)')
p=p.replace('web.loadFileURL(page,','DispatchQueue.main.asyncAfter(deadline:.now()+55){print("timeout");exit(2)};web.loadFileURL(page,')
p=p[:p.index("        let panel=NSSavePanel()")]+r'''
        self.createPDF(URL(fileURLWithPath:"test-"+sample+".pdf"))
    }
    private func finishPDF(_ ok:Bool) {
        let url=URL(fileURLWithPath:"test-"+sample+".pdf")
        guard ok,let pdf=CGPDFDocument(url as CFURL) else {print("no native PDF");exit(5)}
        guard !archiveFailed else {print("native PDF missing its ledger receipt");exit(5)}
        print("PDF",pdf.numberOfPages,"expected",pageCount, "size",pdf.page(at:1)?.getBoxRect(.mediaBox).size as Any,"end(ms)",ms())
        self.web.evaluateJavaScript("finishPDF(true); document.body.classList.contains('pdfCapture')") { result,err in
            guard err==nil,(result as? Bool)==false else {exit(7)}
            exit(self.pageCount==pdf.numberOfPages ? 0 : 6)
        }
    }
'''+p[p.index('    private func createPDF'):]
p=p[:p.index('        let panel=NSSavePanel()')]+r'''
        let dest=URL(fileURLWithPath:"test-"+sample+".docx")
        do {try data.write(to:dest,options:.atomic)} catch {print(error);exit(4)}
        print("saved",ms(),data.count)
        completed(true)
        self.web.evaluateJavaScript("document.getElementById('printPdf').click()", completionHandler:nil)
    }
    func webView(_ w:WKWebView,didFinish navigation:WKNavigation!) {
        print("WebKit ready",ms())
        let url=URL(fileURLWithPath:"input-"+sample+".json")
        let data=try! String(contentsOf:url,encoding:.utf8)
        web.callAsyncJavaScript(#"""
          await songReady;await document.fonts.ready;
          const d=JSON.parse(data);
          if(!projectUI.openDraft(d))throw Error('draft not opened');
          await document.fonts.ready;
          const m=projectUI.check();
          if(!m)throw Error($('report').textContent);
          await Promise.all([...$('sheets').querySelectorAll('img')].map(el=>el.decode()));
          if(d.marks){
           const target=[...$('sheets').querySelectorAll('.textMark')].find(s=>s.textContent==='核对现场');
           if(!target||getComputedStyle(target).color!=='rgb(255, 0, 0)'||getComputedStyle(target).textDecorationLine!=='underline')throw Error('rich text');
          }
          const n=$('sheets').childElementCount;
          if(m.record&&n!==document.querySelectorAll('.recordHead').length)throw Error('header');
          return n
        """#,arguments:["data":data],in:nil,in:.page){ result in
            switch result {
              case .success(let n):
                self.pageCount=n as! Int
                self.web.evaluateJavaScript("document.getElementById('export').click()",completionHandler:nil)
              case .failure(let e):print((e as NSError).userInfo);exit(3)
            }
        }
    }'''+p[p.index('\n}\n@main'):]
if len(__import__('sys').argv)>2 and __import__('sys').argv[2]=='desktop':
 # Replace only panel responses in a temporary copy. Test the real commands and
 # generated files without interacting with a user's existing documents.
 # A hidden WebKit view suspends animation frames. Show the test window
 # without activating the app or claiming keyboard focus.
 p=p.replace('app.setActivationPolicy(.prohibited)','app.setActivationPolicy(.accessory)')
 if os.environ.get("LETTER_APPLE_LOCAL")=="1":
  p=p.replace('window.center()', 'window.center(); window.ignoresMouseEvents=true; window.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopIconWindow))-1); window.orderBack(nil)')
 else:
  p=p.replace('window.center()', 'window.center(); window.orderFront(nil)')
 p=p.replace('if message == "未找到可嵌入的本机字体。此次仅保存字体名称，继续导出吗？"', r"""if message.hasPrefix("本机未能加载 仿宋_GB2312，") && message.hasSuffix("\n继续导出吗？") {
            self.fangPrompts += 1
            completionHandler(self.fangPrompts > 1)
            return
        }
        if message == "未找到可嵌入的本机字体。此次仅保存字体名称，继续导出吗？" || message.contains("替换当前草稿")""")
 p=p[:p.index('        let panel=NSOpenPanel()')]+"""
        opened+=1
        completionHandler(openURLs)
        openURLs=[]
    }
"""+p[p.index('    func webView(_ webView:WKWebView,runJavaScriptConfirmPanelWithMessage'):]
 p=p[:p.index('        self.createPDF(URL(')]+"""
        createPDF(URL(fileURLWithPath:outputStem+".pdf"))
    }
    private func finishPDF(_ ok:Bool){
        guard ok,!archiveFailed else{print("desktop PDF export or archive failed");exit(9)}
        web.evaluateJavaScript("finishPDF(true)",completionHandler:nil)
        exportingPDF=false;pdfDone=true
    }
"""+p[p.index('    private func createPDF'):]
 p=p[:p.index('        let dest=URL(fileURLWithPath:')]+"""
        let ext=(name as NSString).pathExtension
        let dest=URL(fileURLWithPath:((request ?? 0)<=0 ? outputStem+"." : "edited.")+ext)
        do {try data.write(to:dest,options:.atomic)}catch{print(error);exit(10)}
        saved.append(ext)
        completed(true)
    }
"""+Path('tests/NativeDesktop.swift.inc').read_text()+p[p.index('\n}\n@main'):]
if os.environ.get("LETTER_APPLE_LOCAL")=="1":
 p=p.replace('updates.activated()','').replace('updates.applyOnExit()','').replace('updates.add(to: appMenu)','')
 assert "NSApp.activate(" not in p and "window.makeKeyAndOrderFront" not in p and "config.websiteDataStore" in p
(base/'main.swift').write_text(p)
