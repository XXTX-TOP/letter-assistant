#if compiler(>=6.2)
import AppKit

/// An on-demand inspector. This presents, but never stores, editor selections.
/// All menu values are stable identifiers from the local document engine.
@available(macOS 26, *)
@MainActor
final class MacInspector: NSViewController {
    var perform: ((String,String)->Void)?
    var exportFile: ((String)->Void)?
    private let wordExport=NSButton(title:"导出 Word",target:nil,action:nil)
    private let pdfExport=NSButton(title:"导出 PDF",target:nil,action:nil)
    private let format = NSStackView()
    private let document = NSStackView()
    private let heading = NSTextField(labelWithString:"格式")
    private let familyCount = NSTextField(labelWithString:"")
    private let range = NSTextField(wrappingLabelWithString:"")
    private let rights = NSTextField(wrappingLabelWithString:"")
    private let documentKind = NSTextField(wrappingLabelWithString:"")
    private let display = NSTextField(labelWithString:"")
    private let only = NSButton(checkboxWithTitle:"仅显示文稿",target:nil,action:nil)
    private let follow = NSButton(checkboxWithTitle:"预览跟随输入",target:nil,action:nil)
    private let embed = NSButton(checkboxWithTitle:"嵌入允许的字体",target:nil,action:nil)
    private let page = NSPopUpButton()
    private var familyMenus:[String:NSPopUpButton]=[:]
    private let emphases=NSSegmentedControl(labels:["加粗","下划线"],trackingMode:.selectAny,target:nil,action:nil)
    private let colors=NSSegmentedControl(labels:["标红","蓝色","黑色","清除格式"],trackingMode:.selectOne,target:nil,action:nil)
    private var faceLabels:[String:String]=[:]
    private var pageOptions:[[String]]=[]
    private let editable = NSStackView()
    private let footer = NSStackView()
    private let paragraph = NSStackView()
    private let zoom=NSSegmentedControl(labels:["适应宽度","整页","100%"],trackingMode:.momentary,target:nil,action:nil)
    private var lastKey=""

    private final class TopClip: NSClipView {
        override var isFlipped: Bool { true }
    }
    private func stack(_ view:NSStackView){
        view.orientation = .vertical
        view.alignment = .leading
        view.spacing = 10
    }
    private func add(_ element:NSView, to group:NSStackView, full:Bool=true){
        element.translatesAutoresizingMaskIntoConstraints=false
        group.addArrangedSubview(element)
        if full {element.widthAnchor.constraint(equalTo:group.widthAnchor).isActive=true}
    }
    private func label(_ text:String) -> NSTextField {
        let value=NSTextField(labelWithString:text)
        value.font = .systemFont(ofSize:13,weight:.medium)
        return value
    }
    private func separator(_ group:NSStackView){
        let line=NSBox();line.boxType = .separator
        add(line,to:group)
    }
    private func button(_ title:String,_ key:String,_ host:NSStackView) {
        let b=NSButton(title:title,target:self,action:#selector(control(_:)))
        b.identifier = .init(key)
        add(b,to:host)
    }
    override func loadView(){
        let container=NSView(frame:NSRect(x:0,y:0,width:270,height:720))
        view=container
        for group in [format,document,editable,paragraph,footer]{stack(group)}
        heading.font = .systemFont(ofSize:17,weight:.semibold)
        let scroll=NSScrollView()
        scroll.contentView = TopClip()
        scroll.drawsBackground=false
        scroll.hasVerticalScroller=true
        scroll.autohidesScrollers=true
        scroll.translatesAutoresizingMaskIntoConstraints=false
        container.addSubview(scroll)
        let root=NSStackView()
        stack(root)
        root.translatesAutoresizingMaskIntoConstraints=false
        let holder=NSView()
        holder.translatesAutoresizingMaskIntoConstraints=false
        scroll.documentView=holder
        holder.addSubview(root)
        let guide=container.safeAreaLayoutGuide,clip=scroll.contentView
        NSLayoutConstraint.activate([
            scroll.topAnchor.constraint(equalTo:guide.topAnchor,constant:8),
            scroll.leadingAnchor.constraint(equalTo:guide.leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo:guide.trailingAnchor),
            scroll.bottomAnchor.constraint(equalTo:guide.bottomAnchor,constant:-8),
            holder.leadingAnchor.constraint(equalTo:clip.leadingAnchor),
            holder.widthAnchor.constraint(equalTo:clip.widthAnchor),
            holder.topAnchor.constraint(equalTo:clip.topAnchor),
            root.leadingAnchor.constraint(equalTo:holder.leadingAnchor,constant:18),
            root.trailingAnchor.constraint(equalTo:holder.trailingAnchor,constant:-18),
            root.topAnchor.constraint(equalTo:holder.topAnchor,constant:10),
            root.bottomAnchor.constraint(equalTo:holder.bottomAnchor,constant:-16)
        ])
        add(heading,to:root);separator(root)
        add(format,to:root);add(document,to:root)
        for note in [range,rights,display,familyCount]{
            note.textColor = .secondaryLabelColor
            note.font = .systemFont(ofSize:12)
        }
        add(paragraph,to:format)
        for (key,text) in [("title","标题字体"),("body","正文字体"),("selection","选中文字")] {
            let parent=key=="selection" ? format : paragraph
            let menu=NSPopUpButton()
            menu.identifier = .init(key)
            menu.setAccessibilityLabel(text)
            menu.target=self;menu.action=#selector(font(_:))
            familyMenus[key]=menu
            add(label(text),to:parent);add(menu,to:parent)
        }
        separator(paragraph)
        add(range,to:format)
        emphases.target=self;emphases.action=#selector(mark(_:))
        add(emphases,to:format)
        colors.target=self;colors.action=#selector(color(_:));colors.selectedSegment = -1
        colors.controlSize = .small
        add(colors,to:format)
        separator(format)
        add(familyCount,to:format);add(rights,to:format)
        button("导入本地字体…","importFonts",format)
        documentKind.font = .systemFont(ofSize:15,weight:.medium)
        add(documentKind,to:document);add(display,to:document)
        let exports=NSStackView(views:[wordExport,pdfExport])
        exports.orientation = .horizontal
        exports.distribution = .fillEqually
        exports.spacing = 6
        for (button,key) in [(wordExport,"export"),(pdfExport,"printPdf")] {
            button.identifier = .init(key)
            button.target=self
            button.action=#selector(exportDocument(_:))
            button.bezelStyle = .automatic
        }
        add(exports,to:document)
        separator(document)
        add(label("显示比例"),to:document)
        zoom.target=self;zoom.action=#selector(magnification(_:))
        add(zoom,to:document)
        for (check,key) in [(only,"toggle"),(follow,"follow"),(embed,"embed")]{
            check.identifier = .init(key)
            check.target=self;check.action=#selector(control(_:))
        }
        add(only,to:document,full:false)
        add(editable,to:document)
        add(follow,to:editable,full:false)
        separator(editable)
        add(footer,to:editable)
        add(label("页脚与页码"),to:footer)
        page.setAccessibilityLabel("页脚与页码")
        page.target=self;page.action=#selector(footerAction(_:))
        add(page,to:footer)
        add(embed,to:editable,full:false)
        button("版式与附件设置","options",editable)
        button("检查排版","review",editable)
        show("format")
    }

    func updateExport(word:Bool,pdf:Bool,reading:Bool) {
        wordExport.title=reading ? "另存 Word" : "导出 Word"
        wordExport.isEnabled=word
        pdfExport.isEnabled=pdf
        pdfExport.isHidden=reading
    }

    @objc private func exportDocument(_ sender:NSButton) {
        guard sender.isEnabled, !sender.isHiddenOrHasHiddenAncestor else { return }
        if sender === wordExport { exportFile?("export") }
        if sender === pdfExport { exportFile?("printPdf") }
    }

    func show(_ key:String) {
        let isText=key=="format"
        heading.stringValue=isText ? "格式" : "文稿"
        format.isHidden = !isText
        document.isHidden = isText
        format.enclosingScrollView?.contentView.scroll(to:.zero)
    }
    private func populate(_ menu:NSPopUpButton,_ entries:[[String]]) {
        menu.removeAllItems()
        for entry in entries where entry.count>=2 {
            menu.addItem(withTitle:entry[1])
            menu.lastItem?.representedObject=entry[0]
            if entry.count>2 {menu.lastItem?.toolTip=entry[2]}
        }
    }
    func configure(_ entries:[[String]]) {
        _=view
        for row in entries where row.count==3 {faceLabels[row[0]]=row[2]}
        for (key,menu) in familyMenus {
            populate(menu,[["",key=="selection" ? "跟随所在段落" : "按模板"]]+entries)
        }
    }
    private func select(_ menu:NSPopUpButton,_ key:String?) {
        let index=menu.itemArray.firstIndex{($0.representedObject as? String)==key} ?? 0
        if menu.numberOfItems>index && menu.indexOfSelectedItem != index {menu.selectItem(at:index)}
    }
    func refresh(_ values:[String:Any],kind:String,reading:Bool){
        let text={ (key:String) in values[key] as? String ?? "" }
        let flag={ (key:String) in values[key] as? Bool == true }
        paragraph.isHidden=reading
        editable.isHidden=reading
        for (key,menu) in familyMenus {select(menu,text(key))}
        range.stringValue=text("range")
        familyCount.stringValue=text("fontCount")
        let focus=lastKey.isEmpty ? "selection" : lastKey
        let key=[focus,"selection","body","title"].map(text).first{!$0.isEmpty} ?? ""
        rights.stringValue=reading ? "修订稿记录字名，原稿其他文字保留原格式。" : faceLabels[key] ?? "按模板排版。修改字体会随本稿保存。"
        selectionState=[flag("bold"),flag("line")]
        emphases.setSelected(flag("bold"),forSegment:0)
        emphases.setSelected(flag("line"),forSegment:1)
        let canMark=text("range") != "选中文字后设置格式"
        familyMenus["selection"]?.isEnabled=canMark
        emphases.isEnabled=canMark
        colors.isEnabled=canMark
        documentKind.stringValue=reading ? "Word 原稿" : kind
        display.stringValue=text("pages")+"   ·   "+text("zoom")
        only.state=flag("paper") ? .on : .off
        follow.state=flag("follow") ? .on : .off
        embed.state=flag("embed") ? .on : .off
        zoom.setEnabled(!reading,forSegment:1)
        let next=values["pageOptions"] as? [[String]] ?? []
        if next != pageOptions {pageOptions=next;populate(page,next)}
        footer.isHidden=next.isEmpty
        select(page,text("page"))
    }
    @objc private func control(_ sender:NSControl){
        guard let key=sender.identifier?.rawValue else {return}
        perform?(key=="importFonts" ? "importFonts" : "view",key)
    }
    @objc private func mark(_ sender:NSSegmentedControl){
        // For selectAny, selectedSegment can be -1 when the last toggle is released.
        for i in 0...1 where sender.isSelected(forSegment:i) != selectionState[i] {
            perform?("mark",i==0 ? "bold" : "underline")
            break
        }
    }
    private var selectionState=[false,false]
    @objc private func color(_ sender:NSSegmentedControl){
        let keys=["FF0000","0000FF","000000","clear"]
        let index=sender.selectedSegment
        sender.selectedSegment = -1
        if keys.indices.contains(index){perform?("mark",keys[index])}
    }
    @objc private func magnification(_ sender:NSSegmentedControl){
        let keys=["fit","whole","actual"]
        if keys.indices.contains(sender.selectedSegment){perform?("view",keys[sender.selectedSegment])}
    }
    @objc private func font(_ sender:NSPopUpButton){
        guard let key=sender.identifier?.rawValue,let value=sender.selectedItem?.representedObject as? String else {return}
        lastKey=key;perform?(key,value)
    }
    @objc private func footerAction(_ sender:NSPopUpButton){
        if let value=sender.selectedItem?.representedObject as? String {perform?("page",value)}
    }
}
#endif
