#if MAC_APP_STORE && STORE_RUNTIME_TEST
    // Inserted in a disposable LetterApp only. No launch argument, user default
    // or WebKit message can enable these hooks in a distributed application.
    private static var smokeTarget:URL {
        URL(fileURLWithPath:NSHomeDirectory(),isDirectory:true).appendingPathComponent("StoreSmoke.docx")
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
            @MainActor func verify(_ script:String)async throws {
                let valid:Bool=try await withCheckedThrowingContinuation { continuation in
                    web.callAsyncJavaScript(script,arguments:[:],in:nil,in:.page){result in
                        continuation.resume(with:result.map{$0 as? Bool == true})
                    }
                }
                require(valid,stage)
            }
            @MainActor func press(_ item:NSMenuItem) {
                guard let action=item.action,item.isEnabled,NSApp.sendAction(action,to:item.target,from:item)
                else {print("STORE_FAIL menu action",item.title);exit(5)}
            }
            do {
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
                    panel.close()
                }
                window.makeKeyAndOrderFront(nil)
                stage="PDF and JSON only"
                require(LayoutProof.Engine(rawValue:"pdf") != nil &&
                    ["word","wordCount","wps"].allSatisfy{LayoutProof.Engine(rawValue:$0)==nil},stage)
                try await verify(#"""
                    for(const [key,value] of Object.entries({
                      org:'虚构甲方服务中心',branch:'综合部',to:'虚构乙方工程中心',stem:'TEST',seq:'007',
                      subject:'关于核对示范点位的函',body:'请核对合成点位并反馈记录。'
                    }))$(key).value=value;
                    changed('body');remember();await new Promise(resolve=>requestAnimationFrame(resolve));
                    $('layoutProofButton').click();
                    const visible=id=>!!$(id)?.getClientRects().length;
                    const options=[...document.querySelectorAll('#layoutLab .proofControls button')]
                      .filter(b=>b.getClientRects().length).map(b=>b.id);
                    const valid=visible('proofPdf')&&visible('proofJson')&&options.every(id=>['proofJson','proofPdf'].includes(id))&&
                      !['proofWordActions','proofWps','proofCount','proofWord'].some(visible);
                    $('proofClose')?.click();
                    return valid && !visible('proofPdf') && $('entry').checkValidity();
                    """#)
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
                        (await filing.draft(row)).body==='请核对合成点位并反馈记录。'&&
                        (await window.letterFinishWrites())==='';
                      await new Promise(resolve=>setTimeout(resolve,50));
                    }
                    return false;
                    """)
                try FileManager.default.removeItem(at:Self.smokeTarget)
                // The parent process consumes the synthetic output from its
                // pipe directly. It never needs access to the app's container.
                print("STORE_DOCX",bytes.base64EncodedString())
                fflush(stdout);exit(0)
            } catch {
                print("STORE_FAIL",stage,(error as NSError).domain,(error as NSError).code)
                fflush(stdout);exit(7)
            }
        }
    }
#else
#error("Store runtime fixture compiled without test flags")
#endif
