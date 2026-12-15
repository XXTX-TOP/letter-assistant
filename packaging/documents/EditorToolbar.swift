import AppKit
import WebKit

/// One toolbar per document. The web view is never removed from its split
/// item. Refusing keyboard focus on mouse down keeps marked text alive.
@MainActor final class EditorToolbar: NSObject, NSToolbarDelegate {
    typealias ID = NSToolbarItem.Identifier
    typealias State = [String: Any]
    private(set) weak var host: DocumentWindow?
    private let bar = NSToolbar(identifier:"DraftBodyToolbar")
    private var previous: NSToolbar?
    private var oldTitle: NSWindow.TitleVisibility = .visible
    private var oldSubtitle = ""
    private var wasVisible = true
    private var controls = [String:NSButton]()
    private(set) var active = false
    private(set) var hasAttachments = false
    private(set) var busy = false
    private var chosen: String?
    private var toggleID = 0
    private var afterMenu: (() -> Void)?
    private let indicator = NSTextField(labelWithString:"")
#if DOCUMENT_SESSION_FIXTURE
    var checkMenu: ((NSMenu) -> Void)?
#endif

    init(host: DocumentWindow) {
        self.host = host
        super.init()
        bar.delegate = self
        bar.displayMode = .iconOnly
        bar.allowsUserCustomization = false
        bar.autosavesConfiguration = false
        indicator.textColor = .secondaryLabelColor
        indicator.font = .systemFont(ofSize:NSFont.smallSystemFontSize,weight:.regular)
        indicator.lineBreakMode = .byTruncatingTail
        indicator.setAccessibilityLabel("保存状态")
    }
    func reflect(_ text: String) {
        guard active, indicator.stringValue != text else { return }
        indicator.stringValue = text
        indicator.setAccessibilityValue(text)
    }
    func reflectStyle(_ style:State) {
        guard active,let button=controls["bodyStyle"] else {return}
        let bold=style["bold"] as? Bool==true,underline=style["underline"] as? Bool==true
        let color=style["color"] as? String ?? ""
        let font=String((style["font"] as? String ?? "").prefix(72))
        var detail=font.isEmpty ? ["模板字体"]:[font]
        if bold { detail.append("加粗") }
        if underline { detail.append("下划线") }
        var tint:NSColor = .labelColor
        switch color {
        case "FF0000": tint = .systemRed;detail.append("红色")
        case "0000FF": tint = .systemBlue;detail.append("蓝色")
        case "000000": detail.append("黑色")
        default:
            if color.count==6,let value=UInt32(color,radix:16) {
                detail.append("#"+color)
                let selected=NSColor(srgbRed:CGFloat((value>>16)&255)/255,green:CGFloat((value>>8)&255)/255,
                                     blue:CGFloat(value&255)/255,alpha:1)
                // Preserve contrast on both light and dark toolbars.
                tint=NSColor(name:nil){ appearance in
                    let dark=appearance.bestMatch(from:[.aqua,.darkAqua]) == .darkAqua
                    return selected.blended(withFraction:0.5,of:dark ? .white:.black) ?? .labelColor
                }
            }
        }
        let fontUI=NSFont.systemFont(ofSize:NSFont.systemFontSize,weight:bold ? .bold:.medium)
        button.attributedTitle=NSAttributedString(string:"格式",attributes:[.font:fontUI,
            .foregroundColor:tint,.underlineStyle:underline ? NSUnderlineStyle.single.rawValue:0])
        button.contentTintColor=tint
        let help=detail.joined(separator:"、")
        button.toolTip="格式  ⌃⌘M\n"+help
        button.setAccessibilityHelp(help)
    }
    func set(_ on: Bool, photos: Bool, names: Bool) {
        guard on != active, let host, let window=host.window else { return }
        active = on
        toggleID += 1
        if on {
            previous = window.toolbar; wasVisible = previous?.isVisible ?? false
            oldTitle = window.titleVisibility; oldSubtitle = window.subtitle
            hasAttachments = photos || names
            window.subtitle = ""
            window.titleVisibility = .hidden
            window.toolbar = bar
            bar.isVisible = true
            // Availability can change if the current template changed.
            let clip = ID("bodyClip")
            if let index = bar.items.firstIndex(where: { $0.itemIdentifier == clip }) {
                if !hasAttachments { bar.removeItem(at:index) }
            } else if hasAttachments { bar.insertItem(withItemIdentifier:clip,at:bar.items.count) }
            reflect(host.saveStatus)
        } else {
            window.toolbar = previous
            previous?.isVisible = wasVisible
            window.titleVisibility = oldTitle
            window.subtitle = oldSubtitle
            previous = nil; hasAttachments = false
            (host.web as? DocumentWebView)?.disableCapture()
        }
    }
    func dispose() {
        toggleID += 1;active=false;afterMenu=nil
        (host?.web as? DocumentWebView)?.disableCapture()
        bar.delegate=nil;previous=nil;controls.removeAll();host=nil
    }
    func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [ID] {
        [ID("bodyBack"),ID("bodyStatus"),.flexibleSpace,ID("bodyStyle"),ID("bodyClip")]
    }
    func toolbarDefaultItemIdentifiers(_ toolbar: NSToolbar) -> [ID] {
        toolbarAllowedItemIdentifiers(toolbar).filter { hasAttachments || $0.rawValue != "bodyClip" }
    }
    func toolbar(_ toolbar: NSToolbar, itemForItemIdentifier id: ID,
                 willBeInsertedIntoToolbar flag: Bool) -> NSToolbarItem? {
        let item=NSToolbarItem(itemIdentifier:id)
        item.autovalidates=false
        if id.rawValue=="bodyStatus" {
            item.label="保存状态"
            indicator.frame.size = NSSize(width:145,height:18)
            item.view=indicator
            return item
        }
        let title: String, icon: String, key: String
        switch id.rawValue {
        case "bodyBack": (title,icon,key) = ("返回","chevron.left","⌃⌘E")
        case "bodyStyle": (title,icon,key) = ("格式","paintbrush","⌃⌘M")
        case "bodyClip": (title,icon,key) = ("添加附件","paperclip","⌃⌘A")
        default:return nil
        }
        let button=NSButton(title:id.rawValue=="bodyClip" ? "" : title, target:self,action:#selector(clicked(_:)))
        button.bezelStyle = .texturedRounded
        button.refusesFirstResponder = true
        button.font = .systemFont(ofSize:NSFont.systemFontSize,weight:.medium)
        button.image=NSImage(systemSymbolName:icon,accessibilityDescription:nil)
        if button.image == nil && button.title.isEmpty { button.title=title }
        button.imagePosition = button.title.isEmpty ? .imageOnly : .imageLeading
        button.identifier = .init(id.rawValue)
        button.toolTip=title+"  "+key
        button.setAccessibilityLabel(title)
        button.sizeToFit()
        controls[id.rawValue]=button
        item.label=title;item.toolTip=button.toolTip;item.view=button
        item.visibilityPriority = .high
        return item
    }
    @objc private func clicked(_ button: NSButton) {
        switch button.identifier?.rawValue {
        case "bodyBack":host?.performCommand("focusBody")
        case "bodyStyle":showStyles()
        case "bodyClip":showAttachments()
        default:break
        }
    }
    @discardableResult private func entry(_ menu:NSMenu, _ label:String, _ key:String, _ symbol:String? = nil,
                                          checked:Bool=false, shortcut:String="") -> NSMenuItem {
        let item=menu.addItem(withTitle:label,action:#selector(picked(_:)),keyEquivalent:shortcut)
        item.representedObject=key;item.target=self
        item.state=checked ? .on : .off
        if let symbol { item.image=NSImage(systemSymbolName:symbol,accessibilityDescription:nil) }
        return item
    }
    @objc private func picked(_ item: NSMenuItem) { chosen = item.representedObject as? String }

    func styles(_ state:State) -> NSMenu {
        let menu=NSMenu(title:"格式"), fonts=NSMenu(title:"字体")
        let face=state["face"] as? String ?? ""
        let rows=(state["fonts"] as? [[String]] ?? []).filter { $0.count==2 && !$0[0].isEmpty && !$0[1].isEmpty }
        if !rows.isEmpty {
            entry(menu,"字体","fonts","textformat").submenu=fonts
            entry(fonts,"使用模板字体","font:",checked:face.isEmpty)
            for row in rows { entry(fonts,row[1],"font:"+row[0],checked:row[0]==face) }
            menu.addItem(.separator())
        }
        entry(menu,"加粗","bold","bold",checked:state["bold"] as? Bool == true,shortcut:"b")
        entry(menu,"下划线","underline","underline",checked:state["underline"] as? Bool == true,shortcut:"u")
        let value=state["color"] as? String
        for (name,hex,tint) in [("标红","FF0000",NSColor.systemRed),("黑色","000000",.labelColor),("蓝色","0000FF",.systemBlue)] {
            let item=entry(menu,name,"color:"+hex,checked:value==hex)
            item.image=NSImage(size:NSSize(width:16,height:16),flipped:false) { rect in
                tint.setFill();NSBezierPath(ovalIn:rect.insetBy(dx:2,dy:2)).fill();return true
            }
        }
        entry(menu,"自选颜色…","custom","paintpalette")
        entry(menu,"清除格式","clear","eraser")
        menu.addItem(.separator())
        let list=NSMenu(title:"列表")
        entry(menu,"列表","list","list.bullet").submenu=list
        entry(list,state["project"] as? Bool == true ? "小标题":"一级标题","heading","textformat.size")
        entry(list,"数字分项","number","list.number")
        entry(list,"项目符号","bullet","list.bullet")
        return menu
    }

    func attachments(_ state:State) -> NSMenu {
        let menu=NSMenu(title:"添加附件")
        if state["photos"] as? Bool == true {
            if state["newGroup"] as? Bool == true {
                entry(menu,"选取照片…","photo","photo.on.rectangle")
            }
            if let captions = state["captions"] as? [[Any]], !captions.isEmpty {
                let edit=NSMenu(title:"编辑图注")
                entry(menu,edit.title,"captions","text.below.photo").submenu=edit
                for row in captions where row.count==2 {
                    guard let n=row[0] as? Int,let text=row[1] as? String else {continue}
                    entry(edit,"第 \(n+1) 组 · "+(text.isEmpty ? "填写图注":String(text.prefix(26))),"caption:\(n)")
                }
            }
            if let groups = state["groups"] as? [[Any]], !groups.isEmpty {
                let existing=NSMenu(title:"添加到已有图片组")
                entry(menu,existing.title,"groups","rectangle.stack.badge.plus").submenu=existing
                for group in groups where group.count==2 {
                    guard let n=group[0] as? Int,let label=group[1] as? String else {continue}
                    entry(existing,"第 \(n+1) 组 · "+label.replacingOccurrences(of:"\n",with:" "),"group:\(n)")
                }
            }
        }
        if state["names"] as? Bool == true {
            if menu.numberOfItems>0 {menu.addItem(.separator())}
            entry(menu,"附加文件（仅列名称）…","name","doc.badge.plus")
        }
        return menu
    }

    func showStyles() { open(attachment:false) }
    func showAttachments() { if hasAttachments { open(attachment:true) } }
    private func open(attachment: Bool) {
        guard active,!busy,let host,let window=host.window,
              let anchor=controls[attachment ? "bodyClip":"bodyStyle"],window.attachedSheet==nil else {return}
        busy = true
        let session=toggleID
        Task { @MainActor in
            defer {
                busy=false
                let next=afterMenu
                afterMenu=nil
                next?()
            }
            var token:Int?, failure:Error?
            var allowCamera=false
            do {
                guard let state=try await host.call("return letterFocus.snapshot()") as? State,
                      let id=state["id"] as? Int, session==toggleID else {return}
                token=id
                chosen=nil
                guard window.isKeyWindow else {throw CancellationError()}
                let menu=attachment ? attachments(state):styles(state)
                guard menu.numberOfItems>0 else {throw BodyAttachmentError.count}
#if DOCUMENT_SESSION_FIXTURE
                if !attachment {checkMenu?(menu)}
#endif
                let point=NSPoint(x:anchor.bounds.midX,y:anchor.isFlipped ? anchor.bounds.maxY:anchor.bounds.minY)
                let location=anchor.convert(point,to:nil)
                if attachment, state["newGroup"] as? Bool == true,
                   let web=host.web as? DocumentWebView,
                   let event=NSEvent.mouseEvent(with:.leftMouseDown, location:location,modifierFlags:[],
                    timestamp:ProcessInfo.processInfo.systemUptime,windowNumber:window.windowNumber,
                    context:nil,eventNumber:0,clickCount:1,pressure:1) {
                    // AppKit adds Continuity Camera contextually. No made-up
                    // device rows and no polling of accounts or cameras.
                    allowCamera=true
                    web.captureMenu(menu,event:event) { [weak owner = self] bytes,pdf in
                        owner?.acceptCamera(bytes,pdf:pdf,id:id,session:session)
                    }
                } else {
                    menu.popUp(positioning:nil,at:point,in:anchor)
                }
                guard session==toggleID else {return}
                if let choice=chosen {
                    (host.web as? DocumentWebView)?.disableCapture()
                    if attachment {try await chooseAttachment(choice,id:id,state:state)}
                    else {try await style(choice,state:state,id:id)}
                }
            } catch is CancellationError { /* Dismiss without changing the draft. */ }
            catch { failure=error }
            if let token, session==toggleID {
                let hold = allowCamera && chosen == nil && failure == nil
                _ = try? await host.call("return letterFocus.release(id,hold)",["id":token,"hold":hold])
            }
            if let failure, session==toggleID { host.present(failure) }
        }
    }
    func style(_ choice:String,state:State,id:Int) async throws {
        guard let host else {return}
        var parts=choice.split(separator:":",maxSplits:1,omittingEmptySubsequences:false).map(String.init)
        if choice=="custom" {
            guard let window=host.window,
                  let hex=await BodyColor.choose(in:window,current:state["color"] as? String) else {return}
            parts=["color",hex]
        }
        guard let name=parts.first else {return}
        let args:State=["id":id,"action":name,"value":parts.count==2 ? parts[1]:""]
        guard try await host.call("return letterFocus.apply(id,action,value)",args) as? Bool == true
        else {throw DocumentIssue.changed}
    }
}

@MainActor private enum BodyColor {
    static func choose(in window:NSWindow,current:String?) async -> String? {
        let panel=NSAlert()
        panel.messageText="自选文字颜色"
        panel.informativeText="点按色块选择颜色，确认后应用到原选区。"
        let well=NSColorWell(frame:NSRect(x:0,y:0,width:88,height:36))
        let value=UInt32(current ?? "",radix:16) ?? 0x157851
        well.color=NSColor(srgbRed:CGFloat((value>>16)&255)/255,green:CGFloat((value>>8)&255)/255,
                           blue:CGFloat(value&255)/255,alpha:1)
        panel.accessoryView=well
        panel.addButton(withTitle:"应用");panel.addButton(withTitle:"取消")
        let response:NSApplication.ModalResponse=await withCheckedContinuation { continuation in
            panel.beginSheetModal(for:window) { continuation.resume(returning:$0) }
        }
        well.deactivate()
        guard response == .alertFirstButtonReturn,let color=well.color.usingColorSpace(.sRGB) else {return nil}
        return [color.redComponent,color.greenComponent,color.blueComponent]
            .map {String(format:"%02X", max(0,min(255,Int(($0*255).rounded()))))}.joined()
    }
}

@MainActor extension EditorToolbar {
    private func chooseAttachment(_ choice:String,id:Int,state:State) async throws {
        guard let host,let window=host.window else {return}
        let index=Int(choice.split(separator:":").last ?? "") ?? -1
        if choice.hasPrefix("caption:") {
            guard let rows=state["captions"] as? [[Any]],
                  let row=rows.first(where:{$0.count==2 && $0[0] as? Int==index}),
                  let text=row[1] as? String else {throw BodyAttachmentError.stale}
            let alert=NSAlert()
            alert.messageText="第 \(index+1) 组图片说明"
            alert.informativeText="图注会随本组图片保存和导出，最多 150 个字符。"
            let field=NSTextField(string:text);field.frame.size=NSSize(width:340,height:24)
            alert.accessoryView=field;alert.window.initialFirstResponder=field
            alert.addButton(withTitle:"完成");alert.addButton(withTitle:"取消")
            let result:NSApplication.ModalResponse=await withCheckedContinuation { c in
                alert.beginSheetModal(for:window) { c.resume(returning:$0) }
            }
            guard result == .alertFirstButtonReturn else {return}
            guard field.stringValue.utf16.count<=150,field.stringValue.rangeOfCharacter(from:.newlines)==nil
            else {throw BodyAttachmentError.caption}
            try await check("return letterFocus.caption(id,index,text)",["id":id,"index":index,"text":field.stringValue])
            return
        }
        let pictures=choice=="photo"||choice.hasPrefix("group:")
        guard pictures || choice=="name" else {throw BodyAttachmentError.stale}
        let panel=NSOpenPanel()
        panel.canChooseDirectories=false;panel.canChooseFiles=true;panel.allowsMultipleSelection=true
        panel.resolvesAliases=false
        panel.title=pictures ? "添加照片":"添加附件名称"
        panel.prompt=pictures ? "添加照片":"列入附件"
        panel.message=pictures ? (index>=0 ? "添加到第 \(index+1) 组，保留原图注。":"每张照片独立成组，放在正文后。支持 JPG 和 PNG。"):
            "仅在文稿附件栏列出文件名。请随文另附文件，原件不会嵌入 Word。"
        if pictures { panel.allowedContentTypes=[.jpeg,.png] }
        let result:NSApplication.ModalResponse=await withCheckedContinuation { c in
            panel.beginSheetModal(for:window) { c.resume(returning:$0) }
        }
        guard result == .OK, !panel.urls.isEmpty else { return }
        guard panel.urls.count<=80 else {throw BodyAttachmentError.count}
        if !pictures {
            let originals=try await AttachmentImages.shared.names(panel.urls)
            try await names(originals,id:id)
        } else {
            let urls=panel.urls
            try await insert(count:urls.count,id:id,group:index) { offset in
                try await AttachmentImages.shared.original(urls[offset])
            }
        }
    }

    private func acceptCamera(_ bytes:Data,pdf:Bool,id:Int,session:Int) {
        // AppKit may return data after dismissal. Resume the original
        // selection only if this exact document and generation still match.
        if busy {
            afterMenu = { [weak self] in self?.acceptCamera(bytes,pdf:pdf,id:id,session:session) }
            return
        }
        Task { @MainActor [weak self] in
            guard let self,let host=self.host,session==self.toggleID else {return}
            guard !self.busy,session==self.toggleID,let window=host.window else {return}
            self.busy=true
            defer {self.busy=false}
            do {
                try await check("return letterFocus.resumeCapture(id)",["id":id])
                let files=try await AttachmentImages.shared.camera(bytes,isPDF:pdf)
                guard session==self.toggleID else {return}
                let alert=NSAlert()
                alert.messageText=pdf ? "将扫描件作为图片添加？":"添加这张照片？"
                alert.informativeText=pdf ? "共 \(files.count) 页，将逐页转成图片附在正文后。文稿不保存 PDF 原件。":"照片将单独成组，可在回形针菜单编辑图注。"
                alert.addButton(withTitle:"添加");alert.addButton(withTitle:"取消")
                let answer:NSApplication.ModalResponse=await withCheckedContinuation { c in
                    alert.beginSheetModal(for:window) { c.resume(returning:$0) }
                }
                if answer == .alertFirstButtonReturn {
                    try await insert(count:files.count,id:id) {files[$0]}
                }
            } catch {host.present(error)}
            _ = try? await host.call("return letterFocus.release(id)",["id":id])
        }
    }

    private func check(_ script:String,_ args:State, failure:BodyAttachmentError = .stale) async throws {
        guard let host,try await host.call(script,args) as? Bool==true else {throw failure}
    }
    func names(_ names:[String],id:Int) async throws {
        try await check("return letterFocus.attachNames(id,names)",["id":id,"names":names],failure:.invalidName)
    }
    func insert(count:Int,id:Int,group:Int = -1,read:(Int) async throws -> BodyPicture) async throws {
        do {
            try await check("return letterFocus.beginImages(id,group,count)",["id":id,"group":group,"count":count],failure:.count)
            try await stage(count:count,id:id,read:read)
            try Task.checkCancellation()
            try await check("return letterFocus.commitImages(id)",["id":id])
        } catch {
            if let host { _ = try? await host.call("return letterFocus.release(id)",["id":id]) }
            throw error
        }
    }
    private func stage(count:Int,id:Int,read:(Int) async throws -> BodyPicture) async throws {
        for index in 0..<count {
            try Task.checkCancellation()
            let file=try await read(index)
            guard file.bytes.count<=AttachmentImages.one else {throw BodyAttachmentError.tooLarge}
            // Multiple of three, so concatenating the separately encoded
            // chunks gives exactly the original base64 stream.
            let block=144*1024
            for start in stride(from:0,to:file.bytes.count,by:block) {
                try Task.checkCancellation()
                let data=file.bytes[start..<min(file.bytes.count,start+block)].base64EncodedString()
                try await check("return letterFocus.pushImage(id,part)",["id":id,"part":data])
            }
            try await check("return await letterFocus.decodeImage(id,mime)",["id":id,"mime":file.mime],failure:.invalid)
        }
    }
}
