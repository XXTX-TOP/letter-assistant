#if MAC_APP_STORE && STORE_RUNTIME_TEST
    // Inserted in a disposable LetterApp only. No launch argument, user default
    // or WebKit message can enable these hooks in a distributed application.
    // The hosted display can be only 677 points high. Let this test window
    // lay out the requested App Store size, even below the visible screen.
    // Capture its own views, never other windows, and never scale a cropped shot.
    private final class StoreCaptureWindow:NSWindow {
        override func constrainFrameRect(_ frameRect:NSRect,to screen:NSScreen?)->NSRect {
            if frameRect.size==NSSize(width:1440,height:900) {return frameRect}
            return super.constrainFrameRect(frameRect,to:screen)
        }
    }
    private static var smokeTarget:URL {
        URL(fileURLWithPath:NSHomeDirectory(),isDirectory:true).appendingPathComponent("StoreSmoke.docx")
    }
    // Capture this window's own views only. The native cache includes the
    // unified toolbar and sidebar. WebKit composites its page out of process,
    // so take its public snapshot and place it at the view's window coordinates.
    @MainActor private func captureWorkspace() async throws -> Data {
        guard let frame=window.contentView?.superview,window.isVisible,window.attachedSheet==nil,
              NSApp.modalWindow==nil,web.window===window,window.toolbar?.isVisible==true
        else {throw CocoaError(.fileReadUnknown)}
        frame.layoutSubtreeIfNeeded()
        frame.displayIfNeeded()
        let size=frame.bounds.size,viewport=web.convert(web.bounds,to:nil)
        guard size==NSSize(width:1440,height:900),viewport.minX>=190,
              viewport.width>1000,viewport.height>730,viewport.maxY<=size.height-32
        else {print("STORE_STAGE window geometry",size,viewport);throw CocoaError(.fileReadUnknown)}
        let config=WKSnapshotConfiguration()
        config.rect=web.bounds
        config.afterScreenUpdates=true
        let snapshot:NSImage=try await withCheckedThrowingContinuation { continuation in
            web.takeSnapshot(with:config) { image,error in
                if let image {continuation.resume(returning:image)}
                else {continuation.resume(throwing:error ?? CocoaError(.fileReadUnknown))}
            }
        }
        guard viewport==web.convert(web.bounds,to:nil),frame.bounds.size==size,
              let cache=frame.bitmapImageRepForCachingDisplay(in:frame.bounds)
        else {throw CocoaError(.fileReadUnknown)}
        frame.cacheDisplay(in:frame.bounds,to:cache)
        let width=Int(size.width),height=Int(size.height)
        guard let native=cache.cgImage,let page=snapshot.cgImage(forProposedRect:nil,context:nil,hints:nil),
              let space=CGColorSpace(name:CGColorSpace.sRGB),
              let canvas=CGContext(data:nil,width:width,height:height,bitsPerComponent:8,bytesPerRow:0,
                  space:space,bitmapInfo:CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.noneSkipLast.rawValue),
              let rgb=NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:width,pixelsHigh:height,bitsPerSample:8,
                  samplesPerPixel:3,hasAlpha:false,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:24),
              let destination=rgb.bitmapData,let source=canvas.data?.assumingMemoryBound(to:UInt8.self)
        else {throw CocoaError(.fileReadUnknown)}
        let bounds=CGRect(origin:.zero,size:size)
        canvas.setFillColor(NSColor.windowBackgroundColor.cgColor)
        canvas.fill(bounds)
        canvas.interpolationQuality = .high
        canvas.draw(native,in:bounds)
        canvas.draw(page,in:viewport)
        func copyPixels()->[Int] {
            canvas.flush()
            // Strip padding explicitly. Reject a blank toolbar, sidebar, editor or
            // paper before passing the lossless RGB image to the parent process.
            var ink=[0,0,0,0]
            for y in 0..<height {
                let row=source.advanced(by:y*canvas.bytesPerRow),out=destination.advanced(by:y*rgb.bytesPerRow)
                for x in 0..<width {
                    let i=4*x,j=3*x
                    out[j]=row[i];out[j+1]=row[i+1];out[j+2]=row[i+2]
                    if row[i]<155 && row[i+1]<155 && row[i+2]<155 {
                        if y<height-Int(viewport.maxY) {ink[0]+=1}
                        else if x<Int(viewport.minX) {ink[1]+=1}
                        else if x<Int(viewport.minX)+380 {ink[2]+=1}
                        else if x>width-600 {ink[3]+=1}
                    }
                }
            }
            return ink
        }
        var ink=copyPixels()
        if ink[1]==0,let split=window.contentViewController as? NSSplitViewController,
           let item=split.splitViewItems.first,!item.isCollapsed {
            // The macOS 26 sidebar is sometimes composited independently of
            // the titlebar. Cache its actual AppKit view at the current window
            // coordinates. Do not sample the desktop or reconstruct the rows.
            let view=item.viewController.view
            view.layoutSubtreeIfNeeded()
            let visible=view.visibleRect,rect=view.convert(visible,to:nil)
            guard view.window===window,rect.width>=180,rect.height>500,
                  rect.minX>=0,rect.maxX<=viewport.minX+2,
                  let sidebar=view.bitmapImageRepForCachingDisplay(in:visible)
            else {print("STORE_STAGE missing sidebar",rect,viewport);throw CocoaError(.fileReadUnknown)}
            view.cacheDisplay(in:visible,to:sidebar)
            if let image=sidebar.cgImage {
                canvas.draw(image,in:rect)
                ink=copyPixels()
            }
            print("STORE_STAGE native sidebar",rect,ink)
        }
        guard ink[0]>80,ink.dropFirst().allSatisfy({$0>500}),
              let png=rgb.representation(using:.png,properties:[:])
        else {print("STORE_STAGE incomplete snapshot",ink);throw CocoaError(.fileReadUnknown)}
        return png
    }
    // These test hooks point only at files created inside the disposable
    // sandbox. A system picker click on an external location still needs a Mac.
    private var picking=false
    private var pendingSelection:URL?
    private static var draftCopy:URL {
        smokeTarget.deletingLastPathComponent().appendingPathComponent("工程记录副本.草稿.json")
    }
    private func answerOpenPanel(_ completion:([URL]?)->Void) {
        guard picking else {print("STORE_FAIL unexpected picker");exit(17)}
        let selected=pendingSelection
        pendingSelection=nil
        picking=false
        completion(selected.map{[$0]})
    }
    private func readBack(_ items:[NSMenuItem],_ word:Data)async throws {
        func failure(_ name:String)->Never {
            print("STORE_FAIL picker",name);fflush(stdout);exit(18)
        }
        @MainActor func action(_ key:String,title:String?=nil)async throws {
            guard let item=items.first(where:{$0.identifier?.rawValue==key}),
                  let selector=item.action else {failure(key)}
            for _ in 0..<150 {
                // WebKit can complete the DOM change before the next display
                // frame publishes the new file command to the native menu.
                if item.isEnabled && (title==nil || item.title==title) {
                    guard NSApp.sendAction(selector,to:item.target,from:item) else {failure(key)}
                    return
                }
                try await Task.sleep(nanoseconds:30_000_000)
            }
            failure("menu state "+key)
        }
        @MainActor func check(_ label:String,_ expression:String) async throws {
            let script="""
                for(let i=0;i<180;i++){
                  if(!pending&&(\(expression)))return true;
                  await new Promise(r=>setTimeout(r,30));
                }
                return false;
                """
            let ok=try await withCheckedThrowingContinuation { (c:CheckedContinuation<Bool,Error>) in
                web.callAsyncJavaScript(script,arguments:[:],in:nil,in:.page){result in
                    c.resume(with:result.map{$0 as? Bool == true})
                }
            }
            guard ok else {failure(label)}
            print("STORE_STAGE verified",label);fflush(stdout)
        }
        @MainActor func pick(_ url:URL?,command:String="open")async throws {
            guard !picking else {failure("previous request")}
            pendingSelection=url;picking=true
            try await action(command,title:command=="open" ? "打开草稿":nil)
            for _ in 0..<150 {
                if !picking {return}
                try await Task.sleep(nanoseconds:30_000_000)
            }
            failure("panel not requested")
        }
        let source=Self.smokeTarget,dir=source.deletingLastPathComponent()
        try await pick(nil)
        try await check("cancel preserves letter","!projectUI.active&&$('subject').value==='关于复核公共区域照明情况的函'")
        try await pick(source,command:"importWord")
        try await check("DOCX open","document.body.classList.contains('reading') && !$('wordPanel').hidden")
        try await action("open",title:"返回草稿")
        try await check("back to original","!document.body.classList.contains('reading')&&$('wordPanel').hidden")
        try await check("preserved original","$('body').value.includes('灯具亮度')&&$('subject').value==='关于复核公共区域照明情况的函'")
        guard try Data(contentsOf:source)==word else {failure("changed original")}

        let samples=try JSONSerialization.jsonObject(with:Data(base64Encoded:"__STORE_TEST_FILES__")!) as! [String:Any]
        for (filename,key) in [("历史工程进度.草稿.json","draft"),("照明巡查通知.模板.json","preset")] {
            let url=dir.appendingPathComponent(filename)
            let contents=try JSONSerialization.data(withJSONObject:samples[filename] as Any,options:[.sortedKeys])
            try contents.write(to:url,options:.withoutOverwriting)
            try await pick(url)
            if key=="draft" {
                try await check("legacy draft","""
                    projectUI.kind==='工程进度记录表'&&projectUI.get().recordCode==='RC-GW-45'&&
                    projectUI.get().sheet.entries[0]?.remark==='待复查'&&
                    projectDocs.blank(projectUI.kind).recordCode==='FORM-45'
                    """)
                try await action("save")
                let copy=Self.draftCopy
                for _ in 0..<150 {
                    if FileManager.default.fileExists(atPath:copy.path) {break}
                    try await Task.sleep(nanoseconds:30_000_000)
                }
                guard let saved=try JSONSerialization.jsonObject(with:Data(contentsOf:copy)) as? [String:Any],
                      saved["recordCode"] as? String=="RC-GW-45",let sheet=saved["sheet"] as? [String:Any],
                      let rows=sheet["entries"] as? [[String:Any]],rows.first?["remark"] as? String=="待复查"
                else {failure("saved draft")}
                try FileManager.default.removeItem(at:copy)
            } else {
                try await check("legacy template","""
                    projectUI.kind==='对外通知'&&projectUI.get().body.includes('巡查期间请留意现场提示')&&
                    $('docIssuer').value==='清溪里社区服务中心'&&!document.querySelector('#sheets img[src]')&&
                    $('logo-left').value==='none'&&$('logo-right').value==='none'
                    """)
            }
            guard try Data(contentsOf:url)==contents else {failure("source overwritten")}
            try FileManager.default.removeItem(at:url)
        }
    }
    private var smokeStarted=false
    func webView(_ w:WKWebView,didFinish navigation:WKNavigation!) {
        guard !smokeStarted,w===web,transfers.acceptsPage(w.url),
              let id=Bundle.main.bundleIdentifier,id.hasPrefix("com.xxtx.storecheck."),
              NSHomeDirectory().contains("/Containers/"+id+"/"),
              !FileManager.default.fileExists(atPath:Self.smokeTarget.path) else {
            print("STORE_FAIL container or startup");exit(3)
        }
        smokeStarted=true
        Task { @MainActor in
            var stage="WebKit" {
                didSet {print("STORE_STAGE",stage);fflush(stdout)}
            }
            print("STORE_STAGE",stage);fflush(stdout)
            func require(_ ok:Bool,_ label:String) {
                if !ok {print("STORE_FAIL",label);fflush(stdout);exit(4)}
            }
            @MainActor func passes(_ script:String)async throws -> Bool {
                try await withCheckedThrowingContinuation { continuation in
                    web.callAsyncJavaScript(script,arguments:[:],in:nil,in:.page){result in
                        continuation.resume(with:result.map{$0 as? Bool == true})
                    }
                }
            }
            @MainActor func verify(_ script:String)async throws {
                require(try await passes(script),stage)
            }
            @MainActor func press(_ item:NSMenuItem) {
                guard let action=item.action,item.isEnabled,NSApp.sendAction(action,to:item.target,from:item)
                else {print("STORE_FAIL menu action",item.title);exit(5)}
            }
            do {
                if let phase=CommandLine.arguments.first(where:{$0=="--seed-folder" || $0=="--reopen-folder"}) {
                    stage="bookmark "+phase
                    try await exerciseBookmark(phase)
                    fflush(stdout);exit(0)
                }
                try await verify(#"""
                    await songReady;await document.fonts.ready;
                    for(let n=0;n<150 && pending;n++)await new Promise(r=>setTimeout(r,40));
                    const handlers=window.webkit.messageHandlers;
                    if(!handlers.fileStream||!handlers.layoutProof||!handlers.nativeGuide||
                       handlers.letterPeer||window.letterPeers||pending||projectUI.active||
                       !document.documentElement.classList.contains('macOffice'))return false;
                    if(!$('sheets').querySelector('.paper')||getDraft().embed)return false;
                    if(!$('officeNews')?.hidden)$('dismissNews')?.click();
                    if(letterGuide.active)letterGuide.close();
                    return ![...document.querySelectorAll('button')].some(b=>
                        b.getClientRects().length && /同网协作|检查更新|安装或更新 Word/.test(b.textContent));
                    """#)
                stage="AppKit commands"
                let items=NSApp.mainMenu?.items.compactMap{$0.submenu}.flatMap{$0.items} ?? []
                let toolbar=window.toolbar?.items ?? []
                require(!items.contains { item in
                    item.identifier?.rawValue=="peerButton" || ["同网协作","检查更新","自动更新","安装或更新 Word","退出并更新"].contains{item.title.contains($0)}
                } && !toolbar.contains{$0.itemIdentifier.rawValue=="peerButton"},stage)
                require(toolbar.contains{$0.itemIdentifier.rawValue=="export"} &&
                        toolbar.contains{$0.itemIdentifier.rawValue=="printPdf"},stage)
                guard let manual=items.first(where:{$0.identifier?.rawValue=="guideButton"}),
                      let pdf=items.first(where:{$0.identifier?.rawValue=="printPdf"}),
                      let export=items.first(where:{$0.identifier?.rawValue=="export"}) else {
                    print("STORE_FAIL missing native commands");exit(5)
                }
                stage="offline guide"
                press(manual)
                try await verify(#"""
                    for(let n=0;n<80 && !letterGuide.active;n++)await new Promise(r=>setTimeout(r,30));
                    if(!letterGuide.active||!$('guideDialog').textContent.trim())return false;
                    $('guideClose').click();return !letterGuide.active;
                    """#)
                for (key,title) in [("privacy","隐私政策"),("support","使用与支持"),("notices","第三方声明")] {
                    stage=key
                    guard let entry=NSApp.helpMenu?.items.first(where:{$0.identifier?.rawValue==key && $0.title==title})
                    else {print("STORE_FAIL missing information item",key);exit(6)}
                    press(entry)
                    guard let panel=NSApp.windows.first(where:{$0.isVisible && $0.title==title}),
                          let scroll=panel.contentView as? NSScrollView,let view=scroll.documentView as? NSTextView,
                          !view.isEditable,view.isSelectable,view.string.count>20 else {
                        print("STORE_FAIL read-only information",key);exit(6)
                    }
                    if key=="privacy" || key=="support" {
                        let run=(view.string as NSString).range(of:"在浏览器查看"+title)
                        guard run.location != NSNotFound,let link=view.textStorage?.attribute(.link,at:run.location,effectiveRange:nil) as? URL,
                              link.scheme=="https",link.host=="github.com",link.lastPathComponent==key+".md"
                        else {print("STORE_FAIL missing public link",key);exit(6)}
                    }
                    panel.close()
                }
                window.makeKeyAndOrderFront(nil)
                guard let appearance=toolbar.first(where:{$0.itemIdentifier.rawValue=="appearance"}) as? NSMenuToolbarItem,
                      let light=appearance.menu.items.first(where:{$0.identifier?.rawValue=="light"}),
                      let split=window.contentViewController as? NSSplitViewController,
                      let sidebar=split.splitViewItems.first else {print("STORE_FAIL workspace");exit(8)}
                press(light)
                let bounds=window.screen?.visibleFrame ?? window.frame
                sidebar.isCollapsed=false
                window.setFrame(NSRect(x:floor(bounds.midX-720),y:bounds.maxY-900,width:1440,height:900),display:true)
                try await Task.sleep(nanoseconds:400_000_000)
                stage="PDF and JSON only"
                require(LayoutProof.Engine(rawValue:"pdf") != nil &&
                    ["word","wordCount","wps"].allSatisfy{LayoutProof.Engine(rawValue:$0)==nil},stage)
                try await verify(#"""
                    for(const [key,value] of Object.entries({
                      org:'清溪里社区服务中心',branch:'工程服务部',to:'清溪里设施维护中心',
                      stem:'LH/GC',seq:'016',date:'2026-06-16',signDate:'2026-06-16',agent:'工程值班员',receiver:'巡检值班员',
                      subject:'关于复核公共区域照明情况的函',
                      body:['为方便居民夜间出行，拟于6月18日19时30分开展公共区域照明联合巡查。',
                            '请安排维护人员在北门服务站集合，沿主步道、连廊和地下车库入口逐段核对灯具亮度及开关时间。',
                            '请在平面图上标注需维修的点位，并于6月19日前反馈维修安排。'].join('\n'),
                      closing:'感谢贵单位的支持与配合。'
                    }))$(key).value=value;
                    changed();remember();await new Promise(resolve=>requestAnimationFrame(resolve));
                    $('layoutProofButton').click();
                    const visible=id=>!!$(id)?.getClientRects().length;
                    const options=[...document.querySelectorAll('#layoutLab .proofControls button')]
                      .filter(b=>b.getClientRects().length).map(b=>b.id);
                    const valid=visible('proofPdf')&&visible('proofJson')&&options.every(id=>['proofJson','proofPdf'].includes(id))&&
                      !['proofWordActions','proofWps','proofCount','proofWord'].some(visible);
                    $('proofClose')?.click();
                    return valid && !visible('proofPdf') && $('entry').checkValidity();
                    """#)
                stage="letter snapshot"
                // A resize, font check and preview may cross multiple WebKit
                // frames. Look up the live sheet after reflow and use the
                // editor's own controls to fit the full letter in view.
                let readyForCapture = try await passes(#"""
                    document.activeElement?.blur();
                    $('dismissNews')?.click();
                    await document.fonts.ready;
                    const desk=$('desk'),sheets=$('sheets');
                    const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
                    for(let n=0;n<120 && (pending||!$('flash').hidden);n++)await new Promise(r=>setTimeout(r,50));
                    $('fit').click();await frame();
                    for(let n=0;n<10;n++){
                      const paper=sheets.querySelector('.paper');
                      if(!paper||paper.getBoundingClientRect().height<=desk.clientHeight-24||
                         parseInt($('zoom').textContent)<=45)break;
                      $('less').click();await frame();
                    }
                    desk.scrollTop=0;$('body').scrollTop=0;
                    const editor=document.querySelector('.editor');if(editor)editor.scrollTop=0;
                    await frame();
                    const paper=sheets.querySelector('.paper'),sign=paper?.querySelector('.sign');
                    const checks={
                      ready:!pending,dialog:!document.querySelector('dialog[open]'),flash:$('flash').hidden,
                      guide:!letterGuide.active,news:!$('officeNews')?.getClientRects().length,
                      pages:sheets.querySelectorAll('.paper').length===1,logo:!paper?.querySelector('.headrule img'),
                      code:paper?.textContent.includes('LH/GC-2026-06-016'),
                      title:paper?.textContent.includes($('subject').value),
                      signature:!!sign&&sign.getBoundingClientRect().bottom<=desk.getBoundingClientRect().bottom
                    };
                    const issues=Object.keys(checks).filter(k=>!checks[k]);
                    if(issues.length)throw Error('preview '+issues.join(',')+' '+[
                      innerWidth,innerHeight,desk.clientHeight,parseInt($('zoom').textContent),
                      sheets.querySelectorAll('.paper').length,Math.round(sign?.getBoundingClientRect().bottom||0),
                      Math.round(desk.getBoundingClientRect().bottom)].join('/'));
                    return true;
                    """#)
                require(readyForCapture,stage)
                var png:Data?
                do {png=try await captureWorkspace()}
                catch {
                    // Still check the document paths. Missing artwork remains
                    // a hard failure at the end and can never be published.
                    print("STORE_STAGE capture failure",(error as NSError).domain,(error as NSError).code)
                }
                stage="Word export"
                for _ in 0..<80 {
                    if export.isEnabled {break}
                    try await Task.sleep(nanoseconds:40_000_000)
                }
                press(export)
                for _ in 0..<400 {
                    if FileManager.default.fileExists(atPath:Self.smokeTarget.path){break}
                    try await Task.sleep(nanoseconds:50_000_000)
                }
                let bytes=try Data(contentsOf:Self.smokeTarget)
                require(bytes.starts(with:[0x50,0x4b,3,4]) && bytes.count<16*1024*1024,stage)
                let sha=SHA256.hash(data:bytes).map{String(format:"%02x",$0)}.joined()
                stage="saved draft and ledger"
                try await verify("""
                    for(let n=0;n<200;n++){
                      await filing.flush();
                      const row=(await filing.summary()).find(r=>r.sha==='\(sha)'&&r.output==='Word'&&r.mode==='saved');
                      if(row)return row.bytes===\(bytes.count)&&row.events===0&&
                        (await filing.draft(row)).body===getDraft().body&&
                        (await window.letterFinishWrites())==='';
                      await new Promise(resolve=>setTimeout(resolve,50));
                    }
                    return false;
                    """)
                stage="PDF export"
                let file=Self.smokeTarget.deletingPathExtension().appendingPathExtension("pdf")
                require(!FileManager.default.fileExists(atPath:file.path),stage)
                for _ in 0..<100 {
                    if pdf.isEnabled {break}
                    try await Task.sleep(nanoseconds:40_000_000)
                }
                press(pdf)
                for _ in 0..<480 {
                    if FileManager.default.fileExists(atPath:file.path) && !exportingPDF {break}
                    try await Task.sleep(nanoseconds:50_000_000)
                }
                let printed=try Data(contentsOf:file)
                guard !exportingPDF,!archiveFailed,let doc=PDFDocument(data:printed),
                      doc.pageCount==1,let page=doc.page(at:0) else {
                    print("STORE_FAIL invalid PDF export");exit(15)
                }
                let paper=page.bounds(for:.mediaBox)
                require(abs(paper.width-595.28)<2 && abs(paper.height-841.89)<2,stage)
                let digest=SHA256.hash(data:printed).map{String(format:"%02x",$0)}.joined()
                stage="saved PDF and ledger"
                try await verify("""
                    for(let n=0;n<200;n++){
                      await filing.flush();
                      const rows=await filing.summary();
                      const row=rows.find(r=>r.sha==='\(digest)'&&r.output==='PDF'&&r.mode==='saved');
                      if(row)return row.bytes===\(printed.count)&&row.events===0&&
                        (await filing.draft(row)).body===getDraft().body&&
                        rows.some(r=>r.sha==='\(sha)'&&r.output==='Word') &&
                        (await window.letterFinishWrites())==='';
                      await new Promise(resolve=>setTimeout(resolve,50));
                    }
                    return false;
                    """)
                try FileManager.default.removeItem(at:file)
                stage="open, cancel, reopen, save as"
                try await readBack(items,bytes)
                try FileManager.default.removeItem(at:Self.smokeTarget)
                // The parent process consumes the synthetic output from its
                // pipe directly. It never needs access to the app's container.
                stage="optional notice snapshot"
                do {
                    let ready=try await passes(#"""
                        const notice=projectDocs.blank(workForms.resident.lift);
                        Object.assign(notice.sheet,{
                          place:'清溪里东区3号楼',company:'园区电梯维保组',issuer:'清溪里社区服务中心',
                          issued:'2026-06-16',workDate:'2026-06-19',start:'09:30',end:'11:30',
                          reserve:'custom',access:'保养期间，请按大堂指引乘坐另一部电梯，预留出行时间。',
                          item1:'检查控制柜及井道内设备。',item2:'清洁轿厢、按钮和扶手。',
                          item3:'检查轿门开合及感应装置。',item4:'检查电梯运行及平层情况。',
                          item5:'检查紧急呼叫和应急照明装置。',thanks:'感谢您的理解与配合。'
                        });
                        if(!projectUI.choose(notice.kind,notice))return false;
                        await document.fonts.ready;
                        for(let n=0;n<110 && (pending||!$('flash').hidden);n++)await new Promise(r=>setTimeout(r,50));
                        const desk=$('desk'),paper=$('sheets').querySelector('.paper');
                        desk.scrollTop=0;
                        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
                        return !pending && !document.querySelector('dialog[open]') && $('flash').hidden &&
                          $('report').hidden && !$('sheets').querySelector('img') &&
                          $('sheets').querySelectorAll('.paper').length===1 &&
                          ['关于电梯例行保养的通知',notice.sheet.place,notice.sheet.access,notice.sheet.issuer]
                            .every(value=>paper.textContent.includes(value)) &&
                          paper.querySelector('[data-field="wfissued"]')?.getBoundingClientRect().bottom<=desk.getBoundingClientRect().bottom;
                        """#)
                    if ready {
                        try await Task.sleep(nanoseconds:350_000_000)
                        let notice=try await captureWorkspace()
                        print("STORE_NOTICE",notice.base64EncodedString())
                    } else {print("STORE_STAGE skipped incomplete notice preview")}
                } catch {print("STORE_STAGE skipped notice snapshot",(error as NSError).code)}
                guard let png else {print("STORE_FAIL missing letter snapshot");fflush(stdout);exit(20)}
                print("STORE_PNG",png.base64EncodedString())
                print("STORE_DOCX",bytes.base64EncodedString())
                fflush(stdout);exit(0)
            } catch {
                print("STORE_FAIL",stage,(error as NSError).domain,(error as NSError).code)
                if let reason=(error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String {
                    print("STORE_STAGE script",String(reason.prefix(120)))
                }
                fflush(stdout);exit(7)
            }
        }
    }
#else
#error("Store runtime fixture compiled without test flags")
#endif
