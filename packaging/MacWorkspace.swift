#if compiler(>=6.2)
import AppKit
import WebKit

/// The system provides Liquid Glass for the split sidebar and toolbar. Leave
/// contrast, vibrancy and Reduce Transparency to AppKit. Keep the paper opaque.
@available(macOS 26, *)
@MainActor
final class MacWorkspace: NSObject, NSToolbarDelegate, NSMenuItemValidation {
    private weak var web: WKWebView?
    private weak var window: NSWindow?
    private let split = NSSplitViewController()
    private let sidebar = TemplateSidebar()
    private let inspector = MacInspector()
    private var inspectorKey = ""
    private var restoreSide = false
    private let bar = NSToolbar(identifier: "LetterWorkspace")
    private var reading = false
    private var disabled = Set<String>()
    private var ready = false
    private var appearance = ""
    private var beforeReading = false

    typealias ID = NSToolbarItem.Identifier
    private static let commands: [(String, String, String, String)] = [
        ("fresh", "新建", "plus", "n"), ("open", "打开草稿", "folder", "o"),
        ("importWord", "导入 Word", "doc.badge.arrow.up", "i"),
        ("wordLibrary", "我的模板", "doc.on.doc", "t"),
        ("save", "保存草稿", "square.and.arrow.down", "s"),
        ("peerButton", "同网协作", "person.2.badge.plus", "j"),
        ("printPdf", "导出 PDF", "doc.richtext", "p"),
        ("export", "导出 Word", "arrow.down.doc", "e"),
        ("filingButton", "发文台账", "tray.full", "l"), ("shelfButton", "最近草稿", "clock.arrow.circlepath", "r")
    ]
    private static let themes = [("system","跟随系统","desktopcomputer"),("light","浅色","sun.max"),("dark","深色","moon")]
    private let fileMenu = NSMenu(title: "文件")
    private let themeMenu = NSMenu(title: "外观")
    private let actionTitles = ["open":"返回草稿","export":"另存 Word"]

    init(window: NSWindow, web: WKWebView, menu: NSMenu) {
        self.web = web
        self.window = window
        super.init()
        sidebar.choose = { [weak self] action,value in self?.send(action,value) }
        inspector.perform = { [weak self] action,value in self?.send(action,value) }
        let nav = NSSplitViewItem(sidebarWithViewController: sidebar)
        nav.minimumThickness = 195
        nav.maximumThickness = 310
        nav.preferredThicknessFraction = 0.162
        nav.canCollapse = true
        nav.canCollapseFromWindowResize = true
        // Text and form fields must never be mirrored under the template list.
        // AppKit still supplies the sidebar material and native toolbar.
        nav.collapseBehavior = .preferResizingSiblingsWithFixedSplitView
        let editor = NSViewController()
        let root = NSView(frame:web.frame)
        editor.view = root
        root.addSubview(web)
        web.translatesAutoresizingMaskIntoConstraints = false
        let guide = root.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            web.leadingAnchor.constraint(equalTo:guide.leadingAnchor),
            web.trailingAnchor.constraint(equalTo:guide.trailingAnchor),
            web.bottomAnchor.constraint(equalTo:guide.bottomAnchor),
            web.topAnchor.constraint(equalTo:guide.topAnchor)
        ])
        let content = NSSplitViewItem(viewController: editor)
        content.automaticallyAdjustsSafeAreaInsets = false
        content.minimumThickness = 765
        split.splitView.isVertical = true
        split.minimumThicknessForInlineSidebars = 1070
        split.addSplitViewItem(nav)
        split.addSplitViewItem(content)
        let panel = NSSplitViewItem(inspectorWithViewController: inspector)
        panel.minimumThickness=266
        panel.maximumThickness=305
        panel.canCollapse=true
        panel.collapseBehavior = .preferResizingSiblingsWithFixedSplitView
        panel.isCollapsed=true
        split.addSplitViewItem(panel)
        let rect = window.frame
        window.styleMask.insert(.fullSizeContentView)
        window.contentViewController = split
        window.toolbarStyle = .unified
        window.setFrame(rect,display:false)
        if rect.width < 1070 { nav.isCollapsed = true }
        bar.displayMode = .iconOnly
        bar.autosavesConfiguration = false
        bar.allowsUserCustomization = false
        bar.delegate = self
        installMenus(menu)
        window.toolbar = bar
    }

    private var paletteItems: [String:NSMenuItem] = [:]
    private var palette: WorkspacePalette?
    private var checkingPalette = false

    private var canPresentPalette: Bool {
        guard ready, palette == nil, !checkingPalette, let window, window.isKeyWindow,
              window.attachedSheet == nil, NSApp.modalWindow == nil,
              (window.firstResponder as? NSTextInputClient)?.hasMarkedText() != true else { return false }
        return true
    }

    func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        menuItem.action != #selector(showPalette) || canPresentPalette
    }

    // Read only editor state. Never send a query, a title or a selector to the web view.
    private func withAvailableEditor(_ perform: @escaping @MainActor () -> Void) {
        guard canPresentPalette, let web else { return }
        checkingPalette = true
        let responder = window?.firstResponder
        let mode = reading
        web.callAsyncJavaScript("""
            return !dispatchHub.active && !letterGuide.active && !filing.printing &&
                document.body.classList.contains('reading') === reading &&
                !previewSync.imePending && !previewSync.composing(document.activeElement) &&
                !document.querySelector('dialog[open]') &&
                !Array.from(document.querySelectorAll('[aria-modal=true]')).some(el => el.getClientRects().length);
            """, arguments:["reading":mode], in:nil, in:.page) { [weak self] result in
            guard let self else { return }
            self.checkingPalette = false
            guard case .success(let allowed) = result, allowed as? Bool == true,
                  self.canPresentPalette, self.window?.firstResponder === responder,
                  self.reading == mode else { NSSound.beep(); return }
            perform()
        }
    }

    private func paletteCommands() -> [WorkspaceCommand] {
        WorkspaceCommand.available(reading:reading) { command in
            guard let item = paletteItems[command.id], item.target === self,
                  item.menu != nil, item.action != nil, !item.isHidden, item.isEnabled else { return false }
            return item.menu !== fileMenu || enabled(command.id)
        }
    }

    @objc private func showPalette() {
        withAvailableEditor { [weak self] in
            guard let self, let window = self.window else { return }
            let choices = self.paletteCommands()
            guard !choices.isEmpty else { return }
            let panel = WorkspacePalette(choices)
            let mode = self.reading
            let responder = window.firstResponder
            self.palette = panel
            window.beginSheet(panel) { [weak self, weak window] response in
                guard let self, let window else { return }
                self.palette = nil
                if let view = responder as? NSView, view.window === window {
                    window.makeFirstResponder(view)
                }
                guard response == .OK, let command = panel.choice else { return }
                // Sheets finish before AppKit restores the owner's key status.
                DispatchQueue.main.async { [weak self] in
                    self?.withAvailableEditor { [weak self] in
                        guard let self, mode == self.reading, self.paletteCommands().contains(command),
                              let item = self.paletteItems[command.id], let menu = item.menu,
                              let index = menu.items.firstIndex(of:item) else { NSSound.beep(); return }
                        menu.performActionForItem(at:index)
                    }
                }
            }
        }
    }

    private func installMenus(_ menu: NSMenu) {
        let file = NSMenuItem()
        menu.insertItem(file, at: 1)
        file.submenu = fileMenu
        for (key,label,icon,shortcut) in Self.commands {
            if ["importWord","printPdf","filingButton"].contains(key) { fileMenu.addItem(.separator()) }
            let item = fileMenu.addItem(withTitle:label, action:#selector(fileAction(_:)), keyEquivalent:shortcut)
            item.target = self
            item.identifier = .init(key)
            paletteItems[key] = item
            item.image = NSImage(systemSymbolName:icon,accessibilityDescription:nil)
        }
        fileMenu.autoenablesItems = false
        let display = NSMenuItem()
        menu.addItem(display)
        let view = NSMenu(title:"显示")
        display.submenu = view
        let commands = view.addItem(withTitle:"命令面板…",action:#selector(showPalette),keyEquivalent:"d")
        commands.keyEquivalentModifierMask = [.command,.shift]
        commands.target = self
        let search = view.addItem(withTitle:"搜索模板",action:#selector(searchTemplates),keyEquivalent:"k")
        search.target = self
        paletteItems["templates"] = search
        let toggle = view.addItem(withTitle:"显示或隐藏模板库",action:#selector(toggleTemplates),keyEquivalent:"0")
        toggle.target = self
        paletteItems["sidebar"] = toggle
        for (key,label,shortcut) in [("format","格式","1"),("document","文稿","2")] {
            let entry=view.addItem(withTitle:label,action:#selector(switchInspector(_:)),keyEquivalent:shortcut)
            entry.identifier = .init(key);entry.target=self
            paletteItems[key] = entry
        }
        let paper = view.addItem(withTitle:"切换仅显示文稿",action:#selector(togglePaper),keyEquivalent:"3")
        paper.target = self
        paletteItems["paper"] = paper
        view.addItem(.separator())
        let theme = view.addItem(withTitle:"外观",action:nil,keyEquivalent:"")
        theme.submenu = themeMenu
        for (key,label,icon) in Self.themes {
            let item = themeMenu.addItem(withTitle:label,action:#selector(themeAction(_:)),keyEquivalent:"")
            item.target = self
            item.identifier = .init(key)
            paletteItems[key] = item
            item.image = NSImage(systemSymbolName:icon,accessibilityDescription:nil)
        }
        updateCommands()
    }

    func toolbarAllowedItemIdentifiers(_ toolbar:NSToolbar) -> [ID] {
        toolbarDefaultItemIdentifiers(toolbar)
    }
    func toolbarSelectableItemIdentifiers(_ toolbar: NSToolbar) -> [ID] {
        [ID("format"), ID("document")]
    }
    func toolbarDefaultItemIdentifiers(_ toolbar:NSToolbar) -> [ID] {
        [.toggleSidebar,.sidebarTrackingSeparator,.flexibleSpace,ID("appearance"),.space,
         ID("fresh"),ID("open"),ID("importWord"),ID("save"),ID("peerButton"),.space,ID("printPdf"),ID("export"),
         .space,ID("format"),ID("document")]
    }
    func toolbar(_ toolbar:NSToolbar, itemForItemIdentifier id:ID, willBeInsertedIntoToolbar flag:Bool) -> NSToolbarItem? {
        if ["format","document"].contains(id.rawValue) {
            let item=NSToolbarItem(itemIdentifier:id)
            let format=id.rawValue=="format"
            item.label=format ? "格式" : "文稿"
            item.title=item.label
            item.image=NSImage(systemSymbolName:format ? "paintbrush" : "doc.text",accessibilityDescription:item.label)
            item.toolTip=item.label+(format ? "  ⌘1" : "  ⌘2")
            item.target=self;item.action=#selector(switchInspector(_:))
            item.isBordered=true
            item.visibilityPriority = .high
            return item
        }
        if id.rawValue == "appearance" {
            let item = NSMenuToolbarItem(itemIdentifier:id)
            item.label = "外观"
            item.toolTip = "切换外观"
            item.image = NSImage(systemSymbolName:"circle.lefthalf.filled",accessibilityDescription:"外观")
            item.menu = themeMenu.copy() as! NSMenu
            item.isBordered = true
            return item
        }
        guard let (_,label,symbol,shortcut) = Self.commands.first(where:{$0.0 == id.rawValue}) else { return nil }
        let item = NSToolbarItem(itemIdentifier:id)
        item.autovalidates = false
        item.label = label
        item.toolTip = label+"  ⌘"+shortcut.uppercased()
        item.image = NSImage(systemSymbolName:symbol,accessibilityDescription:label)
        item.target = self
        item.action = #selector(fileAction(_:))
        item.isBordered = true
        if ["importWord","export"].contains(id.rawValue) { item.title = label }
        if id.rawValue == "export" { item.style = .prominent;item.visibilityPriority = .high }
        item.isEnabled = ready
        return item
    }
    private func mapped(_ key:String) -> String {
        guard reading else {return key}
        return ["open":"backDraft","export":"saveWord"][key] ?? key
    }
    private func enabled(_ key:String) -> Bool {
        ready && (!reading || ["open","importWord","export","filingButton","wordLibrary"].contains(key)) && !disabled.contains(mapped(key))
    }
    private func updateCommands() {
        for (key,label,_,shortcut) in Self.commands {
            let title = reading ? actionTitles[key] ?? label : label
            let item = bar.items.first{$0.itemIdentifier.rawValue == key}
            item?.isEnabled = enabled(key)
            item?.label = title
            item?.toolTip = title+"  ⌘"+shortcut.uppercased()
            if key == "export" { item?.title = title }
            let entry = fileMenu.items.first{$0.identifier?.rawValue == key}
            entry?.title = title
            entry?.isEnabled = enabled(key)
            entry?.keyEquivalent = key=="export" && reading ? "s" : key=="save" && reading ? "" : shortcut
        }
    }
    private func setAppearance(_ value:String) {
        guard appearance != value, Self.themes.contains(where:{$0.0 == value}) else { return }
        appearance = value
        window?.appearance = value == "system" ? nil : NSAppearance(named:value == "dark" ? .darkAqua : .aqua)
        let item = bar.items.first{$0.itemIdentifier.rawValue=="appearance"} as? NSMenuToolbarItem
        item?.image = NSImage(systemSymbolName:Self.themes.first{$0.0 == value}!.2,accessibilityDescription:"外观")
        for entry in themeMenu.items+(item?.menu.items ?? []) { entry.state = entry.identifier?.rawValue == value ? .on : .off }
    }

    func receive(_ info:[String:Any]) {
        if info["search"] as? Bool == true { searchTemplates();return }
        if let key=info["inspector"] as? String,key=="format" { displayInspector(key);return }
        if let pins=info["names"] as? [[String]],let catalog=info["catalog"] as? [[String]] {
            sidebar.setup(pins,catalog)
            if let fonts=info["fonts"] as? [[String]] {inspector.configure(fonts)}
            ready=true
            updateCommands()
            return
        }
        guard let mode=info["reading"] as? Bool,let active=info["kind"] as? String,
              let pin=info["pinned"] as? String,let theme=info["appearance"] as? String,
              let actions=info["disabled"] as? [String] else {return}
        let changed = mode != reading || Set(actions) != disabled
        if reading != mode {
            let nav=split.splitViewItems[0]
            if mode { beforeReading=nav.isCollapsed;nav.isCollapsed=true }
            else { nav.isCollapsed=beforeReading || (window?.frame.width ?? 0)<1070 }
        }
        reading=mode
        disabled=Set(actions)
        if changed { updateCommands() }
        if let status=info["status"] as? String,window?.subtitle != status { window?.subtitle=String(status.prefix(48)) }
        setAppearance(theme)
        sidebar.reflect(kind:active,pin:pin,reading:mode)
        if let fields=info["options"] as? [String:Any] { inspector.refresh(fields,kind:active,reading:mode) }
    }

    @objc private func switchInspector(_ sender:AnyObject) {
        let key=(sender as? NSToolbarItem)?.itemIdentifier.rawValue ?? (sender as? NSMenuItem)?.identifier?.rawValue
        guard let key,["format","document"].contains(key) else {return}
        displayInspector(inspectorKey==key && !split.splitViewItems[2].isCollapsed ? "" : key)
    }
    private func displayInspector(_ key:String) {
        guard ready else {return}
        let nav=split.splitViewItems[0],panel=split.splitViewItems[2]
        if !key.isEmpty {
            if panel.isCollapsed && !nav.isCollapsed && (window?.frame.width ?? 0)<1340 {
                restoreSide=true;nav.isCollapsed=true
            }
            inspector.show(key)
            panel.isCollapsed=false
        } else {
            panel.isCollapsed=true
            if restoreSide && !reading && (window?.frame.width ?? 0)>=1070 {nav.isCollapsed=false}
            restoreSide=false
        }
        inspectorKey=key
        bar.selectedItemIdentifier = key.isEmpty ? nil : ID(key)
        send("inspector",key)
    }
    @objc private func fileAction(_ sender:AnyObject) {
        let command = (sender as? NSToolbarItem)?.itemIdentifier.rawValue ?? (sender as? NSMenuItem)?.identifier?.rawValue
        guard let key=command,enabled(key) else {return}
        send("file",mapped(key))
    }
    @objc private func themeAction(_ sender:NSMenuItem) {
        guard let key=sender.identifier?.rawValue else {return}
        send("theme",key)
    }
    @objc private func togglePaper() { send("view","toggle") }
    @objc private func toggleTemplates() {
        guard !reading else {return}
        split.toggleSidebar(nil)
    }
    @objc private func searchTemplates() {
        guard !reading else {return}
        split.splitViewItems[0].isCollapsed=false
        window?.makeFirstResponder(sidebar.search)
        sidebar.search.selectText(nil)
    }
    private func send(_ action:String,_ value:String) {
        guard ready else {return}
        web?.callAsyncJavaScript("macWorkspace(command,key)", arguments:["command":action,"key":value], in:nil,in:.page) { result in
            if case .failure = result { NSSound.beep() }
        }
    }
}


/// Rows and search results come from the same template catalog as Windows.
@available(macOS 26, *)
@MainActor
private final class TemplateSidebar: NSViewController, NSTableViewDelegate, NSTableViewDataSource, NSSearchFieldDelegate {
    private struct Row {
        let action:String, title:String, detail:String
        var isGroup:Bool {action=="group"}
    }
    private let icons = ["工作联系函":"envelope","会议纪要":"list.clipboard","约谈记录表":"person.2","会议通知":"calendar.badge.clock","项目请示":"square.and.pencil",
        "项目合同":"doc.text","对外通知":"megaphone","公告":"speaker.wave.2","温馨提示":"info.circle",
        "业主通知与提示":"person.2","整改通知书":"doc.badge.ellipsis","户内整改日报":"calendar","承接查验汇报":"checklist","集团整改汇报":"tablecells",
        "工程维改工作报告":"wrench.and.screwdriver","工程管理表单":"tablecells","工作报事单":"text.badge.plus","突发事件":"bolt"]
    private var pinned:[Row]=[], all:[Row]=[], rows:[Row]=[]
    private var kind="", pin=""
    private var expanded=false, reading=false
    var choose:((String,String)->Void)?
    let search=NSSearchField()
    private let list=NSTableView()
    private let more=NSButton()
    private let scroll=NSScrollView()

    override func loadView() {
        let container=NSView(frame:NSRect(x:0,y:0,width:240,height:760))
        view=container
        let title=NSTextField(labelWithString:"模板库")
        title.font = .systemFont(ofSize:16,weight:.semibold)
        search.placeholderString="搜索模板"
        search.delegate=self
        search.target=self
        search.action=#selector(enter)
        search.sendsSearchStringImmediately=true
        search.setAccessibilityLabel("搜索模板")
        more.title="全部模板"
        more.image=NSImage(systemSymbolName:"square.stack.3d.up",accessibilityDescription:nil)
        more.imagePosition = .imageLeading
        more.target=self
        more.action=#selector(toggleAll)
        more.bezelStyle = .automatic
        let column=NSTableColumn(identifier:.init("name"))
        column.resizingMask=[.autoresizingMask]
        list.addTableColumn(column)
        list.headerView=nil
        list.style = .sourceList
        list.allowsEmptySelection=true
        list.allowsMultipleSelection=false
        list.allowsColumnReordering=false
        list.columnAutoresizingStyle = .lastColumnOnlyAutoresizingStyle
        list.backgroundColor = .clear
        list.rowHeight=34
        list.target=self
        list.action=#selector(activate)
        list.delegate=self
        list.dataSource=self
        list.setAccessibilityLabel("文书模板")
        scroll.documentView=list
        scroll.hasVerticalScroller=true
        scroll.drawsBackground=false
        for v in [title,search,scroll,more] as [NSView] {
            v.translatesAutoresizingMaskIntoConstraints=false
            container.addSubview(v)
        }
        let guide=container.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            title.topAnchor.constraint(equalTo:guide.topAnchor,constant:8),
            title.leadingAnchor.constraint(equalTo:guide.leadingAnchor,constant:16),
            search.topAnchor.constraint(equalTo:title.bottomAnchor,constant:10),
            search.leadingAnchor.constraint(equalTo:guide.leadingAnchor,constant:11),
            search.trailingAnchor.constraint(equalTo:guide.trailingAnchor,constant:-11),
            scroll.topAnchor.constraint(equalTo:search.bottomAnchor,constant:8),
            scroll.leadingAnchor.constraint(equalTo:guide.leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo:guide.trailingAnchor),
            scroll.bottomAnchor.constraint(equalTo:more.topAnchor,constant:-8),
            more.leadingAnchor.constraint(equalTo:guide.leadingAnchor,constant:12),
            more.trailingAnchor.constraint(equalTo:guide.trailingAnchor,constant:-12),
            more.bottomAnchor.constraint(equalTo:guide.bottomAnchor,constant:-12)
        ])
    }
    func setup(_ names:[[String]],_ catalog:[[String]]) {
        pinned=names.filter{$0.count==2}.map{Row(action:$0[0],title:$0[1],detail:"")}
        all=[]
        var current=""
        for entry in catalog where entry.count==3 {
            if entry[0] != current {
                current=entry[0]
                all.append(Row(action:"group",title:current,detail:""))
            }
            all.append(Row(action:"template",title:entry[1],detail:current+" "+entry[2]))
        }
        refresh()
    }
    func reflect(kind:String,pin:String,reading:Bool) {
        self.kind=kind
        self.pin=pin
        self.reading=reading
        search.isEnabled = !reading
        more.isEnabled = !reading
        list.isEnabled = !reading
        let index=rows.firstIndex{!$0.isGroup && ($0.action=="pinned" ? $0.title==pin : $0.title==kind)}
        if !reading,let i=index {
            if list.selectedRow != i { list.selectRowIndexes(IndexSet(integer:i),byExtendingSelection:false) }
        } else if list.selectedRow >= 0 { list.deselectAll(nil) }
    }
    private func refresh(){
        let q=search.stringValue.trimmingCharacters(in:.whitespacesAndNewlines)
        if q.isEmpty {rows=expanded ? all : pinned}
        else {
            rows=all.filter{!$0.isGroup && ($0.title+" "+$0.detail).localizedCaseInsensitiveContains(q)}
            if rows.isEmpty {rows=[Row(action:"group",title:"没有匹配的模板",detail:"")]}
        }
        more.title = expanded || !q.isEmpty ? "常用模板" : "全部模板"
        list.reloadData()
        reflect(kind:kind,pin:pin,reading:reading)
        if !rows.isEmpty {list.scrollRowToVisible(0)}
    }
    func controlTextDidChange(_ notification: Notification) {refresh()}
    @objc private func enter() {
        if NSEvent.pressedMouseButtons==0,NSApp.currentEvent?.type == .keyDown,
           [36,76].contains(NSApp.currentEvent?.keyCode ?? 0),let i=rows.firstIndex(where:{!$0.isGroup}) {
            open(i)
        }else{refresh()}
    }
    @objc private func toggleAll(){
        expanded = search.stringValue.isEmpty && !expanded
        search.stringValue=""
        refresh()
    }
    @objc private func activate(){open(list.selectedRow)}
    private func open(_ index:Int){
        guard !reading,rows.indices.contains(index),!rows[index].isGroup else {return}
        let row=rows[index]
        choose?(row.action,row.title)
        if !search.stringValue.isEmpty {search.stringValue="";expanded=false;refresh()}
    }
    func numberOfRows(in tableView:NSTableView) -> Int {rows.count}
    func tableView(_ tableView:NSTableView, isGroupRow row:Int) -> Bool {rows[row].isGroup}
    func tableView(_ tableView:NSTableView, shouldSelectRow row:Int) -> Bool {!reading && !rows[row].isGroup}
    func tableView(_ tableView:NSTableView, heightOfRow row:Int) -> CGFloat {rows[row].isGroup ? 31 : 34}
    func tableView(_ tableView:NSTableView, viewFor tableColumn:NSTableColumn?, row:Int) -> NSView? {
        let value=rows[row],group=value.isGroup
        let id=NSUserInterfaceItemIdentifier(group ? "group" : "item")
        let cell=tableView.makeView(withIdentifier:id,owner:self) as? NSTableCellView ?? NSTableCellView()
        if cell.textField==nil {
            cell.identifier=id
            let label=NSTextField(labelWithString:"")
            label.font = .systemFont(ofSize:group ? 12 : 14,weight:group ? .semibold : .regular)
            label.textColor=group ? .secondaryLabelColor : .labelColor
            label.lineBreakMode = .byTruncatingTail
            label.translatesAutoresizingMaskIntoConstraints=false
            cell.addSubview(label)
            cell.textField=label
            if !group {
                let icon=NSImageView()
                icon.contentTintColor = .controlAccentColor
                icon.translatesAutoresizingMaskIntoConstraints=false
                cell.addSubview(icon)
                cell.imageView=icon
                NSLayoutConstraint.activate([icon.widthAnchor.constraint(equalToConstant:19),
                    icon.heightAnchor.constraint(equalToConstant:19),
                    icon.leadingAnchor.constraint(equalTo:cell.leadingAnchor,constant:4),
                    icon.centerYAnchor.constraint(equalTo:cell.centerYAnchor)])
            }
            NSLayoutConstraint.activate([label.leadingAnchor.constraint(equalTo:cell.leadingAnchor,constant:group ? 5 : 32),
                label.trailingAnchor.constraint(equalTo:cell.trailingAnchor,constant:-2),
                label.centerYAnchor.constraint(equalTo:cell.centerYAnchor)])
        }
        cell.textField?.stringValue=value.title
        cell.imageView?.image=NSImage(systemSymbolName:icons[value.title] ?? "doc.text",accessibilityDescription:nil)
        cell.toolTip=value.detail.isEmpty ? value.title : value.title+"\n"+value.detail
        return cell
    }
}
/// Only explicit, non-destructive menu actions belong here. File actions keep
/// their normal validation and confirmation paths. Search strings stay local.
struct WorkspaceCommand: Equatable {
    let id, title, hint: String
    let readOnly: Bool

    init(_ id: String, _ title: String, _ hint: String, readOnly: Bool = false) {
        self.id = id
        self.title = title
        self.hint = hint
        self.readOnly = readOnly
    }

    static let catalog: [Self] = [
        .init("templates", "搜索模板", "查找文种  ⌘K"),
        .init("shelfButton", "最近草稿", "历史记录  ⌘R"),
        .init("wordLibrary", "我的模板", "Word 模板库  ⌘T"),
        .init("filingButton", "发文台账", "查询登记  ⌘L"),
        .init("format", "格式", "字体与段落  ⌘1"),
        .init("document", "文稿", "页面与缩放  ⌘2", readOnly:true),
        .init("paper", "切换仅显示文稿", "预览与填写  ⌘3", readOnly:true),
        .init("sidebar", "显示或隐藏模板库", "切换侧边栏  ⌘0"),
        .init("system", "跟随系统", "外观 · 自动", readOnly:true),
        .init("light", "浅色", "外观 · 明亮", readOnly:true),
        .init("dark", "深色", "外观 · 暗色", readOnly:true)
    ]

    static func available(reading: Bool, enabled: (Self) -> Bool) -> [Self] {
        catalog.filter { (!reading || $0.readOnly) && enabled($0) }
    }

    static func matching(_ query: String, in choices: [Self]) -> [Self] {
        let terms = query.split(whereSeparator: { $0.isWhitespace }).map(String.init)
        guard !terms.isEmpty else { return choices }
        return choices.filter { command in
            terms.allSatisfy { term in
                (command.title + " " + command.hint).range(of:term, options:[.caseInsensitive,.widthInsensitive]) != nil
            }
        }
    }
}

@available(macOS 26, *)
@MainActor
private final class WorkspacePalette: NSPanel, NSSearchFieldDelegate, NSTableViewDelegate, NSTableViewDataSource {
    private let search = NSSearchField()
    private let table = NSTableView()
    private let status = NSTextField(labelWithString:"")
    private let choices: [WorkspaceCommand]
    private var rows: [WorkspaceCommand] = []
    private(set) var choice: WorkspaceCommand?

    init(_ choices: [WorkspaceCommand]) {
        self.choices = choices
        super.init(contentRect:NSRect(x:0,y:0,width:480,height:350), styleMask:[.titled], backing:.buffered, defer:false)
        title = "命令面板"
        isReleasedWhenClosed = false
        search.placeholderString = "搜索命令或提示"
        search.setAccessibilityLabel("搜索命令")
        search.delegate = self
        search.sendsSearchStringImmediately = true
        search.recentsAutosaveName = nil
        initialFirstResponder = search

        let column = NSTableColumn(identifier:.init("command"))
        column.resizingMask = [.autoresizingMask]
        table.addTableColumn(column)
        table.headerView = nil
        table.columnAutoresizingStyle = .lastColumnOnlyAutoresizingStyle
        table.rowHeight = 30
        table.delegate = self
        table.dataSource = self
        table.target = self
        table.doubleAction = #selector(activateRow)
        table.refusesFirstResponder = true
        table.setAccessibilityLabel("匹配命令")
        let scroll = NSScrollView()
        scroll.hasVerticalScroller = true
        scroll.documentView = table
        status.textColor = .secondaryLabelColor
        status.font = .preferredFont(forTextStyle:.callout)
        let cancel = NSButton(title:"取消", target:self, action:#selector(dismissPalette))
        let footer = NSStackView(views:[status, NSView(), cancel])
        footer.orientation = .horizontal
        let layout = NSStackView(views:[search, scroll, footer])
        layout.orientation = .vertical
        layout.spacing = 10
        layout.edgeInsets = NSEdgeInsets(top:14,left:16,bottom:12,right:16)
        if let container = contentView {
            layout.frame = container.bounds
            layout.autoresizingMask = [.width, .height]
            container.addSubview(layout)
        }
        for view in [search,scroll,footer] {
            view.widthAnchor.constraint(equalTo:layout.widthAnchor,constant:-32).isActive = true
        }
        refresh()
    }

    private func refresh() {
        rows = WorkspaceCommand.matching(search.stringValue, in:choices)
        table.reloadData()
        status.stringValue = rows.isEmpty ? "没有匹配的命令" : "↑↓ 选择    ↩ 执行    Esc 取消"
        if !rows.isEmpty { select(0) }
    }

    private func select(_ row: Int) {
        guard rows.indices.contains(row) else { return }
        table.selectRowIndexes(IndexSet(integer:row),byExtendingSelection:false)
        table.scrollRowToVisible(row)
    }

    func controlTextDidChange(_ notification: Notification) { refresh() }

    func control(_ control:NSControl, textView:NSTextView, doCommandBy selector:Selector) -> Bool {
        guard !textView.hasMarkedText() else { return false }
        switch selector {
        case #selector(NSResponder.moveUp(_:)): select(max(0,table.selectedRow-1))
        case #selector(NSResponder.moveDown(_:)): select(min(rows.count-1,table.selectedRow+1))
        case #selector(NSResponder.insertNewline(_:)): accept(table.selectedRow)
        case #selector(NSResponder.cancelOperation(_:)): dismissPalette()
        default: return false
        }
        return true
    }

    @objc private func activateRow() { accept(table.clickedRow) }
    private func accept(_ row: Int) {
        guard (search.currentEditor() as? NSTextView)?.hasMarkedText() != true,
              rows.indices.contains(row), rows == WorkspaceCommand.matching(search.stringValue, in:choices) else { return }
        choice = rows[row]
        sheetParent?.endSheet(self,returnCode:.OK)
    }

    @objc private func dismissPalette() { sheetParent?.endSheet(self,returnCode:.cancel) }
    override func cancelOperation(_ sender:Any?) {
        if (search.currentEditor() as? NSTextView)?.hasMarkedText() != true { dismissPalette() }
    }

    func numberOfRows(in tableView:NSTableView) -> Int { rows.count }
    func tableView(_ tableView:NSTableView, viewFor tableColumn:NSTableColumn?, row:Int) -> NSView? {
        let command = rows[row]
        let label = NSTextField(labelWithString:command.title)
        let hint = NSTextField(labelWithString:command.hint)
        hint.textColor = .secondaryLabelColor
        hint.font = .preferredFont(forTextStyle:.callout)
        let line = NSStackView(views:[label,NSView(),hint])
        line.orientation = .horizontal
        line.edgeInsets = NSEdgeInsets(top:0,left:6,bottom:0,right:6)
        return line
    }
}

#endif
