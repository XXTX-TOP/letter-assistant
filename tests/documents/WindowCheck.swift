#if DOCUMENT_SESSION_FIXTURE
import AppKit
import WebKit
import PDFKit
import UniformTypeIdentifiers

@MainActor private final class MenuAction:NSObject {
    let title:String
    weak var menu:NSMenu?
    var fired=false
    init(_ title:String) {self.title=title}
    func schedule(_ menu:NSMenu) {
        self.menu=menu
        let timer=Timer(timeInterval:0.08,target:self,selector:#selector(fire),userInfo:nil,repeats:false)
        RunLoop.main.add(timer,forMode:.eventTracking)
    }
    @objc private func fire() {
        guard let menu else {return}
        fired=true
        if !title.isEmpty,let item=menu.item(withTitle:title) {
            menu.performActionForItem(at:menu.index(of:item))
        }
        menu.cancelTrackingWithoutAnimation()
    }
}

// One disposable sandbox, synthetic text and images only. No input simulation
// outside our own WKWebView and no external apps, services or account checks.
@MainActor enum WindowCheck {
    enum CheckError: Error { case failed(String) }
    static var stage = "startup"
    static var writes = 0
    static let startTick = DispatchTime.now().uptimeNanoseconds
    static func trace(_ value: String, operation: NSDocument.SaveOperationType? = nil) {
        if value.hasPrefix("capture for save") { writes += 1 }
        if let operation {
            stage = value + " (" + String(operation.rawValue) + ")"
        } else { stage = value }
        let origin = startTick
        let ms = Double(DispatchTime.now().uptimeNanoseconds &- origin)/1e6
        print("STAGE", String(format: "%.2fms", ms), Thread.isMainThread ? "main" : "worker", stage)
        fflush(stdout)
    }
    static func fail(_ reason: String) -> Never {
        FileHandle.standardError.write(Data(("FAIL " + reason + "\n").utf8))
        exit(1)
    }
    static func start() {
        guard Bundle.main.bundleIdentifier?.hasPrefix("com.xxtx.letter-assistant.lab.documents.check.") == true else {
            fail("Fixture requires a fresh sandbox identifier")
        }
        DispatchQueue.main.asyncAfter(deadline: .now()+55) {
            fail("Fixture timeout at " + stage + ", sheet=" + String(NSApp.windows.contains { $0.attachedSheet != nil }))
        }
        // A blocked run loop cannot fire its own timer. The most recent
        // flushed STAGE identifies the operation even in this failure path.
        DispatchQueue.global(qos:.utility).asyncAfter(deadline:.now()+60) {
            FileHandle.standardError.write(Data("FAIL wall timeout after 60s, check last STAGE\n".utf8))
            Darwin._exit(76)
        }
        Task { @MainActor in
            do {
                try await check()
                print("PASS Mac document fixture")
                exit(0)
            } catch {
                let ns = error as NSError
                fail(String(describing: error) + " " + ns.localizedDescription + " " +
                     (ns.userInfo["WKJavaScriptExceptionMessage"] as? String ?? ""))
            }
        }
    }
    static func expect(_ value: Bool, _ label: String) throws {
        if !value { throw CheckError.failed(label) }
    }
    static func pause(_ ms: UInt64 = 25) async throws { try await Task.sleep(nanoseconds: ms*1_000_000) }
    static func make(_ source: Data? = nil, kind: String = "") async throws -> (OfficeDocument,DocumentWindow) {
        let manager = NSDocumentController.shared
        guard let doc = try manager.makeUntitledDocument(ofType: DocumentData.type) as? OfficeDocument
        else { throw CheckError.failed("NSDocument class registration") }
        if let source { try doc.read(from:source, ofType: DocumentData.type) }
        doc.initialTemplate = kind
        manager.addDocument(doc)
        doc.makeWindowControllers()
        guard let ui = doc.windowControllers.first as? DocumentWindow else { throw CheckError.failed("Editor") }
        ui.window?.setContentSize(NSSize(width:1220,height:790))
        doc.showWindows()
        for _ in 0..<240 {
            if ui.checkReady { return (doc,ui) }
            try await pause()
        }
        let log = try? await ui.evaluate("return [document.readyState,typeof letterDoc,typeof projectUI,typeof getDraft,typeof $,!!document.body.inert].join(',')")
        throw CheckError.failed("Startup " + String(describing: log))
    }
    static func temp() throws -> URL {
        // Run only in the lab container. Exercise a normal editable location
        // and never suppress AppKit's autosaving safety check for temporary files.
        let support = try FileManager.default.url(for:.applicationSupportDirectory, in:.userDomainMask,
                                                  appropriateFor:nil, create:false)
        guard let id=Bundle.main.bundleIdentifier,
              support.pathComponents.contains(id), support.pathComponents.contains("Containers")
        else {throw CheckError.failed("Missing isolated app container")}
        let folder=support.appendingPathComponent("Check-"+UUID().uuidString)
        try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
        return folder
    }
    static func sample(_ folder:URL,_ i:Int) throws -> URL {
        let url=folder.appendingPathComponent("Figure-\(i).png")
        // A single incompressible image exercises at least two transport chunks.
        var pixels=[UInt8](repeating:255,count:320*192*4)
        var value:UInt32=UInt32(1234+i)
        for n in stride(from:0,to:pixels.count,by:4) {
            value = value &* 1664525 &+ 1013904223
            for j in 0...2 {
                pixels[n+j] = i==1 ? UInt8(truncatingIfNeeded:value>>((j+1)*8)) : UInt8((i*47+j*31)%255)
            }
        }
        let data=Data(pixels) as CFData
        guard let source=CGDataProvider(data:data),let image=CGImage(width:320,height:192,bitsPerComponent:8,
              bitsPerPixel:32,bytesPerRow:320*4,space:CGColorSpaceCreateDeviceRGB(),
              bitmapInfo:CGBitmapInfo(rawValue:CGImageAlphaInfo.last.rawValue),provider:source,decode:nil,
              shouldInterpolate:false,intent:.defaultIntent),
              let sink=CGImageDestinationCreateWithURL(url as CFURL,UTType.png.identifier as CFString,1,nil)
        else {throw CheckError.failed("synthetic PNG")}
        CGImageDestinationAddImage(sink,image,nil)
        try expect(CGImageDestinationFinalize(sink),"commit synthetic PNG")
        return url
    }
    static func checkScan() async throws {
        var media=CGRect(x:0,y:0,width:180,height:270)
        let bytes=NSMutableData()
        guard let out=CGDataConsumer(data:bytes),let context=CGContext(consumer:out,mediaBox:&media,nil)
        else {throw CheckError.failed("synthetic PDF")}
        for n in 0...1 {
            context.beginPDFPage(nil)
            context.setFillColor(gray:CGFloat(n),alpha:1);context.fill(media)
            context.endPDFPage()
        }
        context.closePDF()
        let pages=try await AttachmentImages.shared.camera(bytes as Data,isPDF:true)
        try expect(pages.count==2 && pages[0].mime=="jpeg" && pages[0].bytes != pages[1].bytes,"scan handling")
        let op=try DocumentPrint.operation(bytes as Data,pages:2,name:"Fixture")
        try expect(op.showsPrintPanel && op.printPanel.options.contains(.showsPageRange),"print preview")
        do {
            _ = try DocumentPrint.operation(bytes as Data,pages:3,name:"Fixture")
            throw CheckError.failed("print accepted wrong page count")
        } catch DocumentIssue.printFailed {}
        print("PASS two synthetic scan pages and print descriptor only")
    }
    static func snapshot(_ ui:DocumentWindow) async throws -> [String:Any] {
        guard let state=try await ui.evaluate("return letterFocus.snapshot()") as? [String:Any],
              state["id"] is Int else {throw CheckError.failed("menu state")}
        return state
    }
    static func nativeMenu(_ ui:DocumentWindow) async throws {
        guard CommandLine.arguments.contains("--ime") else { return }
        guard let window=ui.window,let button=window.toolbar?.items.first(where:{$0.itemIdentifier.rawValue=="bodyStyle"})?.view as? NSButton
        else {throw CheckError.failed("format toolbar button")}
        window.makeKeyAndOrderFront(nil)
        try await pause(60)
        try expect(window.isKeyWindow,"fixture key window")
        for name in ["", "标红", "清除格式"] {
            let selection=MenuAction(name)
            ui.focus.checkMenu=selection.schedule
            let before=try await ui.evaluate("return letterDoc.generation") as! Int
            button.performClick(nil)
            for _ in 0..<50 {
                if !ui.focus.busy {break}
                try await pause()
            }
            ui.focus.checkMenu=nil
            try await pause(80)
            try expect(selection.fired && !ui.focus.busy,"AppKit menu not presented")
            let current=try await ui.evaluate("""
            const area=$('body');
            return area===document.activeElement && area.selectionStart===2 && area.selectionEnd===4 &&
             area.selectionDirection==='backward' && letterDoc.generation===before+delta;
            """,["before":before,"delta":name.isEmpty ? 0:1])
            try expect(current as? Bool == true,"format focus/generation after menu "+name)
            try expect(button.toolTip?.contains("红色")==((name=="标红")),"live style button "+name)
        }
        print("PASS native popup, cancellation, live red and clear, reverse selection")
    }
    static func fileReopen(_ url:URL,expected:Data) async throws {
        let doc:NSDocument=try await withCheckedThrowingContinuation { c in
            NSDocumentController.shared.openDocument(withContentsOf:url,display:true) { doc,open,error in
                if let error { c.resume(throwing:error) }
                else if let doc,!open { c.resume(returning:doc) }
                else { c.resume(throwing:CheckError.failed("file was not reopened")) }
            }
        }
        defer {doc.close()}
        guard let actual=doc as? OfficeDocument,let ui=actual.windowControllers.first as? DocumentWindow
        else {throw CheckError.failed("reopened document class")}
        for _ in 0..<200 {
            if ui.checkReady { break }
            try await pause()
        }
        let reopened=try await actual.copySource()
        try expect(try JSONSerialization.jsonObject(with:expected) as! NSDictionary == JSONSerialization.jsonObject(with:reopened) as! NSDictionary,"disk reopen")
        try expect(actual.fileURL?.lastPathComponent==url.lastPathComponent && !actual.isDocumentEdited,"wrong file URL or spurious edit")
        print("PASS native close and file reopen")
        trace("system autosaving safety check")
        try actual.checkAutosavingSafety()
        let note="附加一行自动保存验证。"
        trace("input after reopen")
        _ = try await ui.evaluate("$('body').value+='\\n'+note;$('body').dispatchEvent(new Event('input',{bubbles:true}));return true",["note":note])
        try await pause()
        try expect(actual.isDocumentEdited,"typing after reopen")
        trace("request in-place autosave")
        try await withCheckedThrowingContinuation { (c:CheckedContinuation<Void,Error>) in
            actual.autosave(withImplicitCancellability:false) { error in
                if let error {c.resume(throwing:error)} else {c.resume()}
            }
        }
        trace("verify autosave on disk")
        let json=try JSONSerialization.jsonObject(with:Data(contentsOf:url)) as! [String:Any]
        try expect((json["body"] as? String)?.hasSuffix(note)==true && !actual.hasUnautosavedChanges,"in-place autosave")
        // Keep the synthetic fixture in the state used for Word comparison.
        _ = try await ui.evaluate("$('body').value=$('body').value.slice(0,-note.length-1);$('body').dispatchEvent(new Event('input',{bubbles:true}));return true",["note":note])
        try await pause()
        try await save(actual,to:url,operation:.saveOperation)
        try expect(try JSONSerialization.jsonObject(with:expected) as! NSDictionary == JSONSerialization.jsonObject(with:Data(contentsOf:url)) as! NSDictionary,"save original back")
        print("PASS native in-place autosave and explicit save")
    }
    static func proof(_ ui:DocumentWindow,to url:URL) async throws -> [String] {
        let args=try await ui.evaluate("""
        filing.beginPDF(getDraft(),model());
        return await beginPDF(true);
        """)
        guard let size=args as? [Int],size.count==3,(2...12).contains(size[0]),size[1]==595,size[2]==842
        else {throw CheckError.failed("A4 print geometry "+String(describing:args))}
        let document=PDFDocument()
        for index in 0..<size[0] {
            let config=WKPDFConfiguration()
            config.rect=CGRect(x:0,y:index*size[2],width:size[1],height:size[2])
            let bytes:Data=try await withCheckedThrowingContinuation { c in
                ui.checkWeb.createPDF(configuration:config) { c.resume(with:$0) }
            }
            guard let source=PDFDocument(data:bytes),source.pageCount==1,let page=source.page(at:0)
            else {throw CheckError.failed("A4 PDF capture")}
            document.insert(page,at:index)
        }
        let stable=try await ui.evaluate("const ok=!filing.printChanged;filing.finishPDF(false);finishPDF(null);return ok")
        try expect(stable as? Bool == true && document.write(to:url),"PDF assembly")
        guard let pdf=PDFDocument(url:url),pdf.pageCount==size[0] else {throw CheckError.failed("PDF readback")}
        let pages=(0..<pdf.pageCount).map {pdf.page(at:$0)?.string?.filter{!$0.isWhitespace} ?? ""}
        let text=pages.joined()
        try expect(!pages.contains("") && !text.contains("展开编辑") && !text.contains("有未保存的修改") &&
                   text.contains("示例收文部门") && text.contains("合成附图4") && text.contains("测试分部"),"A4 missing content or visible controls")
        return pages
    }
    static func attach(_ ui:DocumentWindow,_ folder:URL) async throws {
        let files=try (1...4).map {try sample(folder,$0)}
        let state=try await snapshot(ui)
        let styles=ui.focus.styles(state),clip=ui.focus.attachments(state)
        try expect(styles.item(withTitle:"加粗") != nil && styles.item(withTitle:"列表")?.submenu?.numberOfItems==3,"style items")
        try expect(clip.item(withTitle:"选取照片…") != nil && clip.item(withTitle:"附加文件（仅列名称）…") != nil,"clip items")
        try expect(!clip.items.contains { item in ["录音","视频","速绘"].contains { item.title.contains($0) } },
                   "unavailable media command")
        var full=state
        full["newGroup"]=false
        try expect(ui.focus.attachments(full).item(withTitle:"选取照片…")==nil,"stale photo availability")
        let bad=state["id"] as! Int
        let before=try await ui.evaluate("return letterDoc.generation") as! Int
        do {
            try await ui.focus.insert(count:2,id:bad) { offset in
                if offset==1 {return BodyPicture(bytes:Data("not a photo".utf8),mime:"png")}
                return try await AttachmentImages.shared.original(files[0])
            }
            throw CheckError.failed("bad photo accepted")
        } catch BodyAttachmentError.invalid {}
        try expect(try await ui.evaluate("return !letterFocus.release(id)&&!blocks.length&&letterDoc.generation===g",
                                       ["id":bad,"g":before]) as? Bool == true,"partial batch committed")
        let cancelled=try await snapshot(ui)["id"] as! Int
        do {
            try await ui.focus.insert(count:2,id:cancelled) { offset in
                if offset==1 { throw CancellationError() }
                return try await AttachmentImages.shared.original(files[0])
            }
            throw CheckError.failed("cancelled batch committed")
        } catch is CancellationError {}
        try expect(try await ui.evaluate("return !blocks.length&&letterDoc.generation===g&&document.activeElement===$('body')",
                                       ["g":before]) as? Bool == true,"interrupted import")
        let id=try await snapshot(ui)["id"] as! Int
        try await ui.focus.insert(count:4,id:id) {try await AttachmentImages.shared.original(files[$0])}
        for i in 0..<4 {
            let next=try await snapshot(ui)["id"] as! Int
            try expect(try await ui.evaluate("return letterFocus.caption(id,i,text)",["id":next,"i":i,"text":"合成附图\(i+1)"]) as? Bool == true,"caption")
        }
        let names=try await snapshot(ui)["id"] as! Int
        try await ui.focus.names(["测试清单.pdf","示例视频.mov"],id:names)
        let ok=try await ui.evaluate("""
        await bodyCheck.toggle();
        $('materials').children[1].querySelector('.up').click();
        return getDraft().blocks.map(b=>b.caption).join(',')==='合成附图2,合成附图1,合成附图3,合成附图4'&&
         getDraft().attachment==='测试清单.pdf\\n示例视频.mov'&&getDraft().blocks.length===4;
        """)
        try expect(ok as? Bool == true,"caption order")
        print("PASS invalid image rollback, four images, labels and reorder")
    }
    static func save(_ doc:OfficeDocument,to url:URL,operation:NSDocument.SaveOperationType) async throws {
        try await withCheckedThrowingContinuation { (c:CheckedContinuation<Void,Error>) in
            doc.save(to:url,ofType:DocumentData.type,for:operation) { error in
                if let error {c.resume(throwing:error)} else {c.resume()}
            }
        }
    }
    // Check actionable controls in window coordinates. No window captures,
    // simulated backing scale or changes to the runner's display settings.
    static func toolbarBounds(_ ui:DocumentWindow) throws {
        guard let window=ui.window, let bar=window.toolbar, bar.isVisible,
              let visible=bar.visibleItems else { throw CheckError.failed("hidden toolbar") }
        let names=["bodyBack","bodyStatus","bodyStyle","bodyClip"]
        var bounds=[NSRect]()
        for name in names {
            guard let item=visible.first(where:{$0.itemIdentifier.rawValue==name}),
                  let view=item.view,view.window===window,!view.isHiddenOrHasHiddenAncestor
            else { throw CheckError.failed("overflow or missing "+name) }
            let rect=view.convert(view.bounds,to:nil)
            let limit=NSRect(origin:.zero,size:window.frame.size).insetBy(dx:-1,dy:-1)
            try expect(limit.contains(rect) && !rect.isEmpty,"clipped "+name)
            if name=="bodyStatus" {
                guard let label=view as? NSTextField else {throw CheckError.failed("save label")}
                try expect(label.stringValue==ui.saveStatus && label.fittingSize.width<=rect.width+1,"stale or clipped save label")
            } else {
                guard let button=view as? NSButton else {throw CheckError.failed("button "+name)}
                try expect(button.isEnabled && button.refusesFirstResponder && button.toolTip?.isEmpty==false &&
                           rect.width>=20 && rect.height>=18 && button.fittingSize.width<=rect.width+1,
                           "unusable "+name)
            }
            try expect(!bounds.contains(where:{$0.intersects(rect.insetBy(dx:0.5,dy:0.5))}),"overlap "+name)
            bounds.append(rect)
        }
        try expect(bounds[0].midX<bounds[1].midX && bounds[1].midX<bounds[2].midX &&
                   bounds[2].midX<bounds[3].midX,"toolbar order")
        print("PASS toolbar size",window.frame.size,"actual scale",window.backingScaleFactor,"controls",bounds)
    }
    static func checkResize(_ ui:DocumentWindow,doc:OfficeDocument) async throws {
        guard let window=ui.window else {throw CheckError.failed("no window to resize")}
        trace("shrink expanded draft and return")
        let frame=window.frame,original=window.toolbar,generation=doc.content.generation,count=writes
        defer { window.setFrame(frame,display:true,animate:false) }
        _ = try await ui.evaluate("return await bodyCheck.enterForResize()")
        try toolbarBounds(ui)
        let small=NSRect(origin:frame.origin,size:window.minSize)
        window.setFrame(small,display:true,animate:false)
        try await pause(80)
        try expect(abs(window.frame.width-small.width)<2,"window did not shrink to minimum")
        let expanded=try await ui.evaluate("return JSON.stringify(await bodyCheck.edge(true))")
        if let split=window.contentViewController as? NSSplitViewController,split.splitViewItems.count==3 {
            try expect(split.splitViewItems[0].isCollapsed && split.splitViewItems[2].isCollapsed,"panels visible while expanded")
        }
        try toolbarBounds(ui)
        let back=try await ui.evaluate("await bodyCheck.toggle();return JSON.stringify(await bodyCheck.edge(false))")
        try expect(ui.checkWeb.bounds.width>=765-1,"sidebar displaced the editor")
        try expect(window.toolbar===original && abs(window.frame.width-small.width)<2,"resizing changed restored workspace")
        try expect(!ui.focus.active && generation==doc.content.generation && writes==count,"resize caused edit or save")
        print("PASS expanded and restored editor bounds",expanded,back)
    }
    static func checkMarkedInput() async throws {
        let (doc,ui)=try await make(kind:"对外通知")
        defer { doc.close() }
        let ok=try await ui.evaluate("""
        const area=$('docBody');area.focus();
        return projectUI.active&&await letterFocus.toggle();
        """)
        try expect(ok as? Bool==true && ui.focus.active,"notice focus")
        let menu=ui.focus.attachments(try await snapshot(ui))
        try expect(menu.item(withTitle:"选取照片…")==nil,"unsupported photo button")
        _ = try await ui.evaluate("const s=letterFocus.snapshot();letterFocus.release(s.id);return true")
        if CommandLine.arguments.contains("--ime") {
            NSApp.activate(ignoringOtherApps:true)
            ui.window?.makeKeyAndOrderFront(nil)
            ui.window?.makeFirstResponder(ui.checkWeb)
            _ = try await ui.evaluate("$('docBody').focus();return true")
            try await pause(220)
        }
        guard let client=(ui.window?.firstResponder as? NSTextInputClient) ?? ui.checkWeb.inputContext?.client else {
            print("NOT RUN native marked text, no input client");return
        }
        print("Native composing test",type(of:client),NSApp.isActive,ui.window?.isKeyWindow == true)
        let before=doc.content.generation,saveCount=writes
        let replaced=NSRange(location:NSNotFound,length:0)
        client.setMarkedText("nihao",selectedRange:NSRange(location:5,length:0),replacementRange:replaced)
        try await pause(100)
        let composing=try await ui.evaluate("return letterFocus.composing") as? Bool == true
        guard composing else {
            print("NOT RUN native marked text",try await ui.evaluate("return [document.hasFocus(),letterFocus.composing,$('docBody').value.length].join('/')"));return
        }
        let value=try await ui.evaluate("return $('docBody').value") as? String
        try expect(value?.contains("nihao")==true,"marked text not in original field")
        for _ in 0..<2 {
            try expect(try await ui.evaluate("return await letterFocus.toggle()") as? Bool == true,"marked switch")
            try await pause(50)
            try expect(try await ui.evaluate("return letterFocus.composing") as? Bool==true,"marked text committed on toggle")
            try expect(try await ui.evaluate("return $('docBody').value") as? String==value,"candidate changed")
        }
        try await pause(400)
        let blocked=try await ui.evaluate("""
            return !ready() && letterFocus.snapshot()==null &&
                !Object.values(sessionStorage).some(item=>item.includes('nihao'));
            """)
        try expect(blocked as? Bool==true && before==doc.content.generation && writes==saveCount,"intermediate input persisted")
        let closing=await withCheckedContinuation { reply in
            doc.preflightClose { reply.resume(returning:$0) }
        }
        try expect(!closing && !ui.focus.busy,"marked input allowed close")
        client.insertText("你好",replacementRange:replaced)
        try await pause(80)
        try expect(try await ui.evaluate("return $('docBody').value==='你好'&&!letterFocus.composing") as? Bool==true,"commit marked text")
        try expect(doc.content.generation==before+1,"candidate must produce one revision")
        print("PASS native NSTextInputClient marked composition and commit (synthetic, no live IME)")
    }
    static func check() async throws {
        let folder=try temp()
        print("EVIDENCE",folder.path)
        try await checkScan()
        try await checkMarkedInput()
        let (doc,ui) = try await make()
        try expect(doc.content.generation == 0 && !doc.isDocumentEdited, "Opening an empty draft recorded an edit")
        let initial = try await ui.evaluate("return [projectUI.active,$('body').isConnected,document.documentElement.className].join('|')")
        print("Ready",initial)
        let captured = try await doc.copySource()
        try DocumentData.validate(captured)
        print("PASS blank document",captured.count)
        let script=try String(contentsOf:Bundle.main.url(forResource:"BodyCheck",withExtension:"js")!,encoding:.utf8)
        _ = try await ui.evaluate(script + "\nreturn bodyCheck.fill()")
        try await pause(80)
        let before=doc.content.generation
        let beforeWrites=writes
        let original=ui.window?.toolbar
        let expanded=try await ui.evaluate("return await bodyCheck.expand()")
        try expect(ui.focus.active && ui.window?.toolbar?.identifier=="DraftBodyToolbar","native toolbar")
        print("PASS same textarea, size / pages",expanded)
        let result=try await ui.evaluate("return await bodyCheck.back()")
        try expect(ui.window?.toolbar===original && before==doc.content.generation && writes==beforeWrites,
                   "return, revision or save count changed")
        print("PASS original toolbar, draft and A4",result)
        if CommandLine.arguments.contains("--ime") {
            _ = try await ui.evaluate("return await bodyCheck.toggle()")
            try await nativeMenu(ui)
            _ = try await ui.evaluate("return await bodyCheck.toggle()")
        }
        let editing=try await ui.evaluate("return await bodyCheck.editing()")
        print("PASS",editing)
        try await attach(ui,folder)
        let url=folder.appendingPathComponent("Long.letterdoc")
        try await save(doc,to:url,operation:.saveAsOperation)
        let saved=try Data(contentsOf:url)
        try expect(!doc.isDocumentEdited && doc.fileURL != nil,"not saved")
        let start=try await ui.evaluate("return await bodyCheck.stable()") as? String
        let layoutBefore=try await ui.evaluate("return await bodyCheck.encoded()")
        guard let raw=layoutBefore as? String,let output=Data(base64Encoded:raw) else {throw CheckError.failed("before DOCX")}
        try output.write(to:folder.appendingPathComponent("Before.docx"))
        let paper=try await proof(ui,to:folder.appendingPathComponent("Normal.pdf"))
        let originalTop=doc.content.generation, savedWrites=writes
        _ = try await ui.evaluate("return await bodyCheck.toggle()")
        try expect(try await ui.evaluate("return await bodyCheck.stable()") as? String == start,"four-photo layout in expanded mode")
        let full=try await proof(ui,to:folder.appendingPathComponent("Expanded.pdf"))
        try expect(full==paper,"rendered page texts changed during focus")
        print("PASS A4 WebKit PDF and reopened PDFKit text per page",paper.count)
        _ = try await ui.evaluate("return await bodyCheck.toggle()")
        try expect(doc.content.generation==originalTop && !doc.isDocumentEdited && writes==savedWrites,
                   "saved document changed during focus")
        print("PASS initial layout and image decode")
        try await checkResize(ui,doc:doc)
        try expect(try await ui.evaluate("return await bodyCheck.stable()") as? String == start,"resize changed restored A4")
        // Open the same bytes into a second editor while the first is still
        // present, then change only the first.
        let (other,second)=try await make(saved)
        print("PASS second window ready")
        guard let firstID=try await ui.evaluate("return window.letterDocumentID") as? String,
              let secondID=try await second.evaluate("return window.letterDocumentID") as? String,
              firstID != secondID else { throw CheckError.failed("missing or shared editor identity") }
        let peers="const ids=await letterDoc.otherDraftSessions();return ids.has(peer)&&!ids.has(letterDocumentID)"
        try expect(try await ui.evaluate(peers,["peer":secondID]) as? Bool == true,"first window did not see active peer")
        try expect(try await second.evaluate(peers,["peer":firstID]) as? Bool == true,"second window did not see active peer")
        _ = try await second.evaluate(script+"\nreturn true")
        try await pause(200)
        let reopened=try await other.copySource()
        try expect(try JSONSerialization.jsonObject(with:saved) as! NSDictionary == JSONSerialization.jsonObject(with:reopened) as! NSDictionary,"reopen fields")
        let final=try await second.evaluate("return await bodyCheck.stable()") as? String
        print("PASS second layout and image decode")
        if start != final {
            try start?.write(to:folder.appendingPathComponent("Before.json"),atomically:true,encoding:.utf8)
            try final?.write(to:folder.appendingPathComponent("After.json"),atomically:true,encoding:.utf8)
        }
        print("Blob transport:",try await second.evaluate("return await bodyCheck.checkWorker()"))
        let encoded:Any
        do {encoded=try await second.evaluate("return await bodyCheck.encoded()")}
        catch {
            print("ORIGINAL EXPORT FAILED",error.localizedDescription)
            let isolated = try await second.evaluate("""
            const m=model();
            const held=[...photoSources];
            photoSources.clear();
            try {
              const b=await docx(m);
              return (await b.arrayBuffer()).byteLength;
            }finally{for(const [k,v] of held)photoSources.set(k,v)}
            """)
            print("Worker with original image URLs",isolated)
            throw error
        }
        guard let raw=encoded as? String,let word=Data(base64Encoded:raw) else {throw CheckError.failed("docx generation")}
        try word.write(to:folder.appendingPathComponent("Reopen.docx"))
        try expect(start != nil && final==start,"reopen A4 contents")
        print("PASS document file save, second window, reread and DOCX generation",saved.count,word.count)
        var state=doc.saves
        let old=try state.begin(doc.content.generation)
        if let first=ui.window,let next=second.window {
            first.addTabbedWindow(next,ordered:.above)
            try expect(first.tabbedWindows?.contains(next)==true,"native tab group")
            first.tabGroup?.selectedWindow=first
        }
        _ = try await ui.evaluate("$('body').value+='乙';$('body').dispatchEvent(new Event('input',{bubbles:true}));return true")
        try await pause()
        state.finish(old,.saved)
        try expect(state.status(doc.content.generation,edited:false,bound:true,recovered:false).contains("未保存"),
                   "late receipt masked later input")
        try expect(doc.isDocumentEdited && ui.saveStatus.contains("未保存") && other.content.generation==0 && !other.isDocumentEdited,"revision receipt or isolation")
        other.close()
        try expect(try await ui.evaluate(peers,["peer":secondID]) as? Bool == false,"closed peer still blocks recovery")
        print("PASS independent native recovery identities and peer lifetime")
        doc.close()
        try await fileReopen(url,expected:saved)
    }
}
#endif
