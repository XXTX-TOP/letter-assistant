    // Included only in the isolated native UI test. Each interaction goes
    // through the real target/action and message bridge, including menu items.
    var openURLs:[URL] = []
    var opened=0
    var saved=[String]()
    var pdfDone=false
    var fangPrompts=0
    func webView(_ w:WKWebView,didFinish navigation:WKNavigation!) {
#if compiler(>=6.2)
        guard #available(macOS 26, *) else {exit(3)}
        Task { @MainActor in
            func require(_ ok: Bool,_ label:String) {
                if !ok {print("FAIL",label);fflush(stdout);exit(4)}
            }
            @MainActor func js(_ text:String) async throws -> String {
                try await withCheckedThrowingContinuation { cont in
                    web.callAsyncJavaScript(text,arguments:[:], in:nil,in:.page) { response in
                        cont.resume(with: response.map{String(describing:$0)})
                    }
                }
            }
            @MainActor func check(_ text:String) async throws {
                let body = "for(let i=0;i<100;i++){if("+text+")return 'ok';await new Promise(resolve=>setTimeout(resolve,35))}return 'failed '+$('flash').textContent;"
                let result=try await js(body)
                require(result == "ok",text+" "+result)
            }
            @MainActor func waitFor(_ label:String,_ ok:()->Bool) async throws {
                for _ in 0..<200 {
                    if ok(){print("Verified",label,ms());fflush(stdout);return}
                    try await Task.sleep(nanoseconds:25_000_000)
                }
                print("Timeout",label)
                print(try await js("return $('flash').textContent+' / '+$('report').textContent"))
                exit(5)
            }
            @MainActor func toolbar(_ key:String)->NSToolbarItem {
                window.toolbar!.items.first{$0.itemIdentifier.rawValue==key}!
            }
            @MainActor func press(_ key:String){
                let button=toolbar(key)
                require(button.isEnabled && NSApp.sendAction(button.action!,to:button.target,from:button),key)
            }
            @MainActor func control(_ c:NSControl){
                let name=c.identifier?.rawValue ?? String(describing:type(of:c))
                require(c.isEnabled && NSApp.sendAction(c.action!,to:c.target,from:c),name)
            }
            @MainActor func descendants(_ v:NSView)->[NSView] {
                var children=[v]
                for child in v.subviews {children += descendants(child)}
                return children
            }
            do {
                let split=window.contentViewController as! NSSplitViewController
                let nav=split.splitViewItems[0],inspector=split.splitViewItems[2]
                try await check("document.documentElement.classList.contains('macOffice')")
                try await check("!$('officeBaseFonts').textContent.includes('.macOffice')")
                try await check("Math.abs(document.querySelector('.view').getBoundingClientRect().bottom-innerHeight)<=1")
                let manual=NSApp.mainMenu!.items.compactMap{$0.submenu?.item(withTitle:"使用手册")}.first!
                require(NSApp.sendAction(manual.action!,to:manual.target,from:manual),"show guide")
                try await check("letterGuide.active&&$('guideData').textContent.includes('同网协作')")
                _=try await js("letterGuide.close()")
                try await check("!letterGuide.active")
                let startRect=window.frame
                window.setFrame(NSRect(origin:startRect.origin,size:NSSize(width:1160,height:870)),display:true)
                nav.isCollapsed=false
                let menu=(toolbar("appearance") as! NSMenuToolbarItem).menu
                for key in ["dark","light","system"] {
                    let entry=menu.items.first{$0.identifier?.rawValue==key}!
                    require(NSApp.sendAction(entry.action!,to:entry.target,from:entry),"theme action")
                    try await check("$('themeMenu').querySelector('[aria-checked=true]').dataset.theme==='\(key)'")
                    try await waitFor("theme "+key){entry.state == .on}
                    require(menu.items.filter{$0.state == .on}.count==1,"multiple themes")
                    let pane=nav.viewController.view
                    try await waitFor("visible template sidebar"){
                        !nav.isCollapsed && !pane.isHiddenOrHasHiddenAncestor && pane.visibleRect.width >= 180
                    }
                    window.contentView?.layoutSubtreeIfNeeded()
                    let sidebarFrame=pane.convert(pane.bounds,to:nil)
                    let webFrame=web.convert(web.bounds,to:nil)
                    require(sidebarFrame.maxX <= webFrame.minX+1,"editor covers template sidebar")
                    require(!descendants(split.splitViewItems[1].viewController.view).contains{$0 is NSBackgroundExtensionView},"mirrored form background")
                    if key=="dark" {
                        let rect=pane.bounds
                        guard let image=pane.bitmapImageRepForCachingDisplay(in:rect) else {exit(12)}
                        pane.cacheDisplay(in:rect,to:image)
                        try image.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:"sidebar-dark.png"))
                    }
                }
                print("AppKit toolbar and three appearances passed")
                let side=descendants(nav.viewController.view)
                let search=side.compactMap{$0 as? NSSearchField}.first!
                let table=side.compactMap{$0 as? NSTableView}.first!
                require(table.numberOfRows>6 && search.visibleRect.width>100,"visible sidebar controls")
                nav.isCollapsed=true
                try await waitFor("release sidebar width"){self.web.convert(self.web.bounds,to:nil).minX < 5}
                nav.isCollapsed=false
                try await waitFor("restore sidebar"){!search.isHiddenOrHasHiddenAncestor && self.web.convert(self.web.bounds,to:nil).minX > 175}
                window.setFrame(startRect,display:true)
                search.stringValue="电梯保养通知"
                search.delegate?.controlTextDidChange?(Notification(name:NSControl.textDidChangeNotification,object:search))
                require(table.numberOfRows==1,"search")
                table.selectRowIndexes([0],byExtendingSelection:false)
                control(table)
                try await check("projectUI.kind==='电梯保养通知'")
                table.selectRowIndexes([1],byExtendingSelection:false)
                control(table)
                try await check("projectUI.kind==='工作联系函'")
                _=try await js(#"""
                  await songReady;
                  $('subject').value='关于巡查的函';$('to').value='示例项目部';
                  $('body').value='请复核现场并反馈。';$('seq').value='007';changed('body');
                  $('body').focus();$('body').setSelectionRange(1,5);
                  $('body').dispatchEvent(new Event('select'));return 'filled'
                """#)
                let normal=web.frame.width
                press("format")
                try await waitFor("inspector"){!inspector.isCollapsed}
                let views=descendants(inspector.viewController.view)
                let menus=views.compactMap{$0 as? NSPopUpButton}
                let emphasis=views.compactMap{$0 as? NSSegmentedControl}.first{$0.segmentCount==2}!
                let colors=views.compactMap{$0 as? NSSegmentedControl}.first{$0.segmentCount==4}!
                try await waitFor("enabled"){emphasis.isEnabled}
                try await check("$('formatHint').textContent.includes('4')")
                try await Task.sleep(nanoseconds:250_000_000)
                if window.frame.width>=1340 {require(web.frame.width<normal-200,"inspector overlaps preview")}
                for i in 0...1 {
                    emphasis.setSelected(true,forSegment:i)
                    control(emphasis)
                    try await check("getDraft().marks?.body?.[0][2]==\(i==0 ? 1 : 3)")
                    try await Task.sleep(nanoseconds:120_000_000)
                }
                colors.selectedSegment=0
                require(colors.selectedSegment==0,"red selection")
                control(colors)
                try await check("getDraft().marks?.body?.[0][3]==='FF0000'")
                let titles=menus.first{$0.identifier?.rawValue=="title"}!
                titles.selectItem(at:titles.itemArray.firstIndex{$0.representedObject as? String == "fang"}!)
                control(titles)
                try await check("getDraft().typography?.title==='fang'")
                press("document")
                let only=views.compactMap{$0 as? NSButton}.first{$0.identifier?.rawValue=="toggle"}!
                only.state = .on
                control(only)
                try await check("!document.querySelector('.editor').offsetWidth && $('edit').offsetWidth>0")
                _=try await js("$('edit').click()")
                try await check("document.querySelector('.editor').offsetWidth>0")
                let page=menus.first{$0.itemArray.contains{$0.representedObject as? String == "high"}}!
                page.selectItem(at:page.itemArray.firstIndex{$0.representedObject as? String=="high"}!)
                control(page)
                try await check("getDraft().footerMode==='high'")
                press("document")
                try await waitFor("close inspector"){inspector.isCollapsed}
                print("AppKit search, template selection, font, bold, underline, red, paper and footer passed")
                press("save")
                try await waitFor("save draft"){self.saved.contains("json")}
                // Explicitly choose an unavailable private face. Cancel first
                // and verify that the draft is intact and no file was written.
                try await check("!personalFonts.hasOriginalFang()")
                press("export")
                try await waitFor("cancel font fallback"){self.fangPrompts==1}
                try await check("!$('export').disabled && getDraft().typography?.title==='fang'")
                require(!self.saved.contains("docx"),"export cancelled")
                try await waitFor("retry export"){toolbar("export").isEnabled}
                press("export")
                try await waitFor("Word"){self.saved.contains("docx")}
                require(self.fangPrompts==2,"explicit fallback for Word")
                press("printPdf")
                try await waitFor("PDF"){self.pdfDone}
                require(self.fangPrompts==3,"explicit fallback for PDF")
                let diskSHA=SHA256.hash(data:try Data(contentsOf:URL(fileURLWithPath:"desktop.pdf"))).map{String(format:"%02x",$0)}.joined()
                let failures=try await js("""
                    const slow=new Promise(done=>setTimeout(()=>done('timeout'),12000));
                    const stage=await Promise.race([filing.flush().then(()=>'done'),slow]);
                    if(stage==='timeout'){
                      const marks=performance.getEntriesByType('mark').map(x=>x.name).filter(x=>x.startsWith('archive-'));
                      return marks.join(',')+' / pending '+filing.pending+' / db '+!!filing.database+' / failed '+filing.failures.size;
                    }
                    return filing.failures.size;
                """)
                require(failures=="0","Archive failed before PDF readback: \(failures)")
                print("Archive writes completed",ms());fflush(stdout)
                let stored=try await js("""
                    const latest=(await filing.summary()).find(r=>r.output==='PDF'&&r.mode==='saved');
                    return latest?.sha || 'missing';
                """)
                require(stored==diskSHA,"Saved PDF and the archived original differ")
                // Read the actual stored bytes too. checked recomputes SHA-256.
                try await check("(await filing.checked('\(diskSHA)')).size>0")
                print("PDF read back and hashed",ms());fflush(stdout)
                print("Cancelled unavailable font once, then confirmed Word and PDF with OFL fallbacks")
                press("fresh")
                try await check("$('body').value===''")
                openURLs=[URL(fileURLWithPath:"desktop.json")]
                press("open")
                try await waitFor("open draft panel"){self.opened==1}
                try await check("$('body').value==='请复核现场并反馈。' && getDraft().marks?.body?.[0][2]===3")
                openURLs=[URL(fileURLWithPath:"desktop.docx")]
                press("importWord")
                try await waitFor("Word import panel"){self.opened==2}
                try await check("document.body.classList.contains('reading')")
                try await waitFor("Word toolbar"){toolbar("export").label=="另存 Word" && toolbar("export").isEnabled}
                require(!toolbar("save").isEnabled && !toolbar("fresh").isEnabled && !toolbar("printPdf").isEnabled,"source actions")
                _=try await js(#"""
                  const field=Array.from(document.querySelectorAll('#wordPanel textarea')).find(el=>el.value.includes('复核现场'));
                  if(!field)throw Error('missing source input');
                  field.value=field.value.replace('复核现场','查验现场');field.oninput()
                """#)
                try await waitFor("source edited"){self.wordDirty}
                press("export")
                try await waitFor("save copy"){self.saved.count==3 && !self.wordDirty}
                press("open")
                try await check("!document.body.classList.contains('reading') && $('body').value==='请复核现场并反馈。'")
                print("Native save, PDF, reopen, Word import, edit, save copy and return to draft passed")
                exit(0)
            } catch {
                print("Desktop action failed",(error as NSError).userInfo)
                exit(6)
            }
        }
#else
        exit(3)
#endif
    }
