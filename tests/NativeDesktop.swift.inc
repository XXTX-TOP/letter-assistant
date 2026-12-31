    // Included only in the isolated native UI test. Each interaction goes
    // through the real target/action and message bridge, including menu items.
    var openURLs:[URL] = []
    var opened=0
    var saved=[String]()
    var outputStem="desktop"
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
            // Use an independently computed disk digest. A successful save panel
            // alone cannot tell us that a restorable archive was committed.
            @MainActor func verifyArchive(_ format:String,_ ext:String) async throws {
                let file=URL(fileURLWithPath:outputStem+"."+ext)
                let bytes=try Data(contentsOf:file)
                let hash=SHA256.hash(data:bytes).map{String(format:"%02x",$0)}.joined()
                try await check("filing.pending===0")
                let result=try await js("""
                  await filing.flush();
                  if(filing.failures.size)return 'failed archive write';
                  const matches=(await filing.summary()).filter(r=>r.output==='\(format)' && r.sha==='\(hash)' && r.mode==='saved');
                  if(matches.length!==1)return 'missing or repeated output';
                  const item=matches[0];
                  if(item.events!==0 || (await filing.history(item.id)).length!==1)return 'unexpected dispatch';
                  if(item.bytes!==\(bytes.count) || (await filing.checked(item.sha)).size!==item.bytes)return 'byte count mismatch';
                  const copy=await filing.draft(item);
                  if('\(outputStem)'==='interview'){
                    const fields={kind:'约谈记录表',project:'示范项目',issuer:'样例单位甲',recipient:'样例单位乙',
                      date:'2024-02-29',due:'2024-03-01',requirement:'提交复查资料'};
                    for(const [key,value] of Object.entries(fields)){
                      if(item[key]!==value)return 'wrong metadata '+key;
                    }
                    const q=copy.sheet, row=q?.entries?.[0];
                    if(copy.kind!==item.kind || q?.project!==item.project || q.day!==item.date || q.time!=='09:20' ||
                       q.organizer!==item.issuer || q.target!==item.recipient || q.feedbackBy!==item.due ||
                       q.feedback!==item.requirement || q.subject!=='服务记录核对' || q.entries.length!==1 ||
                       row.issue!=='核对巡查记录单' || row.reply!=='' || row.action!=='提交记录单供核对' ||
                       row.owner!=='样例单位乙' || row.deadline!=='2024-03-01')return 'wrong restored interview';
                  }else if(copy.body!=='请复核现场并反馈。')return 'wrong restored letter';
                  return 'ok';
                """)
                require(result=="ok",outputStem+" "+format+" archive "+result)
                print("Verified archive bytes, metadata, initial event and restored draft",outputStem,format)
                fflush(stdout)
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
            // Exercise only local navigation. Do not launch or authorize tools
            // when checking the menu tree in the isolated desktop harness.
            @MainActor func workspaceMenus() throws -> NSMenu {
                guard let root=NSApp.mainMenu else { throw NSError(domain:"Missing main menu",code:7) }
                let entries=root.items.dropFirst().filter { item in
                    guard let service=NSApp.servicesMenu else { return true }
                    return item.submenu !== service
                }
                let roots=entries.compactMap { $0.submenu }
                let names=roots.map { $0.title }
                require(roots.count==entries.count && entries.allSatisfy{!$0.isHidden} &&
                        names==["文件","编辑","显示","工具","帮助"],"Main menu order: \(names)")
                require(roots[4] === NSApp.helpMenu,"Help must remain the system Help menu")
                @MainActor func submenu(_ parent:NSMenu,_ title:String) throws -> NSMenu {
                    let hits=parent.items.filter { $0.submenu?.title==title && !$0.isHiddenOrHasHiddenAncestor }
                    guard hits.count==1, let sub=hits.first?.submenu else {
                        throw NSError(domain:"Expected one submenu \(parent.title) / \(title)",code:7)
                    }
                    return sub
                }
                @MainActor func commands(_ parent:NSMenu,_ titles:[String]) {
                    for label in titles {
                        let matches=parent.items.filter { $0.title==label }
                        require(matches.count==1 && matches.allSatisfy {
                            !$0.isHiddenOrHasHiddenAncestor && $0.submenu==nil && $0.action != nil && $0.target != nil
                        },"Missing or duplicate direct command \(parent.title) / \(label)")
                    }
                }
                let edit=roots[1],tools=roots[3]
                for (action,key) in [("undo:","z"),("redo:","Z"),("cut:","x"),("copy:","c"),("paste:","v"),("selectAll:","a")] {
                    let matches=edit.items.filter { $0.action==Selector(action) }
                    require(matches.count==1 && matches.allSatisfy { item in
                        let shifted=key=="Z" && item.keyEquivalent=="z" &&
                            item.keyEquivalentModifierMask == [.command,.shift]
                        return item.target==nil && !item.isHiddenOrHasHiddenAncestor &&
                            (shifted || (item.keyEquivalent==key && item.keyEquivalentModifierMask.contains(.command)))
                    },"Native responder chain \(action)")
                }
                let writing=try submenu(edit,"写作辅助")
                commands(writing,["本地 AI 润色当前文字…","本地 AI 提炼摘要…","本地 AI 拟定标题…",
                                  "本地 AI 审阅…","本机文字复核…","本地 AI 模型管理…"])
                commands(tools,["打开 OFD 阅读器（实验版）…","打开本机文件快览…","浏览本机图片缩略图…",
                                "本机文件完整性校验…","本机文种推荐…","打开本地 PDF 复核…",
                                "图片文字识别…","本地录音转文字…","文档审阅中心…"])
                let office=try submenu(tools,"办公联动")
                commands(office,["用 Pages 打开已导出的 Word…","用 Numbers 打开已导出的台账 CSV…",
                                 "用系统预览打开已保存的 PDF…","用系统共享已保存的成品…","接力相机 · 接收扫描附件…"])
                print("Verified five main menus, editing, direct tools and office submenu")
                return root
            }
            @MainActor func checkFileKeys(_ root:NSMenu, reading:Bool) {
                guard let file=root.items.compactMap({$0.submenu}).first(where:{$0.title=="文件"}) else {
                    require(false,"Missing file menu");return
                }
                let expected=["save":reading ? "" : "s","export":reading ? "s" : "e","open":"o"]
                for (id,key) in expected {
                    let hits=file.items.filter{$0.identifier?.rawValue==id}
                    require(hits.count==1 && hits.allSatisfy {
                        !$0.isHiddenOrHasHiddenAncestor && $0.keyEquivalent==key &&
                        (key.isEmpty ? !$0.isEnabled : $0.keyEquivalentModifierMask == .command)
                    },"Wrong shortcut for \(id) reading=\(reading)")
                }
                require(file.items.filter{$0.keyEquivalent=="s" && $0.keyEquivalentModifierMask == .command}.count==1,
                        "Ambiguous Command-S in File")
            }
            do {
                let split=window.contentViewController as! NSSplitViewController
                let nav=split.splitViewItems[0],inspector=split.splitViewItems[2]
                try await check("document.documentElement.classList.contains('macOffice')")
                let rootMenu=try workspaceMenus()
                let items=NSApp.mainMenu?.items.compactMap{$0.submenu}.flatMap{$0.items} ?? []
                guard let templatesItem=items.first(where:{$0.identifier?.rawValue=="wordLibrary"}),
                      let manual=items.first(where:{$0.identifier?.rawValue=="guideButton"}),
                      let collaboration=items.first(where:{$0.identifier?.rawValue=="peerButton"})
                else {throw NSError(domain:"Missing template, guide or collaboration menu",code:2)}
                try await waitFor("我的模板 menu ready"){templatesItem.isEnabled}
                // Exercise a language-only home refresh without rebuilding a
                // document or waiting for an editor message to update menus.
                guard let chrome=desktop as? MacWorkspace,
                      let originalFile=rootMenu.items.first(where:{$0.submenu?.title=="文件"}),
                      let file=originalFile.submenu else {throw NSError(domain:"Missing workspace menu",code:2)}
                chrome.setCenter(true,[:],ui:"zh-Hans-CN")
                chrome.setCenter(true,[:],ui:"en-GB")
                let homeMenus=rootMenu.items.dropFirst().compactMap { $0.submenu }
                    .filter { $0 !== NSApp.servicesMenu }.map { $0.title }
                require(file.title=="File" && homeMenus==["File","Edit","View","Tools","Help"],
                        "centre applies English to the full menu bar")
                chrome.setCenter(true,[:],ui:"unsupported")
                require(file.title=="File","invalid UI tag does not replace centre language")
                chrome.setCenter(true,[:],ui:"zh-Hans-CN")
                chrome.setCenter(false,[:],ui:nil)
                require(file.title=="文件" && originalFile.submenu===file && rootMenu.items.contains(where:{$0===originalFile}),
                        "centre restores original File menu in place")
                checkFileKeys(rootMenu,reading:false)
                require(collaboration.keyEquivalentModifierMask == .command &&
                        templatesItem.keyEquivalentModifierMask == .command &&
                        manual.keyEquivalentModifierMask == [.command,.shift],"Command modifiers")
                require(collaboration.keyEquivalent=="j" && collaboration.isEnabled && !peers.running,"协作入口应不自动联网")
                require(templatesItem.keyEquivalent=="t" && NSApp.sendAction(templatesItem.action!,to:templatesItem.target,from:templatesItem),"我的模板")
                try await check("$('templateLibrary').open && !$('presetCommands').hidden")
                _=try await js("$('presetStart').click();$('presetName').value='合成模板-'+Date.now();$('presetStore').click();return true")
                try await check("!$('presetDialog').open && $('flash').textContent.includes('已存入')")
                require(NSApp.sendAction(templatesItem.action!,to:templatesItem.target,from:templatesItem),"reopen templates")
                try await check("$('templateLibrary').open && $('libraryRows').textContent.includes('合成模板-')")
                _=try await js("$('libraryClose').click();return true")
                print("Native template menu, isolated editor library write and read verified")
                try await check("!$('officeBaseFonts').textContent.includes('.macOffice')")
                try await check("Math.abs(document.querySelector('.view').getBoundingClientRect().bottom-innerHeight)<=1")
                require(manual.title=="工作联系函助手帮助" && manual.keyEquivalent=="/" && manual.image != nil,"原生帮助")
                require(NSApp.helpMenu != nil && manual.menu === NSApp.helpMenu &&
                    ["更新日志","版权声明"].allSatisfy {NSApp.helpMenu?.item(withTitle:$0) != nil},"系统帮助菜单")
                require(NSApp.sendAction(manual.action!,to:manual.target,from:manual),"show guide")
                try await check("letterGuide.active&&$('guideData').textContent.includes('同网协作')")
                _=try await js("letterGuide.close()")
                try await check("!letterGuide.active")
                let startRect=window.frame
                let fullHeight = #"""
                  getComputedStyle(document.documentElement).getPropertyValue('--top-height').trim()==='0px' &&
                  document.querySelector('.top').getBoundingClientRect().height===0 &&
                  ['main','.byline','.view','#draftFooter'].every(selector=>{
                    const r=document.querySelector(selector).getBoundingClientRect();
                    return r.height>0 && Math.abs(r.bottom-innerHeight)<=1
                  })
                """#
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
                    try await check(fullHeight)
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
                // A covered WebKit view may withhold its next frame. Keep
                // AppKit active and drive the same real menu actions without
                // delivering new animation callbacks until both checks pass.
                _=try await js("""
                  const request=window.requestAnimationFrame,cancel=window.cancelAnimationFrame;
                  const pending=new Map();
                  let id=-1;
                  window.requestAnimationFrame=fn=>{pending.set(id,fn);return id--};
                  window.cancelAnimationFrame=key=>{if(!pending.delete(key))cancel.call(window,key)};
                  window.restoreMenuFrames=()=>{
                    window.requestAnimationFrame=request;window.cancelAnimationFrame=cancel;
                    delete window.restoreMenuFrames;
                    for(const fn of pending.values())request.call(window,fn);
                    return id < -1 ? 'held' : 'none';
                  };
                  return 'ready';
                """)
                for key in ["dark","system"] {
                    let current=(toolbar("appearance") as! NSMenuToolbarItem).menu
                    let entry=current.items.first{$0.identifier?.rawValue==key}!
                    require(NSApp.sendAction(entry.action!,to:entry.target,from:entry),"held frame theme action")
                    try await check("$('themeMenu').querySelector('[aria-checked=true]').dataset.theme==='\(key)'")
                    try await waitFor("theme without animation frame "+key){entry.state == .on}
                    let live=(toolbar("appearance") as! NSMenuToolbarItem).menu
                    require(live.items.filter{$0.state == .on}.map{$0.identifier?.rawValue ?? ""} == [key],"live theme mismatch")
                }
                let frames=try await js("return window.restoreMenuFrames()")
                require(frames=="held","theme check must exercise frame suppression")
                print("AppKit theme synchronized while animation callbacks were held")
                // Exercise both sides of the shared 810 px height breakpoint.
                _=try await js("projectUI.choose('工程维改工作报告');return 'selected'")
                for height in [720,960] {
                    window.setFrame(NSRect(origin:startRect.origin,size:NSSize(width:1160,height:CGFloat(height))),display:true)
                    window.contentView?.layoutSubtreeIfNeeded()
                    let expected=Int(web.bounds.height.rounded())
                    try await check("projectUI.kind==='工程维改工作报告' && Math.abs(innerHeight-\(expected))<=1 && (" + fullHeight + ")")
                    let geometry=try await js("return [innerHeight,...['.byline','#draftFooter'].map(k=>innerHeight-document.querySelector(k).getBoundingClientRect().bottom)].join(',')")
                    print("Report viewport height, editor gap, preview gap",geometry)
                }
                _=try await js("projectUI.choose('工作联系函');return 'restored'")
                window.setFrame(NSRect(origin:startRect.origin,size:NSSize(width:1160,height:870)),display:true)
                print("AppKit toolbar and three appearances passed")
                let side=descendants(nav.viewController.view)
                let search=side.compactMap{$0 as? NSSearchField}.first!
                let table=side.compactMap{$0 as? NSTableView}.first!
                require(table.numberOfRows>6 && search.visibleRect.width>100,"visible sidebar controls")
                nav.isCollapsed=true
                try await waitFor("release sidebar width"){self.web.convert(self.web.bounds,to:nil).minX < 5}
                nav.isCollapsed=false
                try await waitFor("restore sidebar"){!search.isHiddenOrHasHiddenAncestor && self.web.convert(self.web.bounds,to:nil).minX > 175}
                // At the narrow inline width exercise the real, single set
                // of sidebar controls, including the AppKit menu key route.
                let sections=side.compactMap{$0 as? NSSegmentedControl}.filter{$0.identifier?.rawValue=="workspaceSections"}
                guard sections.count==1,let tabs=sections.first else {
                    throw NSError(domain:"Missing unique workspaceSections",code:8)
                }
                require(tabs.segmentCount==2 && tabs.label(forSegment:0)=="模板" &&
                        tabs.label(forSegment:1)=="常用" && tabs.selectedSegment==0,"Sidebar sections")
                let pane=nav.viewController.view
                @MainActor func visibleSection(_ index:Int) -> Bool {
                    window.contentView?.layoutSubtreeIfNeeded()
                    let controls=descendants(pane)
                    let left=pane.convert(pane.bounds,to:nil)
                    let editor=web.convert(web.bounds,to:nil)
                    return tabs.selectedSegment==index && !nav.isCollapsed && left.maxX<=editor.minX+1 &&
                        editor.width>=764 && pane.visibleRect.width>=180 &&
                        controls.contains{$0 === search} && controls.contains{$0 === table} &&
                        [tabs,search,table].allSatisfy {
                            $0.window === window && $0.isEnabled && !$0.isHiddenOrHasHiddenAncestor &&
                            $0.visibleRect.width>100 && $0.visibleRect.height>10
                        }
                }
                @MainActor func filterSidebar(_ query:String) {
                    search.stringValue=query
                    search.delegate?.controlTextDidChange?(Notification(name:NSControl.textDidChangeNotification,object:search))
                }
                @MainActor func rowMatching(_ query:String) -> Int? {
                    let needle=query.replacingOccurrences(of:" ",with:"")
                    let matches=(0..<table.numberOfRows).filter { row in
                        guard let cell=table.view(atColumn:0,row:row,makeIfNecessary:true) as? NSTableCellView,
                              let text=cell.textField?.stringValue else { return false }
                        return text.replacingOccurrences(of:" ",with:"").contains(needle)
                    }
                    return matches.count==1 ? matches.first : nil
                }
                window.setFrame(NSRect(origin:startRect.origin,size:NSSize(width:1080,height:680)),display:true)
                try await waitFor("narrow inline template sidebar"){visibleSection(0)}
                require(abs(window.frame.width-1080)<1,"Window expanded past narrow test width")
                filterSidebar("电梯保养通知")
                try await waitFor("initial template filter"){rowMatching("电梯保养通知") != nil}
                tabs.selectedSegment=1
                control(tabs)
                try await waitFor("common actions on same sidebar"){visibleSection(1) && table.numberOfRows>=6}
                let allActions=table.numberOfRows
                for query in ["最近草稿","发文台账","图片文字识别","录音转文字","PDF 复核","我的模板"] {
                    filterSidebar(query)
                    try await waitFor("common search "+query){
                        visibleSection(1) && table.numberOfRows<allActions && rowMatching(query) != nil
                    }
                }
                guard let row=rowMatching("我的模板") else {throw NSError(domain:"No My Templates result",code:9)}
                table.selectRowIndexes(IndexSet(integer:row),byExtendingSelection:false)
                require(table.selectedRow==row,"My Templates row not selectable")
                try await check("!$('templateLibrary').open")
                if ProcessInfo.processInfo.environment["LETTER_REVIEW_FOREGROUND"] == "1" {
                    try await waitFor("foreground editor before My Templates") {
                        NSApp.isActive && self.window.isKeyWindow
                    }
                    print("DesktopQA has the active key window for My Templates")
                } else if !window.isKeyWindow {
                    print("DesktopQA window is not key; check isolated session before diagnosing performFile")
                }
                control(table)
                try await check("$('templateLibrary').open && $('libraryRows').textContent.includes('合成模板-')")
                _=try await js("$('libraryClose').click();return true")
                try await check("!$('templateLibrary').open")
                require(!peers.running && opened==0 && saved.isEmpty,"Unexpected Common action side effects")
                if tabs.selectedSegment != 1 {tabs.selectedSegment=1;control(tabs)}
                try await waitFor("common actions before Command-K"){visibleSection(1)}
                let searchCommands=items.filter{$0.keyEquivalent=="k" && $0.keyEquivalentModifierMask == .command}
                guard searchCommands.count==1,let find=searchCommands.first,find.title=="搜索模板",
                      find.isEnabled,!find.isHiddenOrHasHiddenAncestor,find.target === desktop,
                      let event=NSEvent.keyEvent(with:.keyDown,location:.zero,modifierFlags:.command,
                          timestamp:ProcessInfo.processInfo.systemUptime,windowNumber:window.windowNumber,
                          context:nil,characters:"k",charactersIgnoringModifiers:"k",isARepeat:false,keyCode:40)
                else {throw NSError(domain:"Missing unique Command-K",code:10)}
                require(rootMenu.performKeyEquivalent(with:event),"Command-K dispatch")
                try await waitFor("Command-K returned to template search"){
                    guard visibleSection(0),let responder=self.window.firstResponder else {return false}
                    return responder === search || responder === search.currentEditor()
                }
                require(search.stringValue=="电梯保养通知" && rowMatching("电梯保养通知") != nil,
                        "Common query leaked into template search")
                // With a 1080 pt client, the two side panes and the editor
                // cannot all fit. Command-K must free space before focusing.
                press("document")
                try await waitFor("narrow document replaces navigation"){nav.isCollapsed && !inspector.isCollapsed}
                require(rootMenu.performKeyEquivalent(with:event),"Command-K from narrow inspector")
                try await waitFor("narrow sidebar restored without covering paper"){
                    guard visibleSection(0),inspector.isCollapsed,let responder=self.window.firstResponder else {return false}
                    return responder === search || responder === search.currentEditor()
                }
                require(abs(window.frame.width-1080)<1,"Command-K enlarged the window")
                require(!peers.running,"Sidebar search started collaboration")
                print("Verified narrow sections, six common searches, saved template reuse and Command-K")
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
                // The unbundled DesktopQA executable has no registered title index.
                // Exercise both real entry points, never dispatch a tool.
                let expectedReview:Set<String>=["pdf","ofd","quicklook","attachments","ai","language",
                                                "ocr","speech","kind","integrity","models"]
                guard let center=items.first(where:{$0.title=="文档审阅中心…"}),
                      let action=center.action, let target=center.target as? DocumentReviewCenter else {
                    throw NSError(domain:"Missing review center",code:13)
                }
                let selection="return JSON.stringify([$('body').value,$('body').selectionStart,$('body').selectionEnd])"
                let initialSelection=try await js(selection)
                require(initialSelection == #"["请复核现场并反馈。",1,5]"#,"populated review draft")
                for useMenu in [true,false] {
                    try await waitFor("review command ready"){target.validateMenuItem(center)}
                    if useMenu {
                        require(center.isEnabled && NSApp.sendAction(action,to:target,from:center),"open review menu")
                    } else {press("reviewCenter")}
                    try await waitFor("review sheet"){self.window.attachedSheet?.title == "文档审阅中心"}
                    guard let sheet=window.attachedSheet as? NSPanel,let content=sheet.contentView else {exit(13)}
                    let buttons=descendants(content).compactMap{$0 as? NSButton}
                    let tools=buttons.filter{$0.identifier != nil}
                    require(tools.count == expectedReview.count &&
                            Set(tools.compactMap{$0.identifier?.rawValue}) == expectedReview,
                            "unexpected review tools")
                    for button in tools {
                        guard let selector=button.action,button.target === target,target.responds(to:selector)
                            else {throw NSError(domain:"Unbound review command",code:14)}
                    }
                    guard let close=buttons.first(where:{$0.title=="关闭"}) else {exit(14)}
                    control(close)
                    try await waitFor("review closed"){self.window.attachedSheet == nil && target.validateMenuItem(center)}
                    let current=try await js(selection)
                    require(current==initialSelection && self.saved.isEmpty && self.opened==0 &&
                            self.openURLs.isEmpty,"review cancel changed the selection or launched a tool")
                }
                print("Review center 11 actions, two entrances, selection and cancellation passed")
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
                // Keep the actual PDF button across mode changes. AppKit
                // may detach a hidden arranged view while reading Word.
                try await waitFor("draft inspector expanded"){!inspector.isCollapsed}
                let documentViews=descendants(inspector.viewController.view)
                let buttons=documentViews.compactMap{$0 as? NSButton}
                guard let owner=inspector.viewController as? MacInspector,owner.exportFile != nil,
                      let word=buttons.first(where:{$0.identifier?.rawValue=="export"}),
                      let pdf=buttons.first(where:{$0.identifier?.rawValue=="printPdf"}),
                      word.target === owner,pdf.target === owner,word.action != nil,let pdfAction=pdf.action else {
                    throw NSError(domain:"Missing inspector export controls or callback",code:11)
                }
                @MainActor func checkDocumentButtons(reading:Bool) async throws {
                    try await waitFor("document inspector expanded"){!inspector.isCollapsed}
                    try await waitFor("document exports match mode and toolbar"){
                        self.window.contentView?.layoutSubtreeIfNeeded()
                        return word.title==(reading ? "另存 Word" : "导出 Word") &&
                            word.isEnabled && toolbar("export").isEnabled && !word.isHiddenOrHasHiddenAncestor &&
                            pdf.title=="导出 PDF" && pdf.isHidden==reading && pdf.isEnabled != reading &&
                            pdf.isEnabled==toolbar("printPdf").isEnabled
                    }
                    let wordRect=word.convert(word.bounds,to:nil)
                    require(word.visibleRect.width>50 && word.visibleRect.height>10,"Word export clipped")
                    if !reading {
                        let pdfRect=pdf.convert(pdf.bounds,to:nil)
                        require(!pdf.isHiddenOrHasHiddenAncestor && pdf.visibleRect.width>50 &&
                                pdf.visibleRect.height>10 && !wordRect.intersects(pdfRect),"PDF export clipped or covered")
                    }
                    // Capture only the inspector's outgoing keys. Do not create
                    // duplicate files or consume the existing toolbar checks.
                    let original=owner.exportFile
                    var calls=[String]()
                    owner.exportFile={ calls.append($0) }
                    defer { owner.exportFile=original }
                    control(word)
                    if reading {
                        // Explicit stale sender, even if the button is hidden.
                        require(NSApp.sendAction(pdfAction,to:pdf.target,from:pdf),"PDF guard not reached")
                    } else { control(pdf) }
                    require(calls==(reading ? ["export"] : ["export","printPdf"]),"Wrong inspector dispatch")
                }
                try await checkDocumentButtons(reading:false)
                let only=documentViews.compactMap{$0 as? NSButton}.first{$0.identifier?.rawValue=="toggle"}!
                only.state = .on
                control(only)
                try await check("!document.querySelector('.editor').offsetWidth && $('edit').offsetWidth>0")
                _=try await js("$('edit').click()")
                try await check("document.querySelector('.editor').offsetWidth>0")
                let page=documentViews.compactMap{$0 as? NSPopUpButton}.first{$0.itemArray.contains{$0.representedObject as? String == "high"}}!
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
                try await verifyArchive("Word","docx")
                try await verifyArchive("PDF","pdf")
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
                checkFileKeys(rootMenu,reading:true)
                guard let display=find.menu,let toggle=display.item(withTitle:"显示或隐藏模板库") else {
                    throw NSError(domain:"Missing sidebar menu items",code:13)
                }
                display.update()
                require(!find.isEnabled && !toggle.isEnabled,"Inert sidebar commands enabled in Word mode")
                require(!tabs.isEnabled && !search.isEnabled && !table.isEnabled,"Sidebar active in Word mode")
                require(toolbar("export").toolTip?.hasSuffix("⌘S")==true,"Stale Word shortcut hint")
                press("document")
                try await checkDocumentButtons(reading:true)
                press("document")
                try await waitFor("close Word inspector"){inspector.isCollapsed}
                require(templatesItem.isEnabled && !collaboration.isEnabled,"Word reading commands")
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
                try await waitFor("draft toolbar restored"){toolbar("export").label=="导出 Word"}
                checkFileKeys(rootMenu,reading:false)
                display.update()
                require(find.isEnabled && toggle.isEnabled,"Sidebar menu did not recover after Word")
                require(tabs.isEnabled && search.isEnabled && table.isEnabled,"Sidebar not restored")
                press("document")
                try await checkDocumentButtons(reading:false)
                press("document")
                try await waitFor("close restored draft inspector"){inspector.isCollapsed}
                print("Native save, PDF, reopen, Word import, edit, save copy and return to draft passed")
                outputStem="interview"
                pdfDone=false
                let applied=try await js(#"""
                  const d=projectDocs.blank('约谈记录表');
                  Object.assign(d.sheet,{project:'示范项目',subject:'服务记录核对',day:'2024-02-29',time:'09:20',
                    venue:'会议室',mode:'现场',host:'主持人甲',recorder:'记录人甲',attendees:'代表甲、代表乙',
                    organizer:'样例单位甲',target:'样例单位乙',feedback:'提交复查资料',feedbackBy:'2024-03-01'});
                  if(!projectUI.openDraft(d,true))return 'failed to open interview';
                  $('wfPaste').value='问题及依据\t被约谈方说明\t整改要求\t责任单位或责任人\t完成时限\n核对巡查记录单\t\t提交记录单供核对\t样例单位乙\t2024-03-01';
                  $('wfApplyRows').click();
                  return projectUI.get().sheet.entries[0]?.issue;
                """#)
                require(applied=="核对巡查记录单","paste interview with empty response")
                try await check("$('sheets').textContent.includes('核对巡查记录单')")
                try await waitFor("interview toolbar"){toolbar("export").isEnabled}
                press("export")
                try await waitFor("interview Word"){self.saved.count==4}
                try await verifyArchive("Word","docx")
                try await waitFor("interview PDF toolbar"){toolbar("printPdf").isEnabled}
                press("printPdf")
                try await waitFor("interview PDF"){self.pdfDone}
                try await verifyArchive("PDF","pdf")
                try await check("typeof window.letterFinishWrites==='function' && (await window.letterFinishWrites())===''")
                require(!peers.running,"No collaboration helper before opt-in")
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
