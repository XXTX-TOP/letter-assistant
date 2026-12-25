import Cocoa
import UniformTypeIdentifiers
import PDFKit
import ImageIO
@MainActor
final class NativeOfficeLinks:NSObject,NSSharingServicePickerDelegate {
    enum Action:Equatable {
        case pages,numbers,preview,share
        var title:String {
            switch self {
            case .pages:return "用 Pages 打开已导出的 Word…"
            case .numbers:return "用 Numbers 打开已导出的台账 CSV…"
            case .preview:return "用系统预览打开已保存的 PDF…"
            case .share:return "用系统共享已保存的成品…"
            }
        }
        var suffixes:[String] {
            switch self {
            case .pages:return ["docx"]
            case .numbers:return ["csv"]
            case .preview:return ["pdf"]
            case .share:return ["docx","csv","pdf","ofd"]
            }
        }
        var bundleID:String? {
            switch self {
            case .pages:return "com.apple.iWork.Pages"
            case .numbers:return "com.apple.iWork.Numbers"
            case .preview:return "com.apple.Preview"
            case .share:return nil
            }
        }
    }
    typealias Choose = (Action,NSWindow,@escaping(URL?)->Void)->Void
    typealias Locate = (String)->URL?
    typealias Open = (URL,URL,@escaping(Bool)->Void)->Void
    typealias PresentShare = (URL,NSView)->Void
    private weak var owner:NSWindow?
    private var operation:UUID?
    private var picker:NSSharingServicePicker?
    private var scan:NativeScanAttachment?
    private let choose:Choose,locate:Locate,launch:Open
    private let shareFixture:PresentShare?
    init(choose:Choose?=nil,locate:Locate?=nil,launch:Open?=nil,presentShare:PresentShare?=nil) {
        self.choose=choose ?? Self.chooseFile
        self.locate=locate ?? {NSWorkspace.shared.urlForApplication(withBundleIdentifier:$0)}
        self.launch=launch ?? {file,app,done in
            let config=NSWorkspace.OpenConfiguration()
            NSWorkspace.shared.open([file],withApplicationAt:app,configuration:config){running,error in
                DispatchQueue.main.async {done(running != nil && error == nil)}
            }
        }
        self.shareFixture=presentShare
        super.init()
    }
    static let maximum=300*1024*1024
    static func allowed(_ url:URL,for action:Action)->Bool {
        guard url.isFileURL,action.suffixes.contains(url.pathExtension.lowercased()),
              let values=try? url.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.isAliasFileKey,.fileSizeKey]),
              values.isRegularFile==true,values.isSymbolicLink==false,values.isAliasFile != true,
              let size=values.fileSize,size>0,size<=maximum else{return false}
        return true
    }
    private static func chooseFile(_ action:Action,_ owner:NSWindow,_ done:@escaping(URL?)->Void) {
        let panel=NSOpenPanel();panel.canChooseDirectories=false;panel.canChooseFiles=true
        panel.allowsMultipleSelection=false;panel.resolvesAliases=false
        // An OFD UTI might not be registered on this Mac. The final extension
        // and regular-file checks are still mandatory for every selection.
        panel.allowedContentTypes=action == .share ? [.data] : action.suffixes.map {UTType(filenameExtension:$0) ?? .data}
        panel.message="请选择您已保存、希望交给此应用或系统共享的成品。不读取或导出当前编辑中的文稿。"
        panel.beginSheetModal(for:owner){response in done(response == .OK ? panel.url:nil)}
    }
    func add(to menu:NSMenu,owner:NSWindow) {
        self.owner=owner
        let submenu=NSMenu(title:"办公联动"),entry=NSMenuItem()
        menu.addItem(entry);entry.submenu=submenu
        for (action,selector) in [(Action.pages,#selector(pages(_:))),(Action.numbers,#selector(numbers(_:))),(Action.preview,#selector(preview(_:))),(Action.share,#selector(share(_:)))] {
            let item=submenu.addItem(withTitle:action.title,action:selector,keyEquivalent:"");item.target=self
        }
        submenu.addItem(.separator())
        let scanItem=submenu.addItem(withTitle:"接力相机 · 接收扫描附件…",action:#selector(scanAttachment(_:)),keyEquivalent:"");scanItem.target=self
        let camera=NSMenuItem(title:"从 iPhone 或 iPad 导入",action:nil,keyEquivalent:"")
        camera.identifier=NSMenuItem.importFromDeviceIdentifier;submenu.addItem(camera)
    }
    private func notice(_ message:String,_ window:NSWindow) {
        guard window.attachedSheet==nil else{return}
        let alert=NSAlert();alert.messageText=message;alert.addButton(withTitle:"知道了")
        alert.beginSheetModal(for:window,completionHandler:nil)
    }
    @objc private func pages(_ sender:Any?){perform(.pages)}
    @objc private func numbers(_ sender:Any?){perform(.numbers)}
    @objc private func preview(_ sender:Any?){perform(.preview)}
    @objc private func share(_ sender:Any?){perform(.share)}
    private func perform(_ action:Action) {
        guard let owner,owner.isVisible,owner.attachedSheet==nil,operation==nil,picker==nil,
              scan?.isVisible != true else{return}
        let token=UUID();operation=token
        choose(action,owner){[weak self,weak owner] url in
            guard let self,self.operation==token else{return}
            DispatchQueue.main.async {
                guard let owner,self.operation==token,owner.isVisible else {if self.operation==token {self.operation=nil};return}
                guard let url else{self.operation=nil;return}
                guard Self.allowed(url,for:action) else{self.operation=nil;self.notice("仅支持所列格式、非替身和非符号链接的已保存成品。",owner);return}
                if let id=action.bundleID {
                    guard let app=self.locate(id),app.isFileURL else{
                        self.operation=nil;self.notice("未找到所选办公应用。文件保持原样，可在 Finder 中自行打开。",owner);return
                    }
                    self.launch(url,app){[weak self,weak owner] ok in
                        guard let self,self.operation==token else{return}
                        self.operation=nil
                        if !ok,let owner,owner.isVisible {self.notice("该应用未能打开文件。原文件没有修改。",owner)}
                    }
                } else {
                    guard let anchor=owner.contentView,anchor.window===owner else{self.operation=nil;return}
                    if let fixture=self.shareFixture {fixture(url,anchor);self.operation=nil;return}
                    let picker=NSSharingServicePicker(items:[url]);picker.delegate=self
                    self.picker=picker
                    let rect=NSRect(x:anchor.bounds.midX,y:anchor.bounds.maxY-12,width:1,height:1)
                    picker.show(relativeTo:rect,of:anchor,preferredEdge:.minY)
                    self.operation=nil
                    // The system, not our app, handles the selected service.
                }
            }
        }
    }
    func sharingServicePicker(_ sharingServicePicker:NSSharingServicePicker,didChoose service:NSSharingService?) {
        guard picker===sharingServicePicker else{return}
        picker=nil
    }
    @objc private func scanAttachment(_ sender:Any?) {
        guard let owner,owner.isVisible,owner.attachedSheet==nil,operation==nil,picker==nil else{return}
        if let scan,scan.isVisible {scan.bringForward();return}
        let next=NativeScanAttachment();scan=next
        next.show()
    }
    var blocksQuit:Bool {scan?.hasUnsavedCapture==true}
    func bringScanForQuit(){scan?.bringForward()}
    func stop(){operation=nil;picker?.delegate=nil;picker=nil;scan?.stop();scan=nil}
}

@MainActor
struct NativeScanPayload {
    let type:UTType
    let suffix:String
    let bytes:Data
    static let maximum=20*1024*1024
    // Prefer PDF (including multi-page scans) to an image preview.
    static let formats:[(NSPasteboard.PasteboardType,UTType,String)]=[
        (.pdf,.pdf,"pdf"),(.png,.png,"png"),(NSPasteboard.PasteboardType("public.jpeg"),.jpeg,"jpg"),(.tiff,.tiff,"tiff")
    ]
    static func supports(_ type:NSPasteboard.PasteboardType)->Bool {formats.contains{$0.0==type}}
    static func payload(_ bytes:Data,type:UTType,suffix:String)->NativeScanPayload? {
        guard !bytes.isEmpty,bytes.count<=maximum,formats.contains(where:{$0.1==type&&$0.2==suffix}) else{return nil}
        if type == .pdf {
            guard bytes.starts(with:Data("%PDF-".utf8)),
                  let pdf=PDFDocument(data:bytes),!pdf.isEncrypted,!pdf.isLocked,(1...100).contains(pdf.pageCount) else{return nil}
        } else {
            let options=[kCGImageSourceShouldCache:false] as CFDictionary
            guard let source=CGImageSourceCreateWithData(bytes as CFData,options),
                  let actual=CGImageSourceGetType(source),actual as String == type.identifier else{return nil}
            let count=CGImageSourceGetCount(source)
            guard (1...100).contains(count) else{return nil}
            var total=0
            for i in 0..<count {
                guard let properties=CGImageSourceCopyPropertiesAtIndex(source,i,options) as? [CFString:Any],
                      let w=(properties[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue,
                      let h=(properties[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue,
                      w>0,h>0,w<=30000,h<=30000,w<=50_000_000/h else{return nil}
                let pixels=w*h;guard pixels<=50_000_000-total else{return nil};total+=pixels
            }
        }
        return NativeScanPayload(type:type,suffix:suffix,bytes:bytes)
    }
    static func from(_ pasteboard:NSPasteboard)->NativeScanPayload? {
        guard let items=pasteboard.pasteboardItems,items.count==1,let item=items.first else{return nil}
        for (pasteType,type,suffix) in formats where item.types.contains(pasteType) {
            guard let bytes=item.data(forType:pasteType) else{return nil}
            return payload(bytes,type:type,suffix:suffix)
        }
        return nil
    }
}
@MainActor
final class NativeScanReceiver:NSView,NSServicesMenuRequestor {
    var accepting=false
    var received:((NativeScanPayload)->Void)?
    override var acceptsFirstResponder:Bool {true}
    override func mouseDown(with event:NSEvent){window?.makeFirstResponder(self)}
    override func validRequestor(forSendType sendType:NSPasteboard.PasteboardType?,returnType:NSPasteboard.PasteboardType?)->Any? {
        guard accepting,window?.isKeyWindow==true,sendType==nil,
              let returnType,NativeScanPayload.supports(returnType) else{return nil}
        return self
    }
    @objc func readSelection(from pasteboard:NSPasteboard)->Bool {
        guard accepting,window?.isVisible==true,let payload=NativeScanPayload.from(pasteboard) else{return false}
        accepting=false;received?(payload);return true
    }
}
@MainActor
final class NativeScanAttachment:NSObject,NSWindowDelegate {
    private var panel:NSPanel?
    private var payload:NativeScanPayload?
    private var saving=false
    private let receiver=NativeScanReceiver(frame:.zero)
    private let text=NSTextField(wrappingLabelWithString:"")
    private let saveButton=NSButton(title:"另存为新附件…",target:nil,action:nil)
    private let discardButton=NSButton(title:"丢弃接收内容",target:nil,action:nil)
    private let writer=NativeWriter()
    var isVisible:Bool {panel?.isVisible==true}
    var hasUnsavedCapture:Bool {payload != nil || saving}
    func show() {
        let window=NSPanel(contentRect:NSRect(x:0,y:0,width:540,height:230),styleMask:[.titled,.closable],backing:.buffered,defer:false)
        window.title="接力相机 · 扫描附件";window.isReleasedWhenClosed=false;window.delegate=self;panel=window
        let hint=NSTextField(wrappingLabelWithString:"在此接收窗口打开时，从“办公联动”菜单选择系统提供的 iPhone / iPad 扫描文稿或拍照。若系统未显示设备，可先在 Finder 保存扫描件。接收后需主动另存附件，不会改写正文或上传。")
        let stack=NSStackView(views:[hint,text,NSStackView(views:[saveButton,discardButton])])
        stack.orientation = .vertical;stack.alignment = .leading;stack.spacing=14
        stack.translatesAutoresizingMaskIntoConstraints=false
        receiver.addSubview(stack);window.contentView=receiver
        NSLayoutConstraint.activate([stack.leadingAnchor.constraint(equalTo:receiver.leadingAnchor,constant:20),stack.trailingAnchor.constraint(equalTo:receiver.trailingAnchor,constant:-20),stack.topAnchor.constraint(equalTo:receiver.topAnchor,constant:20)])
        saveButton.target=self;saveButton.action=#selector(save);discardButton.target=self;discardButton.action=#selector(discard)
        receiver.received={[weak self] payload in self?.payload=payload;self?.update()}
        update();window.center();window.makeKeyAndOrderFront(nil);window.makeFirstResponder(receiver)
    }
    func bringForward(){panel?.makeKeyAndOrderFront(nil);panel?.makeFirstResponder(receiver)}
    private func update(){
        receiver.accepting=payload==nil && !saving
        saveButton.isEnabled=payload != nil && !saving;discardButton.isEnabled=payload != nil && !saving
        if saving{text.stringValue="正在另存附件，请稍候。"}
        else if let p=payload{text.stringValue="已接收 "+p.suffix.uppercased()+" 附件，等待另存或丢弃。"}
        else{text.stringValue="等待您选择接力相机。支持 PDF、PNG、JPEG、TIFF，不超过 20 MB。"}
    }
    @objc private func discard(){guard !saving else{return};payload=nil;update();panel?.makeFirstResponder(receiver)}
    @objc private func save(){
        guard let panel,let p=payload,!saving,panel.attachedSheet==nil else{return}
        saving=true;update();let picker=NSSavePanel()
        picker.message="请为扫描附件选择新的文件名。原始字节保留，不覆盖已有文件。"
        picker.allowedContentTypes=[p.type];picker.allowsOtherFileTypes=false;picker.isExtensionHidden=false
        picker.nameFieldStringValue="扫描附件."+p.suffix
        picker.beginSheetModal(for:panel){[weak self] result in
            guard let self else{return}
            guard result == .OK,let url=picker.url else{self.saving=false;self.update();return}
            Task { @MainActor [weak self] in
                guard let self else{return}
                do{
                    let suffix=url.pathExtension.lowercased()
                    let extensions=p.type == .jpeg ? ["jpg","jpeg"] : p.type == .tiff ? ["tiff","tif"] : [p.suffix]
                    guard url.isFileURL,extensions.contains(suffix),try NativeWriter.identity(url)=="new" else{throw NativeWriter.Failure.changed}
                    _=try await self.writer.save(url,bytes:p.bytes,expecting:"new")
                    self.payload=nil;self.saving=false;self.update()
                    self.text.stringValue="附件已另存，原始字节保留。可继续扫描。"
                }catch{
                    self.saving=false;self.update()
                    self.text.stringValue="未另存成功。请选择未使用的新文件名，接收内容仍保留。"
                }
                self.panel?.makeFirstResponder(self.receiver)
            }
        }
    }
    func windowShouldClose(_ sender:NSWindow)->Bool {
        guard !saving else{return false}
        guard payload != nil else{return true}
        let alert=NSAlert();alert.messageText="扫描附件尚未另存"
        alert.informativeText="请先另存附件，或明确丢弃本次接收内容。"
        alert.addButton(withTitle:"返回另存");alert.addButton(withTitle:"丢弃并关闭")
        return alert.runModal() == .alertSecondButtonReturn
    }
    func windowWillClose(_ notification:Notification){stop()}
    func stop(){receiver.accepting=false;receiver.received=nil;payload=nil;panel?.delegate=nil;panel?.orderOut(nil);panel=nil}
}
