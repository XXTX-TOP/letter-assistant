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
            do {
                let split=window.contentViewController as! NSSplitViewController
                let nav=split.splitViewItems[0],inspector=split.splitViewItems[2]
                try await check("document.documentElement.classList.contains('macOffice')")
                let items=NSApp.mainMenu?.items.compactMap{$0.submenu}.flatMap{$0.items} ?? []
                guard let templatesItem=items.first(where:{$0.identifier?.rawValue=="wordLibrary"}),
                      let manual=items.first(where:{$0.identifier?.rawValue=="guideButton"}),
                      let collaboration=items.first(where:{$0.identifier?.rawValue=="peerButton"})
                else {throw NSError(domain:"Missing template, guide or collaboration menu",code:2)}
                try await waitFor("我的模板 menu ready"){templatesItem.isEnabled}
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
                let visible=window.occlusionState.contains(.visible)
                let visibility=try await js("return document.visibilityState")
                print("Menu state before theme change",visible,visibility)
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
                let expectedActions:Set<String>=["pdf","ofd","quicklook","attachments","ai","language",
                                                   "ocr","speech","kind","integrity","spotlight","models"]
                require(Set(reviewCommands.keys)==expectedActions,"review command set")
                guard let center=items.first(where:{$0.title=="打开文档审阅中心…"}) else {
                    throw NSError(domain:"Missing review menu",code:1)
                }
                let readBody="return $('body').value"
                let original=try await js(readBody)
                require(original=="请复核现场并反馈。","populated review draft")
                for useMenu in [true,false] {
                    if useMenu {
                        require(center.isEnabled && NSApp.sendAction(center.action!,to:center.target,from:center),"open review menu")
                    } else {press("reviewCenter")}
                    try await waitFor("review sheet"){self.reviewPanel != nil && self.window.attachedSheet === self.reviewPanel}
                    guard let sheet=reviewPanel,let content=sheet.contentView else {exit(13)}
                    let buttons=descendants(content).compactMap{$0 as? NSButton}
                    let actions=buttons.compactMap{$0.identifier?.rawValue}.filter{expectedActions.contains($0)}
                    require(actions.count==12 && Set(actions)==expectedActions,"review action buttons")
                    for key in expectedActions {
                        guard let item=reviewCommands[key],let target=item.target,let selector=item.action,
                              target.responds(to:selector) else {throw NSError(domain:"Missing review target "+key,code:2)}
                    }
                    guard let close=buttons.first(where:{$0.title=="关闭"}) else {exit(14)}
                    control(close)
                    try await waitFor("review closed"){self.reviewPanel == nil && self.window.attachedSheet == nil}
                    let after=try await js(readBody)
                    require(original==after && self.saved.isEmpty,"review cancel must not change or save the draft")
                }
                print("Review center 12 actions, two entrances and cancel without editing passed")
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
