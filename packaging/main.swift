import Cocoa
import PDFKit
import UniformTypeIdentifiers
import CryptoKit
import WebKit
import os.signpost

// Static interval names only. Neither signposts nor fixture reports carry
// document text, filenames, page content, URLs, hashes or transfer tokens.
private struct NativeStage {
    private static let log=OSLog(subsystem:"com.xxtx.letter-assistant",category:"Performance")
#if LETTER_TEST_FIXTURES
    private static let report=ProcessInfo.processInfo.environment["LETTER_NATIVE_METRICS"]=="1"
    private let start=DispatchTime.now().uptimeNanoseconds
#endif
    static var enabled:Bool {
#if LETTER_TEST_FIXTURES
        if report {return true}
#endif
        return log.signpostsEnabled
    }
    private let name:StaticString
    private let id:OSSignpostID
    init(_ name:StaticString) {
        self.name=name
        id=OSSignpostID(log:Self.log)
        os_signpost(.begin,log:Self.log,name:name,signpostID:id)
    }
    func end(_ completed:Bool=true) {
        os_signpost(.end,log:Self.log,name:name,signpostID:id,"completed=%{public}d",completed ? 1:0)
#if LETTER_TEST_FIXTURES
        if Self.report {
            print(completed ? "LETTER_STAGE":"LETTER_STAGE_ABORT",name,DispatchTime.now().uptimeNanoseconds-start)
        }
#endif
    }
}

private enum PDFRenderError:Error { case layout, page, output }

// PDFKit objects never leave this actor. The caller sends one immutable
// WebKit page at a time and receives only the verified PDF bytes.
private actor PDFAssembly {
    private var output:PDFDocument?
    func encode(_ chunk:Data)->String {
        autoreleasepool {chunk.base64EncodedString()}
    }
    func append(_ data:Data,at index:Int)throws {
        try Task.checkCancellation()
        let stage=NativeStage("PDFMergePage")
        var inserted=false
        defer {stage.end(inserted)}
        try autoreleasepool {
            guard let source=PDFDocument(data:data),source.pageCount==1,let page=source.page(at:0) else {
                throw PDFRenderError.page
            }
            let document=output ?? PDFDocument()
            guard document.pageCount==index else {throw PDFRenderError.page}
            document.insert(page,at:index)
            output=document
            inserted=true
        }
    }
    private func serialize(_ count:Int)throws->Data {
        let stage=NativeStage("PDFSerialize")
        var complete=false
        defer {output=nil;stage.end(complete)}
        return try autoreleasepool {
            guard let output,output.pageCount==count,let data=output.dataRepresentation(),!data.isEmpty else {
                throw PDFRenderError.output
            }
            complete=true
            return data
        }
    }
    func finish(count:Int)throws->Data {
        try Task.checkCancellation()
        let data=try serialize(count)
        try Task.checkCancellation()
        let stage=NativeStage("PDFVerify")
        let valid=autoreleasepool {PDFDocument(data:data)?.pageCount==count}
        stage.end(valid)
        guard valid else {throw PDFRenderError.output}
        return data
    }
}

@MainActor
final class LetterApp: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler, NSWindowDelegate {
    var window: NSWindow!
    var web: WKWebView!
    var wordDirty=false
    // The five tools compile in isolation too. Their only observer argument
    // is a literal. Never accept an error, URL, selection, transcript or ID.
    private enum LocalTool: Int { case ocr, voice, pdf, ofd, text, speechAssets }
    private var toolStarts=[LocalTool:TimeInterval]()
    private func toolSink(_ tool:LocalTool) -> (StaticString)->Void {
        { [weak self] label in
            guard let self, let view=self.web,
                  self.transfers.acceptsPage(view.url) else {return}
            let labels=["start","ok","cancel","read","invalid","decode","recognize",
                        "unavailable","limit","empty","review","timeout","picker","resource","busy","render"]
            guard let signal=labels.firstIndex(of:String(describing:label)) else {return}
            let time=ProcessInfo.processInfo.systemUptime
            var us = -1
            if signal==0 {
                self.toolStarts[tool]=time
            } else if signal != 12 {
                guard let begin=self.toolStarts.removeValue(forKey:tool) else {return}
                if time>=begin,time-begin<=600 {us=Int((time-begin)*1_000_000)}
            }
            view.callAsyncJavaScript("globalThis.letterToolReceipt?.(tool, signal, us)",
                arguments:["tool":tool.rawValue,"signal":signal,"us":us],
                in:nil,in:.page,completionHandler:nil)
        }
    }
    private let localOCR=NativeOCRPanel()
    private var browser: MacCenterHost?
    private var launchDocument: URL?
    private func returnToDocuments() {
        guard !exportingPDF, !transfers.proofInProgress, !officeLinks.blocksQuit,
              closeCheck == nil, nativeBody?.presented != true, nativeForm?.blocksClose != true
        else { NSSound.beep();return }
        browser?.goHome()
    }
    private func routeChanged(home:Bool) {
        if home {
            FormPrediction.revoke()
            reviewCenter.invalidate()
#if LETTER_PERSONAL_PREVIEW
            personalStart=UUID()
            if personalPressure { personalMemoryPressure(true) }
#endif
        }
#if LETTER_PERSONAL_PREVIEW
        if !home {
            if openedPersonal, PersonalPreview.enabled, PersonalPreview.predicts { startPersonalIfReady() }
            else { attachPersonalEditor() }
        }
#endif
    }
#if compiler(>=6.2)
    private var desktop: AnyObject?
#endif
#if LETTER_APP_INTENTS_PREVIEW && canImport(AppIntents)
    private var shortcutNavigation: UUID?
#endif
    private let ofdReader = OfflineOFDReader()
    @objc private func openOFDReader(_ sender:Any?) {ofdReader.show()}
    private let updates = UpdateMenu()
    private let spotlightTool = NativeSpotlightTool()
    private let helpBook = NativeHelp()
    private let pdfReview = NativePDFReview()
    private let reviewCenter = DocumentReviewCenter()
    private let officeLinks = NativeOfficeLinks()
    private let localAI = NativeAI()
    private let localFunctions = NativeFunctionDispatch()
    private lazy var semanticCompletion=NativeSemanticCompletion(page:page)
#if LETTER_PERSONAL_PREVIEW
    private lazy var personal=PersonalPreview(page:page)
    private var openedPersonal=false
    private var personalStart=UUID()
    private var personalPressure=false
    private func personalMemoryPressure(_ raised:Bool) {
        personalPressure=raised
        guard raised, openedPersonal, PersonalPreview.enabled, browser?.visible == true else {return}
        semanticCompletion.trimParkedPrediction()
    }
    private func attachPersonalEditor(remaining: Int = 20) {
        guard PersonalPreview.enabled, !openedPersonal, browser?.visible != true,
              browser?.loaded != false, transfers.acceptsPage(web.url) else { return }
        if web.isLoading {
            if remaining > 0 {
                let epoch = personalStart
                DispatchQueue.main.asyncAfter(deadline:.now()+0.1) { [weak self] in
                    guard let self, self.personalStart == epoch else { return }
                    self.attachPersonalEditor(remaining:remaining-1)
                }
            }
            return
        }
        personal.attach(web)
        openedPersonal=true
        DispatchQueue.main.async { [weak self] in self?.startPersonalIfReady() }
    }
    private func startPersonalIfReady(){
        guard browser?.visible != true else {return}
        let ticket=UUID()
        personalStart=ticket
        startPersonal(ticket,remaining:25)
    }
    // Only retry while WebKit finishes or the previous process is exiting.
    // A later user choice or navigation invalidates the entire request.
    private func startPersonal(_ ticket:UUID,remaining:Int){
        guard ticket==personalStart,PersonalPreview.predicts,openedPersonal,
              personal.web===web,transfers.acceptsPage(web.url) else{return}
        if web.isLoading || semanticCompletion.stoppingPersonalWorker {
            if remaining>0 {
                DispatchQueue.main.asyncAfter(deadline:.now()+0.1){[weak self] in
                    self?.startPersonal(ticket,remaining:remaining-1)
                }
            }
            return
        }
        guard PersonalPreview.predicts,let window,window.isVisible,personal.web===web,
              transfers.acceptsPage(web.url),!web.isLoading,!semanticCompletion.isBusyForDiagnostic,
              localAIInterlock.permitsSemanticToggle(semanticAuthorized:false,
                diagnosticBusy:diagnosticAI.isBusy,sheetVisible:window.attachedSheet != nil) else{return}
        semanticCompletion.startPersonal(window)
    }
    private func applyPersonal(_ setting:PersonalPreview.Setting,_ on:Bool){
        if !on && (setting == .ai || setting == .prediction) {personalStart=UUID()}
        if setting == .ai && !on {
            diagnosticAI.stop()
            localAI.stopPersonalReview()
            localFunctions.stop()
        }
        semanticCompletion.refreshPersonalPreferences(expansionChanged:setting == .expansion)
        if on && (setting == .ai || setting == .prediction) {startPersonalIfReady()}
        personal.refresh()
    }
#endif
    private let localModelManager = NativeModelManager()
    private var localAIInterlock=LocalAIModelInterlock()
    private lazy var diagnosticAI = NativeDiagnosticAI(page:page,admit:{[weak self] in
#if LETTER_PERSONAL_PREVIEW
        guard PersonalPreview.permitsAI else{return false}
#endif
        guard let self,self.window != nil else{return false}
        return self.localAIInterlock.permitsDiagnostic(semanticBusy:self.semanticCompletion.isBusyForDiagnostic,
                   diagnosticBusy:false,sheetVisible:self.window.attachedSheet != nil)
    })
    private let languageTool = NativeLanguageTool()
    private lazy var peers = NativePeer(page)
    private lazy var vault = NativeVault(page)
    private lazy var filingSQLite = NativeFilingSQLite(page)
    private lazy var transfers = NativeFiles(page)
    private let quickLook = NativeQuickLook()
    private let docKind = NativeDocKind()
    private let thumbnails = NativeThumbnails()
    private let fileIntegrity = NativeFileIntegrity()
    private let speechTool = NativeSpeechTool()
    fileprivate var startup:NativeStage?
    // Explicit isolated CI validation only. Reuse the existing readiness check
    // and emit one static status to redirected stdout, never document data.
    private var hostedStartupProbe:Bool = {
        let env=ProcessInfo.processInfo.environment
        return env["LETTER_HOSTED_STARTUP_PROBE"]=="1" &&
            ((env["RUNNER_ENVIRONMENT"]=="github-hosted" && env["RUNNER_ARCH"]=="X64") ||
             (env["RUNNER_ENVIRONMENT"]=="self-hosted" && env["RUNNER_ARCH"]=="ARM64" &&
              env["LETTER_MAC_ISOLATED"]=="1" && env["GITHUB_REPOSITORY_ID"]=="1494600358")) && env["GITHUB_ACTIONS"]=="true"
    }()
    private func finishStartup(_ ready:Bool){
        startup?.end(ready)
        startup=nil
        if hostedStartupProbe {
            hostedStartupProbe=false
            let status=ready ? "LETTER_HOSTED_EDITOR_READY\n" : "LETTER_HOSTED_EDITOR_NOT_READY\n"
            try? FileHandle.standardOutput.write(contentsOf:Data(status.utf8))
        }
    }
    func webView(_ webView:WKWebView,didCommit navigation:WKNavigation!) {
        if webView===web {
            browser?.navigation()
#if LETTER_PERSONAL_PREVIEW
            openedPersonal=false
            personalStart=UUID()
            personal.didLosePage()
#endif
            toolStarts.removeAll()
            nativeBody?.pageLost(); nativeForm?.pageLost()
            // A reload can reuse both the WKWebView and the numeric body ID.
            // Revoke the panel and every outstanding capture before the new page runs.
            cancelPDF()
            semanticCompletion.stop()
            filingSQLite.stop()
        }
        guard startup != nil || hostedStartupProbe,webView===web,transfers.acceptsPage(webView.url) else {return}
        // Only an active trace, the opted-in synthetic executable, or the
        // explicit hosted installed-app probe needs this check.
        // Navigation alone can precede async draft restoration.
        webView.callAsyncJavaScript("""
            if(document.readyState==='loading')
              await new Promise(resolve=>document.addEventListener('DOMContentLoaded',resolve,{once:true}));
            // Never count seeing the library as an editable document.
            if(window.letterDocumentCenter?.state().home)return false;
            const end=performance.now()+30000;
            while(pending && performance.now()<end)await new Promise(resolve=>setTimeout(resolve,30));
            const controls=document.querySelectorAll('.editor textarea:enabled,.editor input:enabled,.editor select:enabled');
            return !pending && typeof window.letterFinishWrites==='function' &&
              typeof document.getElementById('save')?.onclick==='function' &&
              typeof document.getElementById('export')?.onclick==='function' &&
              Array.from(controls).some(el=>!el.readOnly&&!el.closest('[inert],[hidden]')&&el.getClientRects().length);
            """,arguments:[:],in:nil,in:.page){ [weak self] result in
            self?.finishStartup((try? result.get() as? Bool)==true)
        }
    }
    func webView(_ webView:WKWebView,didFailProvisionalNavigation navigation:WKNavigation!,withError error:Error) {finishStartup(false)}
    func webView(_ webView:WKWebView,didFail navigation:WKNavigation!,withError error:Error) {finishStartup(false)}
#if LETTER_PERSONAL_PREVIEW || (LETTER_APP_INTENTS_PREVIEW && canImport(AppIntents))
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard #available(macOS 13.0, *), webView === web, transfers.acceptsPage(webView.url) else { return }
#if LETTER_PERSONAL_PREVIEW
        personal.attachPreferences(webView)
        attachPersonalEditor()
#endif
#if LETTER_APP_INTENTS_PREVIEW && canImport(AppIntents)
        LetterIntentHandoff.attach { [weak self] template in
            self?.offerShortcut(template) ?? false
        }
#endif
    }
#endif

#if LETTER_APP_INTENTS_PREVIEW && canImport(AppIntents)
    @available(macOS 13.0, *)
    private func offerShortcut(_ template: LetterIntentTemplate) -> Bool {
        guard shortcutNavigation == nil, window != nil, window.attachedSheet == nil,
              transfers.acceptsPage(web.url) else { return false }
        let token = UUID()
        shortcutNavigation = token
        presentEditorWindow()
        let ask = NSAlert()
        ask.messageText = "打开「" + template.rawValue + "」模板"
        ask.informativeText = "仅切换到对应文种或恢复已暂存文稿，不自动新建、清空、签发或发送。请先保存当前文稿；软件原有切换保护仍然有效。"
        ask.addButton(withTitle: "取消")
        ask.addButton(withTitle: "打开文种")
        ask.beginSheetModal(for: window) { [weak self] response in
            guard let self, self.shortcutNavigation == token else { return }
            guard response == .alertSecondButtonReturn, self.transfers.acceptsPage(self.web.url) else {
                self.shortcutNavigation = nil
                return
            }
            // Fixed script and typed argument; existing editor chooses or
            // restores a template, never invokes fresh/openDraft/export.
            self.web.callAsyncJavaScript("""
                if(document.readyState==='loading')
                  await new Promise(resolve=>document.addEventListener('DOMContentLoaded',resolve,{once:true}));
                if(window.letterDocumentCenter?.state().home)
                  return (await window.letterDocumentCenter.action('shortcut',kind))===true;
                const end=performance.now()+30000;
                while((typeof pending!=='undefined'&&pending)&&performance.now()<end)
                  await new Promise(resolve=>setTimeout(resolve,30));
                if(typeof pending!=='undefined'&&pending)return false;
                if(document.body.classList.contains('reading')||
                   dispatchHub.active||letterGuide.active||document.querySelector('.tplBox[open]'))return false;
                if(!['工作联系函','通知','请示','报告','函'].includes(kind)||
                   !projectDocs.catalog.items.has(kind))return false;
                return projectUI.choose(kind)===true;
                """, arguments: ["kind": template.rawValue], in: nil, in: .page) { [weak self] result in
                guard let self, self.shortcutNavigation == token else { return }
                self.shortcutNavigation = nil
                if (try? result.get() as? Bool) != true, self.window.attachedSheet == nil {
                    let note = NSAlert()
                    note.messageText = "未切换文种"
                    note.informativeText = "请返回编辑区域，完成当前操作或保存文稿后重试。"
                    note.addButton(withTitle: "知道了")
                    note.beginSheetModal(for: self.window, completionHandler: nil)
                }
            }
        }
        return true
    }
#endif
    private func presentEditorWindow() {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
    }
    let page = Bundle.main.url(forResource:"LetterAssistant",withExtension:"html")!
    private var nativeBody: NativeBodyBridge?
    private var nativeForm: NativeFormBridge?
    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu()
        let first = NSMenuItem()
        menu.addItem(first)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "关于工作联系函助手", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
#if LETTER_APP_INTENTS_PREVIEW
        let preview=true
#else
        let preview=Bundle.main.bundleIdentifier=="com.xxtx.letter-assistant.preview"
#endif
        if !preview {updates.add(to: appMenu)}
        appMenu.addItem(withTitle: "退出工作联系函助手", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        first.submenu = appMenu
        let edit = NSMenu(title:"编辑")
        for (label,action,key) in [("撤销","undo:","z"),("重做","redo:","Z"),("剪切","cut:","x"),("复制","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")] {
            edit.addItem(withTitle:label,action:Selector(action),keyEquivalent:key)
        }
        edit.addItem(.separator())
        let writing=NSMenu(title:"写作辅助")
        let writingEntry=NSMenuItem()
        edit.addItem(writingEntry)
        writingEntry.submenu=writing
        let smart = writing.addItem(withTitle:"智能功能（本机）…",action:#selector(openLocalFunctions),keyEquivalent:"")
        smart.target=self
        let ai = writing.addItem(withTitle:"本地 AI 审阅…",action:#selector(openLocalAI),keyEquivalent:"")
        ai.target=self
        for (title,selector) in [("本地 AI 润色当前文字…",#selector(localAIPolish)),("本地 AI 提炼摘要…",#selector(localAISummary)),("本地 AI 拟定标题…",#selector(localAITitle))] {
            let command=writing.addItem(withTitle:title,action:selector,keyEquivalent:"");command.target=self
        }
        writing.addItem(.separator())
        let semanticMenu=writing.addItem(withTitle:"启用本机 AI 行内补全（实验）",action:#selector(toggleSemanticCompletion),keyEquivalent:"")
        semanticMenu.target=self
        var predictionButton: NSToolbarItem?
        if NativeSemanticCompletion.supportsPrediction {
            let prediction=writing.addItem(withTitle:"启用 Qwen3 逐字续写…",action:#selector(togglePrediction),keyEquivalent:"")
            prediction.target=self
            let button=NSToolbarItem(itemIdentifier:.init("localPrediction"))
            button.target=self
            button.action=prediction.action
#if LETTER_PERSONAL_PREVIEW
            if PersonalPreview.enabled {button.action = #selector(pressPersonalPrediction)}
#endif
            button.isBordered=true
            button.autovalidates=false
            button.visibilityPriority = .high
            predictionButton=button
            semanticCompletion.bindPrediction(prediction,button:button)
            FormPrediction.send={ [weak self] owner, request, deliver in
                let notify:NativeSemanticCompletion.Observe?=FormPrediction.captureDelivery().map{ report in
                    { event in
                        switch event {
                        case .sent: report(.modelSent)
                        case .cancelled: report(.modelCancelled)
                        case .timeout: report(.modelTimeout)
                        case .unavailable: report(.modelUnavailable)
                        case .writeFailed: report(.modelFailed)
                        }
                    }
                }
                return self?.semanticCompletion.predict(owner:owner,request:request,
                    measure:FormPrediction.captureMeasurement(),notify:notify,receive:deliver)
            }
            semanticCompletion.onPredictionEnd={ FormPrediction.revoke() }
        }
        let expansionMenu=writing.addItem(withTitle:"允许生成式短续写（实验）",action:#selector(toggleSemanticExpansion),keyEquivalent:"")
        expansionMenu.target=self
        let modelManager = writing.addItem(withTitle:"本地 AI 模型管理…",action:#selector(openModelManager),keyEquivalent:"")
        modelManager.target=self
        let languageItem=writing.addItem(withTitle:"本机文字复核…",action:#selector(showLanguageReview),keyEquivalent:"")
        languageItem.target=self
        let editItem = NSMenuItem();menu.addItem(editItem);editItem.submenu=edit
        let toolMenu = NSMenu(title:"工具")
        let ofdItem=toolMenu.addItem(withTitle:"打开 OFD 阅读器（实验版）…",action:#selector(openOFDReader(_:)),keyEquivalent:"")
        ofdItem.target=self
        NSApp.mainMenu = menu
        let config = WKWebViewConfiguration()
        let startInEditor = hostedStartupProbe
        if startInEditor {
            config.userContentController.addUserScript(WKUserScript(source:"window.letterInitialEditor=true;",injectionTime:.atDocumentStart,forMainFrameOnly:true))
        }
#if LETTER_PERSONAL_PREVIEW
        if preview && PersonalPreview.enabled {
            personal.onHome={ [weak self] in self?.browser?.visible == true }
            personal.install(on:config,menu:appMenu)
            personal.change={ [weak self] key,value in self?.applyPersonal(key,value) }
            personal.retryAI={ [weak self] in self?.startPersonalIfReady() }
            semanticCompletion.personalStatus={ [weak self] status,retryable in
                self?.personal.showStatus(status,retryable:retryable)
            }
        }
#endif
#if !arch(arm64)
#error("The Mac application requires Apple Silicon")
#endif
        let diagnosticArch = "arm64"
        config.userContentController.addUserScript(WKUserScript(source:"window.letterCPU='\(diagnosticArch)'",injectionTime:.atDocumentStart,forMainFrameOnly:true))
        let media=NativeMedia(page)
#if LETTER_PERSONAL_PREVIEW
        if preview && PersonalPreview.enabled {
            media.onMemoryPressure={ [weak self] raised in self?.personalMemoryPressure(raised) }
        }
#endif
        config.setURLSchemeHandler(media,forURLScheme:"letterfont")
        if #available(macOS 14.0, *) {
            let nativeBody = NativeBodyBridge(page: page)
            self.nativeBody = nativeBody
            let fields = NativeFormBridge(page:page)
            self.nativeForm = fields
            config.userContentController.add(fields, name:"letterFormFields")
            config.userContentController.addScriptMessageHandler(nativeBody,contentWorld:.page,name:"nativeBody")
        }
        config.userContentController.addScriptMessageHandler(media,contentWorld:.page,name:"photoThumbnail")
        config.userContentController.add(self,name:"saveFile")
        config.userContentController.addScriptMessageHandler(semanticCompletion,contentWorld:.page,name:"letterSemantic")
        if helpBook != nil {config.userContentController.add(self,name:"nativeGuide")}
        config.setURLSchemeHandler(transfers,forURLScheme:"letterfile")
        config.userContentController.addScriptMessageHandler(transfers,contentWorld:.page,name:"fileStream")
        config.userContentController.addScriptMessageHandler(transfers,contentWorld:.page,name:"layoutProof")
        config.userContentController.addScriptMessageHandler(vault,contentWorld:.page,name:"letterVault")
        config.userContentController.addScriptMessageHandler(filingSQLite,contentWorld:.page,name:"filingSQLiteMetadata")
        if #available(macOS 12,*) {
            config.userContentController.addScriptMessageHandler(peers,contentWorld:.page,name:"letterPeer")
        }
        config.userContentController.addScriptMessageHandler(diagnosticAI,contentWorld:.page,name:"letterDiagnosticAI")
        config.userContentController.add(self,name:"wordDirty")
        config.userContentController.add(self,name:"printDoc")
#if compiler(>=6.2)
        if #available(macOS 26, *) {
            config.userContentController.add(self,name:"letterDesktop")
            config.userContentController.add(self,name:"letterCenter")
        }
#endif
        web=WKWebView(frame:.zero,configuration:config)
        nativeBody?.bind(to:web,editMenu:edit)
        nativeForm?.bind(to:web,editMenu:edit)
        semanticCompletion.bind(web:web,item:semanticMenu,expansion:expansionMenu)
        localOCR.diagnostic=toolSink(.ocr)
        speechTool.diagnostic=toolSink(.voice)
        speechTool.assetDiagnostic=toolSink(.speechAssets)
        ofdReader.diagnostic=toolSink(.ofd)
        languageTool.diagnostic=toolSink(.text)
        pdfReview.diagnostic=toolSink(.pdf)
        web.uiDelegate=self
        web.navigationDelegate=self
        let screen=NSScreen.main?.visibleFrame.size ?? NSSize(width:1280,height:800)
        let rect=NSRect(x:0,y:0,width:min(1460,screen.width*0.95),height:min(1010,screen.height*0.91))
        window=NSWindow(contentRect:rect,styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        window.title=preview ? "工作联系函助手 · 预览版" : "工作联系函助手"
#if LETTER_PERSONAL_PREVIEW
        if PersonalPreview.enabled {window.title="工作联系函助手 · 个人体验版"}
#endif
        window.delegate=self
        window.minSize=NSSize(width:860,height:590)
#if compiler(>=6.2)
        if #available(macOS 26, *) {
            let workspace = MacWorkspace(window:window,web:web,menu:menu,prediction:predictionButton)
            workspace.languageChanged = { [weak self] display in
                self?.semanticCompletion.localizeMenu { display.text($0) }
                self?.nativeBody?.pdfText = { display.text($0) }
            }
            workspace.openReviewCenter = { [weak self] in self?.reviewCenter.show() }
            workspace.requestBodyPDF = { [weak self] in
                guard let self, let body = self.nativeBody, body.presented else { return false }
                if !self.exportingPDF {
                    body.requestPDF { [weak self] title, sheet in self?.printDocument(title, owner: sheet) }
                }
                return true
            }
            workspace.openTool = { [weak self] tool in self?.reviewCenter.openFromSidebar(tool) }
            desktop = workspace
            workspace.centerCommand = { [weak self] key in
                if key == "home" { self?.returnToDocuments() }
                else { self?.browser?.shortcut(key) }
            }
            browser = MacCenterHost(window,web:web,transfers:transfers,pdf:pdfReview,ofd:ofdReader) { [weak self,weak workspace] home,labels,ui in
                workspace?.setCenter(home,labels,ui:ui)
                self?.routeChanged(home:home)
            }
            if let url = launchDocument {
                launchDocument=nil
                browser?.receiveSelection(url)
            }
        } else {
            window.contentView=web
        }
#else
        window.contentView=web
#endif
        // Keep one installed menu item per command. Both the sidebar and
        // the review center use those items and their original validation.
        let toolEntry=NSMenuItem()
        menu.addItem(toolEntry)
        toolEntry.submenu=toolMenu
        let pdfItem = pdfReview.installMenu(toolMenu)
        let quickItem = quickLook.add(to:toolMenu,owner:window)
        let imageItem = thumbnails.add(to:toolMenu,owner:window)
        toolMenu.addItem(.separator())
        let ocr=toolMenu.addItem(withTitle:"图片文字识别…",action:#selector(openLocalOCR(_:)),keyEquivalent:"")
        ocr.target=self
        let speechItem=toolMenu.addItem(withTitle:"本地录音转文字…",action:#selector(showSpeechTool),keyEquivalent:"")
        speechItem.target=self
        let kindItem = docKind.add(to:toolMenu,owner:window)
        toolMenu.addItem(.separator())
        let integrityItem = fileIntegrity.add(to:toolMenu,owner:window)
        officeLinks.add(to:toolMenu,owner:window)
        let help=NSMenu(title:"帮助")
        let helpEntry=NSMenuItem()
        menu.addItem(helpEntry)
        helpEntry.submenu=help
        NSApp.helpMenu=help
        var reviewItems: [DocumentReviewCenter.Tool:NSMenuItem] = [
            .pdf:pdfItem, .ofd:ofdItem, .quicklook:quickItem, .attachments:imageItem,
            .ai:ai, .language:languageItem, .ocr:ocr, .speech:speechItem,
            .kind:kindItem, .integrity:integrityItem, .models:modelManager
        ]
        if NativeSpotlightTool.registryID(Bundle.main.bundleIdentifier) != nil {
            let indexItem=help.addItem(withTitle:"本机 Spotlight 标题索引…",action:#selector(showSpotlightTitles),keyEquivalent:"")
            indexItem.target=self
            reviewItems[.spotlight] = indexItem
            help.addItem(.separator())
        }
        reviewCenter.install(in:toolMenu, owner:window, web:web, page:page, items:reviewItems)
        let manual=help.addItem(withTitle:"工作联系函助手帮助",action:#selector(showGuide(_:)),keyEquivalent:"/")
        manual.image=NSImage(systemSymbolName:"lightbulb",accessibilityDescription:nil)
        manual.identifier = .init("guideButton")
        manual.keyEquivalentModifierMask=[.command,.shift]
        manual.target=self
        help.addItem(.separator())
        for (title,key) in [("诊断日志…","logs"),("更新日志","updates"),("版权声明","copyright")] {
            let entry=help.addItem(withTitle:title,action:#selector(showGuide(_:)),keyEquivalent:"")
            entry.identifier = .init(key)
            entry.target=self
        }
        if !preview {
            help.addItem(.separator())
            let addin=help.addItem(withTitle:"安装或更新 Word 文书助手…",action:#selector(installWordAddin),keyEquivalent:"")
            addin.target=self
            // Only the distributed app refreshes an existing registration.
            if Bundle.main.bundleIdentifier=="com.xxtx.letter-assistant" {
                DispatchQueue.global(qos:.utility).async { _ = try? WordAddin.sync(create:false) }
            }
        }
        if let helpBook {NSApp.registerUserInterfaceItemSearchHandler(helpBook)}
        window.center()
        presentEditorWindow()
        web.loadFileURL(page,allowingReadAccessTo:page)
    }
    // All local manual model tools share one temporary pause. The callback
    // comes from the actual selection/sheet lifecycle, after task cancellation
    // has drained, and cannot resume an older or explicitly disabled session.
    private func withLocalModelTool(_ reason:SemanticSessionLifecycle.Reason,
                                    _ open:(@escaping ()->Void)->Void) {
#if LETTER_PERSONAL_PREVIEW
        if PersonalPreview.enabled && !PersonalPreview.permitsAI && reason != .modelManager {
            personal.show();return
        }
#endif
        guard window.attachedSheet==nil,!semanticCompletion.isPaused else{return}
        guard let invocation=localAIInterlock.beginManual(diagnosticBusy:diagnosticAI.isBusy,
                                                         sheetVisible:window.attachedSheet != nil) else{
            if diagnosticAI.isBusy {showDiagnosticBusy()}
            return
        }
        let token=semanticCompletion.pauseForLocalTool(reason)
        open { [weak self] in
            DispatchQueue.main.async { [weak self] in
                guard let self,self.localAIInterlock.finishManual(invocation) else{return}
                if let token {self.semanticCompletion.resumeAfterLocalTool(token,window:self.window)}
            }
        }
    }
    @objc private func openModelManager() {
        withLocalModelTool(.modelManager){localModelManager.show(in:window,finished:$0)}
    }
    private func showDiagnosticBusy(){
        guard window.attachedSheet==nil else{return}
        let alert=NSAlert()
        alert.messageText="本机诊断正在运行"
        alert.informativeText="请等待本机诊断完成，或在日志面板取消实验分析后再使用此功能。不会自动启动其他模型。"
        alert.addButton(withTitle:"确定")
        alert.beginSheetModal(for:window,completionHandler:nil)
    }
    @objc private func toggleSemanticCompletion(){
#if LETTER_PERSONAL_PREVIEW
        if PersonalPreview.enabled && (!PersonalPreview.permitsAI || semanticCompletion.activePrediction){
            personal.show();return
        }
#endif
        guard localAIInterlock.permitsSemanticToggle(semanticAuthorized:semanticCompletion.isAuthorized,diagnosticBusy:diagnosticAI.isBusy,
                                                      sheetVisible:window.attachedSheet != nil) else{
            if diagnosticAI.isBusy {showDiagnosticBusy()}
            return
        }
        semanticCompletion.toggle(window:window)
    }
#if LETTER_PERSONAL_PREVIEW
    // A personal preference survives a worker's idle exit. The menu always
    // toggles that preference, but the inactive toolbar button offers to load.
    @objc private func pressPersonalPrediction(){
        if PersonalPreview.predicts && !semanticCompletion.activePrediction && !semanticCompletion.isAuthorized {
            startPersonalIfReady()
            return
        }
        togglePrediction()
    }
#endif
    @objc private func togglePrediction(){
#if LETTER_PERSONAL_PREVIEW
        if PersonalPreview.enabled {
            guard PersonalPreview.permitsAI, !semanticCompletion.isAuthorized || semanticCompletion.activePrediction else{
                personal.show();return
            }
            let on = !PersonalPreview.value(.prediction)
            PersonalPreview.set(.prediction,on)
            applyPersonal(.prediction,on)
            return
        }
#endif
        // Revocation also wins during the editor handshake or a tool pause.
        // Closing an existing grant never requires available model files.
        if semanticCompletion.activePrediction {
            semanticCompletion.stop()
            return
        }
        guard NativeSemanticCompletion.supportsPrediction,
              localAIInterlock.permitsSemanticToggle(semanticAuthorized:semanticCompletion.isAuthorized,
                  diagnosticBusy:diagnosticAI.isBusy,sheetVisible:window.attachedSheet != nil) else{return}
        if semanticCompletion.isAuthorized {
            semanticCompletion.toggle(window:window,prediction:true)
            return
        }
        guard window.isKeyWindow, NSApp.modalWindow == nil,
              (window.firstResponder as? NSTextInputClient)?.hasMarkedText() != true else { return }
        let alert=NSAlert()
        alert.messageText="本次写作启用 Qwen3 逐字续写？"
        alert.informativeText="在原生主题、标题或正文行尾确认输入后，本机模型会读取本行光标前最多 120 字。不会联网或自动下载模型。\n\n带 AI 标记的建议可能不准确。按 Tab 采纳，按 Esc 放弃，按 ⌥↓ 查看备选。未采纳的内容不会写进文稿。关闭窗口或闲置 5 分钟后停止。"
        alert.addButton(withTitle:"本次启用")
        alert.addButton(withTitle:"取消")
        alert.beginSheetModal(for:window){[weak self] answer in
            guard answer == .alertFirstButtonReturn else{return}
            // AppKit may still report the consent sheet in its completion
            // handler. Recheck the window and interlock after sheet dismissal.
            DispatchQueue.main.async { [weak self] in
                guard let self,self.window.isVisible,self.window.isKeyWindow,NSApp.modalWindow==nil,
                      (self.window.firstResponder as? NSTextInputClient)?.hasMarkedText() != true,
                      !self.semanticCompletion.isBusyForDiagnostic,
                      self.localAIInterlock.permitsSemanticToggle(semanticAuthorized:false,diagnosticBusy:self.diagnosticAI.isBusy,
                                                                sheetVisible:self.window.attachedSheet != nil) else{return}
                self.semanticCompletion.toggle(window:self.window,prediction:true)
            }
        }
    }
    @objc private func toggleSemanticExpansion(){
#if LETTER_PERSONAL_PREVIEW
        if PersonalPreview.enabled {
            guard PersonalPreview.permitsAI else{personal.show();return}
            let on = !PersonalPreview.value(.expansion)
            PersonalPreview.set(.expansion,on)
            applyPersonal(.expansion,on)
            return
        }
#endif
        semanticCompletion.toggleExpansion()
    }
    @objc private func openLocalFunctions() {
        withLocalModelTool(.function){localFunctions.open(window:window,web:web,trustedPage:page,finished:$0)}
    }
    private func openReview(_ action:LocalAIAction? = nil) {
        withLocalModelTool(.review){localAI.open(window:window,web:web,trustedPage:page,requestedAction:action,finished:$0)}
    }
    @objc private func openLocalAI() {openReview()}
    @objc private func localAIPolish() {openReview(.polish)}
    @objc private func localAISummary() {openReview(.summary)}
    @objc private func localAITitle() {openReview(.title)}
    @objc private func installWordAddin() {
        let ask=NSAlert()
        ask.messageText="安装或更新 Word 文书助手"
        ask.informativeText="功能区将增加「文书助手」。加载项从微软和项目网站载入，能读取和修改当前 Word 文稿，文稿内容在本机处理。不会关闭 Word。"
        ask.addButton(withTitle:"继续")
        ask.addButton(withTitle:"取消")
        guard ask.runModal() == .alertFirstButtonReturn else {return}
        let result=NSAlert()
        result.messageText="Word 文书助手"
        do {
            switch try WordAddin.sync(create:true) {
            case .installed,.updated,.current:
                result.informativeText="清单已就绪。保存文档并完全退出 Word 后重新打开。首次使用可从「加载项」打开「文书助手」。"
            case .unavailable,.notInstalled:
                result.informativeText="未找到 Word 配置目录或随附清单。请先安装并打开一次桌面版 Word。"
            case .other:
                result.informativeText="检测到不同的加载项或自定义注册，已保留原配置。"
            }
        } catch {
            result.informativeText="未能写入 Word 加载项目录。请确认当前账户有访问权限后重试。"
        }
        result.runModal()
    }
    @objc private func openLocalOCR(_ sender:Any?) {
        localOCR.open(in:window)
    }
    @objc private func showGuide(_ sender: Any?) {
        let id=(sender as? NSMenuItem)?.identifier?.rawValue
        if id=="logs" {
            window.makeFirstResponder(web)
            web.evaluateJavaScript("window.showLetterLog?.()",completionHandler:nil)
            return
        }
        openTopic(id=="updates" ? "updates" : id=="copyright" ? "copyright" : "home")
    }
    private func openTopic(_ anchor:String) {
        if helpBook?.open(anchor)==true {return}
        if anchor=="copyright" {
            NSApp.orderFrontStandardAboutPanel(options:[.applicationName:"工作联系函助手",
                NSApplication.AboutPanelOptionKey(rawValue:"Copyright"):"© 熊世洁   产品反馈：xiongshijie@dotmail.com"])
            return
        }
        window.makeFirstResponder(web)
        web.evaluateJavaScript(anchor=="updates" ? "letterGuide.show('updates',true)" : "letterGuide.show('home',true)", completionHandler:nil)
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
    private var closingProof=false
    private var closeTimeout: Timer?
    func window(_ window: NSWindow, willPositionSheet sheet: NSWindow, using rect: NSRect) -> NSRect {
        nativeBody?.attachment(for: sheet, in: window, proposed: rect) ?? rect
    }
    func windowShouldClose(_ sender:NSWindow) -> Bool {
        if sender === window, let browser, browser.presentingTools {
            browser.requestToolClose()
            return false
        }
        if sender === window { reviewCenter.invalidate() }
        if nativeBody?.presented == true || nativeForm?.blocksClose == true { return false }
        if officeLinks.blocksQuit {officeLinks.bringScanForQuit();return false}
        if approvedClose {return true}
        if sender === window, let browser, browser.loaded, !browser.visible {
            returnToDocuments()
            return false
        }
        if closeCheck == nil {DispatchQueue.main.async {NSApp.terminate(nil)}}
        return false
    }
    func applicationShouldTerminate(_ sender:NSApplication) -> NSApplication.TerminateReply {
        if let browser, browser.presentingTools {
            browser.requestToolClose()
            return .terminateCancel
        }
        reviewCenter.invalidate()
        if nativeBody?.presented == true || nativeForm?.blocksClose == true { return .terminateCancel }
        if officeLinks.blocksQuit {officeLinks.bringScanForQuit();return .terminateCancel}
        if approvedClose {return .terminateNow}
        if closeCheck != nil {return .terminateLater}
        if closingProof {return .terminateCancel}
        if transfers.proofInProgress {
            let prompt=NSAlert()
            prompt.messageText="后台仍在校验这份文稿"
            prompt.informativeText="可以继续编辑，或取消本次校验。取消后会等办公软件结束当前步骤，清理临时副本，再检查草稿保存情况。"
            prompt.addButton(withTitle:"继续编辑")
            prompt.addButton(withTitle:"取消校验并退出")
            guard prompt.runModal() == .alertSecondButtonReturn else {return .terminateCancel}
            closingProof=true
            web?.evaluateJavaScript("proofCenter.cancel()",completionHandler:nil)
            transfers.cancelProof()
            Task { @MainActor [weak self] in
                guard let self else {return}
                while self.transfers.proofInProgress {
                    try? await Task.sleep(nanoseconds:150_000_000)
                }
                self.closingProof=false
                NSApp.terminate(nil)
            }
            return .terminateCancel
        }
        guard let web,web.url != nil else {return confirmClose() ? .terminateNow : .terminateCancel}
        let token=UUID()
        closeCheck=token
        // terminateLater runs a modal event loop. Its timeout cannot depend
        // on a normal-mode timer or a reply from a stalled WebContent process.
        let timer=Timer(timeInterval:12,target:self,selector:#selector(quitTimedOut(_:)),userInfo:token,repeats:false)
        closeTimeout=timer
        RunLoop.main.add(timer,forMode:.modalPanel)
        RunLoop.main.add(timer,forMode:.default)
        web.callAsyncJavaScript("if(window.letterDocumentCenter?.state().loaded===false)return '';return await window.letterFinishWrites()",arguments:[:],in:nil,in:.page) { [weak self] result in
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
        approvedClose=allowed && browser?.presentingTools != true && !transfers.proofInProgress && !officeLinks.blocksQuit && confirmClose()
        if officeLinks.blocksQuit {officeLinks.bringScanForQuit()}
        NSApp.reply(toApplicationShouldTerminate:approvedClose)
    }
    func applicationDidBecomeActive(_ notification: Notification) {
#if LETTER_PERSONAL_PREVIEW
        if PersonalPreview.enabled {
            if openedPersonal {personal.scheduleVersionCheck()}
            return
        }
#endif
        updates.activated()
    }
    func applicationWillTerminate(_ notification: Notification) {
        nativeBody?.pageLost(); nativeForm?.pageLost()
        localAIInterlock.close()
        officeLinks.stop()
        docKind.stop()
        semanticCompletion.stop()
        localFunctions.stop()
        if let helpBook {NSApp.unregisterUserInterfaceItemSearchHandler(helpBook)}
        quickLook.stop()
        diagnosticAI.stop()
        thumbnails.stop()
        fileIntegrity.stop()
        finishStartup(false);cancelPDF();transfers.cancelProof();peers.finish();vault.stopWatching();filingSQLite.stop()
#if LETTER_PERSONAL_PREVIEW
        personalStart=UUID()
        if PersonalPreview.enabled {return}
#endif
        updates.applyOnExit()
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        browser?.navigation()
#if LETTER_PERSONAL_PREVIEW
        openedPersonal=false
        personalStart=UUID()
        personal.didLosePage()
#endif
        if webView===web { reviewCenter.invalidate(); nativeBody?.pageLost(); nativeForm?.pageLost() }
        semanticCompletion.stop()
        diagnosticAI.stop()
        os_log("Letter WebContent process terminated",type:.error)
        thumbnails.stop()
        finishStartup(false);cancelPDF();transfers.cancelProof();peers.finish();vault.suspendTransfer();filingSQLite.stop()
    }
    @objc private func showLanguageReview() {languageTool.open(for:window)}
    @objc private func showSpeechTool() {speechTool.open(for:window)}
    @objc private func showSpotlightTitles() {spotlightTool.open(for:window)}
    func application(_ application:NSApplication,continue userActivity:NSUserActivity,restorationHandler:@escaping ([NSUserActivityRestoring])->Void)->Bool {
        guard let window, NativeSpotlightTool.registryID(Bundle.main.bundleIdentifier) != nil else {return false}
        return spotlightTool.continueActivity(userActivity,for:window)
    }
    func application(_ application:NSApplication,open urls:[URL]) {
        guard urls.count==1, let url=urls.first, url.isFileURL,
              ["json","docx","dotx","txt","md","pdf","ofd"].contains(url.pathExtension.lowercased()) else {
            NSSound.beep();return
        }
        guard let browser else {
            if launchDocument == nil {launchDocument=url} else {NSSound.beep()}
            return
        }
        guard nativeBody?.presented != true, nativeForm?.blocksClose != true, !exportingPDF,
              !transfers.proofInProgress, !officeLinks.blocksQuit, closeCheck == nil else {NSSound.beep();return}
        presentEditorWindow()
        browser.receiveSelection(url)
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool { true }
    func webView(_ view:WKWebView,createWebViewWith configuration:WKWebViewConfiguration,
                 for action:WKNavigationAction,windowFeatures:WKWindowFeatures)->WKWebView? {
        browser?.detach(view,configuration,action)
    }
    func webView(_ webView:WKWebView, decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping (WKNavigationActionPolicy)->Void) {
        if action.targetFrame==nil {
            decisionHandler(browser?.permitsDetach(webView,action)==true ? .allow : .cancel)
        } else {
            decisionHandler(action.request.url?.resolvingSymlinksInPath() == page.resolvingSymlinksInPath() ? .allow : .cancel)
        }
    }
    func webView(_ webView:WKWebView,runOpenPanelWith parameters:WKOpenPanelParameters,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping ([URL]?)->Void) {
        let panel=NSOpenPanel()
        panel.canChooseDirectories=false
        panel.allowsMultipleSelection=parameters.allowsMultipleSelection
        let trusted = webView === web && frame.isMainFrame && transfers.acceptsPage(webView.url)
        panel.beginSheetModal(for:window) { [weak self] response in
            let selected = response == .OK ? panel.urls : nil
            guard trusted, let browser=self?.browser else { completionHandler(selected);return }
            Task { @MainActor in
                await browser.stageEditorChoice(selected?.count == 1 ? selected?.first : nil)
                completionHandler(selected)
            }
        }
    }
    func webView(_ webView:WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping (Bool)->Void) {
        let alert=NSAlert()
        alert.messageText=message
        let owner = nativeBody?.pdfOwner
        let label = owner == nil ? nil : nativeBody?.pdfText
        alert.addButton(withTitle:label?("继续") ?? "继续")
        alert.addButton(withTitle:label?("取消") ?? "取消")
        guard let parent = owner ?? window, parent.attachedSheet == nil else {
            completionHandler(false); return
        }
        alert.beginSheetModal(for:parent){ response in completionHandler(response == .alertFirstButtonReturn) }
    }
    // Capture each measured page once. Print pagination in a WKWebView can reflow fixed
    // controls and produce blank output. Use the existing A4 preview as the page boundary.
    private var exportingPDF=false
    private var pdfPanel:NSSavePanel?
    private var pdfCleanup: UUID?
    private var pdfTask:Task<Void,Never>?
    private var awaitingPDF:(id:UUID,cancel:()->Void)?
    private var archiveFailed=false
    private func cancelPDF(){
        pdfCleanup=nil
        pdfTask?.cancel();pdfTask=nil
        let pending=awaitingPDF
        awaitingPDF=nil;pending?.cancel()
        let panel=pdfPanel
        pdfPanel=nil;exportingPDF=false
        panel?.cancel(nil)
        nativeBody?.endPDF()
    }
    private func endPDFRequest(_ script: String) {
        // Keep the export slot until the current page confirms cleanup. A late
        // reply cannot resume TextKit on a new document, even in the same web view.
        let owner = nativeBody?.pdfOwner
        let request = UUID()
        pdfCleanup = request
        exportingPDF = true
        let released = ";!filing.printing && !pdfPosition && !document.body.classList.contains('pdfCapture') && !document.documentElement.classList.contains('pdfCapture')"
        web.evaluateJavaScript(script + released) { [weak self] value, error in
            guard let self, self.pdfCleanup == request else { return }
            if error == nil, value as? Bool == true {
                self.finishPDFCleanup(request, owner: owner, restored: true)
                return
            }
            // Retry only the idempotent view restoration. Never reissue a save.
            self.web.evaluateJavaScript("if(filing.printing)filing.finishPDF(false);restorePDFView()" + released) { [weak self] retry, problem in
                self?.finishPDFCleanup(request, owner: owner, restored: problem == nil && retry as? Bool == true)
            }
        }
    }
    private func finishPDFCleanup(_ request: UUID, owner: NSWindow?, restored: Bool) {
        guard pdfCleanup == request else { return }
        pdfCleanup = nil
        exportingPDF = false
        guard let owner, nativeBody?.pdfOwner === owner else { return }
        if restored { nativeBody?.endPDF() }
        else { nativeBody?.pageLost() } // Retain a copyable, read-only recovery buffer.
    }
    private func printDocument(_ title:String, owner:NSWindow? = nil) {
        guard !exportingPDF else {return}
        guard let parent = owner ?? window, parent.attachedSheet == nil,
              owner == nil || (owner === nativeBody?.pdfOwner && parent.sheetParent === window) else {
            endPDFRequest("filing.finishPDF(false);globalThis.letterLog?.measure?.('PDF','chooseFile')?.('PDF_CANCEL')")
            return
        }
        exportingPDF=true
        let panel=NSSavePanel()
        pdfPanel=panel
        panel.nameFieldStringValue=String(title.prefix(70)).replacingOccurrences(of:"/",with:"-").replacingOccurrences(of:":",with:"-")+".pdf"
        panel.allowedContentTypes=[.pdf]
        panel.isExtensionHidden=false
        panel.beginSheetModal(for:parent) { [weak self] response in
            guard let self=self,self.pdfPanel===panel else {return}
            if let owner, owner !== self.nativeBody?.pdfOwner || owner.sheetParent !== self.window {
                self.cancelPDF()
                return
            }
            self.pdfPanel=nil
            if response == .OK, let target=panel.url { self.createPDF(target) }
            else {
                self.endPDFRequest("filing.finishPDF(false);globalThis.letterLog?.measure?.('PDF','chooseFile')?.('PDF_CANCEL')")
            }
        }
    }
    private func finishPDF(_ ok:Bool) {
        let script:String
        if !ok {script="filing.finishPDF(false);finishPDF(false)"}
        else if archiveFailed {
            script="filing.finishPDF(false);finishPDF(true);notify('PDF 已保存，未能确认归档。请保留文件并检查发文台账。')"
        } else {script="finishPDF(true);notify('PDF 已保存并归档，可在发文台账中查看。')"}
        endPDFRequest(script)
    }
    private func createPDF(_ target:URL) {
        guard pdfTask==nil else {return}
        let total=NativeStage("PDFExport")
        let before:String
        do {before=try NativeWriter.identity(target)}
        catch {total.end(false);finishPDF(false);NSAlert(error:error).beginSheetModal(for:nativeBody?.pdfOwner ?? window,completionHandler:nil);return}
        pdfTask=Task { @MainActor [weak self] in
            guard let self else {total.end(false);return}
            do {
                try Task.checkCancellation()
                let dims=try await self.preparePDF()
                let size=CGSize(width:dims[1],height:dims[2])
                let assembly=PDFAssembly()
                for index in 0..<dims[0] {
                    // No overlapping captures on the same WKWebView, and no
                    // unbounded array of page data waiting for PDFKit.
                    try Task.checkCancellation()
                    let page=try await self.capturePage(index,size:size)
                    try await assembly.append(page,at:index)
                }
                let bytes=try await assembly.finish(count:dims[0])
                try Task.checkCancellation()
                guard await self.pdfReply("return !filing.printChanged && !!pdfPosition ? 1 : 0",[:])==1 else {
                    throw PDFRenderError.layout
                }
                try Task.checkCancellation()
                let sha=try await self.savePDF(target,bytes:bytes,expecting:before)
                try Task.checkCancellation()
                let archived=await self.archivePDF(bytes,name:target.lastPathComponent,sha:sha,encoder:assembly)
                try Task.checkCancellation()
                total.end(archived)
                self.pdfTask=nil
                self.archiveFailed = !archived
                self.finishPDF(true)
            } catch {
                total.end(false)
                guard !Task.isCancelled else {return}
                self.pdfTask=nil
                self.finishPDF(false)
                if !(error is PDFRenderError) {NSAlert(error:error).beginSheetModal(for:self.nativeBody?.pdfOwner ?? self.window,completionHandler:nil)}
            }
        }
    }
    // Task.cancel() alone cannot resume a continuation when WebContent dies.
    // Finish the one outstanding request, ignoring a late reply after restart.
    private func webPDF<T:Sendable>(archiveTimeout:Bool=false,_ start: (@escaping @MainActor @Sendable (Result<T,Error>)->Void)->Void)async throws->T {
        try Task.checkCancellation()
        guard awaitingPDF==nil else {throw PDFRenderError.page}
        let id=UUID()
        return try await withCheckedThrowingContinuation { continuation in
            awaitingPDF=(id,{continuation.resume(throwing:CancellationError())})
            if archiveTimeout {
                // PDF is already on disk. A suspended storage request must not
                // trap the editor in print mode or trigger a duplicate write.
                DispatchQueue.main.asyncAfter(deadline:.now()+20){[weak self] in
                    guard let self,self.awaitingPDF?.id==id else {return}
                    let pending=self.awaitingPDF
                    self.awaitingPDF=nil
                    pending?.cancel()
                }
            }
            start { [weak self] result in
                guard self?.awaitingPDF?.id==id else {return}
                self?.awaitingPDF=nil
                continuation.resume(with:result)
            }
        }
    }
    private func preparePDF()async throws->[Int] {
        let stage=NativeStage("PDFPrepare")
        var ready=false
        defer {stage.end(ready)}
        let dimensions:[Int]=try await webPDF { reply in
            web.callAsyncJavaScript("return await beginPDF(true)",arguments:[:],in:nil,in:.page){ result in
                guard case .success(let value)=result,let dims=value as? [Int],dims.count==3,dims[0]>0,
                      (dims[1]==595 && dims[2]==842) || (dims[1]==516 && dims[2]==647) || (dims[1]==842 && dims[2]==595) else {
                    reply(.failure(PDFRenderError.layout));return
                }
                reply(.success(dims))
            }
        }
        ready=true
        return dimensions
    }
    private func capturePage(_ index:Int,size:CGSize)async throws->Data {
        let config=WKPDFConfiguration()
        config.rect=CGRect(origin:CGPoint(x:0,y:CGFloat(index)*size.height),size:size)
        let stage=NativeStage("PDFCapturePage")
        var captured=false
        defer {stage.end(captured)}
        let data:Data=try await webPDF { reply in
            web.createPDF(configuration:config){ result in
                reply(result.mapError {_ in PDFRenderError.page as Error})
            }
        }
        captured=true
        return data
    }
    private func savePDF(_ target:URL,bytes:Data,expecting:String)async throws->String {
        let stage=NativeStage("PDFSave")
        var saved=false
        defer {stage.end(saved)}
        let sha=try await NativeWriter().save(target,bytes:bytes,expecting:expecting)
        saved=true
        return sha
    }
    private func pdfReply(_ text:String,_ args:[String:Any])async->Int? {
        try? await webPDF(archiveTimeout:true) { reply in
            web.callAsyncJavaScript(text,arguments:args,in:nil,in:.page) { result in
                reply(result.map {$0 as? Int})
            }
        }
    }
    private func archivePDF(_ bytes:Data,name:String,sha:String,encoder:PDFAssembly)async->Bool {
        let stage=NativeStage("PDFArchive")
        var confirmed=false
        defer {stage.end(confirmed)}
        // An accepted transfer only enqueues the IndexedDB transaction.
        // Inspect this save's result without sending any archive rows to Swift.
        let begin="""
            if(!filing.printing)return -1;
            const prior=new Set(filing.failures.keys());
            """
        let verify="""
            await filing.flush();
            const failed=[...filing.failures].some(([id,item])=>!prior.has(id)&&item.diskSha===sha);
            return !filing.printing&&!failed ? 1 : -1;
            """
        let token=transfers.offer(bytes)
        let response=await pdfReply(begin+"if(!await filing.receivePDF(token,name,length,sha))return 0;"+verify,
            ["token":token,"name":name,"length":bytes.count,"sha":sha])
        transfers.release(token)
        // Fall back only when the binary transfer was explicitly declined.
        // An uncertain reply might follow a commit and must never duplicate it.
        if response==0 {
            for (index,offset) in stride(from:bytes.startIndex,to:bytes.endIndex,by:NativeWriter.maxChunk).enumerated() {
                guard !Task.isCancelled else {return false}
                let end=min(offset+NativeWriter.maxChunk,bytes.endIndex)
                let raw=await encoder.encode(bytes[offset..<end])
                guard await pdfReply("return filing.pdfData(data,index)===length ? 1 : 0",
                    ["data":raw,"index":index,"length":end-offset])==1 else {return false}
            }
            confirmed=await pdfReply(begin+"filing.finishPDF(true,name,count,sha);"+verify,
                ["name":name,"count":bytes.count,"sha":sha])==1
        } else {confirmed=response==1}
        return confirmed
    }
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage) {
        guard message.frameInfo.isMainFrame,web.url?.resolvingSymlinksInPath()==page.resolvingSymlinksInPath() else { return }
#if compiler(>=6.2)
        if #available(macOS 26, *), message.name=="letterCenter" {
            if message.webView===web, let payload=message.body as? [String:Any] { browser?.receive(payload) }
            return
        }
        if #available(macOS 26, *), message.name=="letterDesktop" {
            if let payload=message.body as? [String:Any] { (desktop as? MacWorkspace)?.receive(payload) }
            return
        }
#endif
        if message.name=="nativeGuide" {
            if let key=message.body as? String,["home","updates","copyright"].contains(key){openTopic(key)}
            return
        }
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
        let startup=NativeStage.enabled ? NativeStage("StartupToEditable"):nil
        let app=NSApplication.shared
        let handler=LetterApp()
        handler.startup=startup
        app.setActivationPolicy(.regular)
        app.delegate=handler
        withExtendedLifetime(handler) { app.run() }
    }
}
