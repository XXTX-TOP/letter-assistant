import AppKit
import WebKit

#if compiler(>=6.2)

/// The system provides Liquid Glass for the split sidebar and toolbar. Leave
/// contrast, vibrancy and Reduce Transparency to AppKit. Keep the paper opaque.
@available(macOS 26, *)
@MainActor
final class MacWorkspace: NSObject, NSToolbarDelegate, NSMenuItemValidation {
    private weak var web: WKWebView?
    private weak var window: NSWindow?
    private let editorTitle: String
    private let split = NSSplitViewController()
    private let sidebar = TemplateSidebar()
    private let inspector = MacInspector()
    private var inspectorKey = ""
    private var restoreSide = false
    private let bar = NSToolbar(identifier: "LetterWorkspace")
    private var reading = false
    private var disabled = Set<String>()
    private var ready = false
    private var inCenter = false
    private var centerLabels = [String:String]()
    private weak var centerMenu: NSMenuItem?
    private weak var centerSearch: NSMenuItem?
    var centerCommand: ((String)->Void)?
    var requestBodyPDF: (() -> Bool)?
    func setCenter(_ visible:Bool,_ words:[String:String],ui:String?) {
        // Languages can share identical home strings and still have distinct
        // application menu text. Only reviewed workspace labels may be used.
        let requested = visible ? ui.flatMap { WorkspaceLabels.supported.contains($0) ? $0 : nil } : nil
        let next = requested ?? labels.tag
        if inCenter == visible && next == labels.tag && (words.isEmpty || words == centerLabels) { return }
        inCenter = visible
        if next != labels.tag { selectLanguage(next) }
        if !visible { updateEditorTitle() }
        if !words.isEmpty { centerLabels = words }
        updateCommands()
    }
    private var appearance = ""
    private var beforeReading = false
    private var regional = false
    private var labels = WorkspaceLabels()
    private weak var menuRoot: NSMenu?
    private var localItems: [(NSMenuItem,String)] = []
    private var localMenus: [(NSMenu,String)] = []
    var languageChanged: ((WorkspaceLabels) -> Void)?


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

    private let predictionButton: NSToolbarItem?

    init(window: NSWindow, web: WKWebView, menu: NSMenu, prediction: NSToolbarItem? = nil) {
        predictionButton = prediction
        self.web = web
        self.window = window
        editorTitle = window.title
        super.init()
        sidebar.choose = { [weak self] action, value, accepted in
            // Native marked text and modal state are checked before the hop.
            // The page checks DOM composition and switches in one JS turn.
            guard let self, !self.reading, self.canPresentPalette, let web = self.web else { return }
            web.callAsyncJavaScript("return (await macWorkspace(command,key)) === true",
                arguments:["command":action,"key":value], in:nil, in:.page) { result in
                switch result {
                case .failure: NSSound.beep()
                case .success(let answer): if answer as? Bool == true { accepted() }
                }
            }
        }
        sidebar.navigate = { [weak self] destination in
            guard let self, self.ready, !self.reading else { return }
            switch destination {
            case .file(let key): self.performFile(key)
            case .tool(let tool): self.openTool?(tool)
            case .center: self.openReviewCenter?()
            }
        }
        sidebar.fileEnabled = { [weak self] key in self?.enabled(key) == true }
        inspector.perform = { [weak self] action,value in self?.send(action,value) }
        inspector.exportFile = { [weak self] key in self?.performFile(key) }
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
        menuRoot = menu
        installMenus(menu)
        window.toolbar = bar
    }

    var openReviewCenter: (() -> Void)?
    var openTool: ((DocumentReviewCenter.Tool) -> Void)?

    // Only dispatch an installed file command, with its original target.
    // A document mode change during the async availability check cancels it.
    private func performFile(_ key:String) {
        guard enabled(key) else { NSSound.beep(); return }
        withAvailableEditor { [weak self] in
            guard let self, self.enabled(key), let item = self.paletteItems[key],
                  item.menu === self.fileMenu, item.target === self,
                  item.action == #selector(self.fileAction(_:)), item.isEnabled,
                  !item.isHiddenOrHasHiddenAncestor,
                  let index = self.fileMenu.items.firstIndex(where:{ $0 === item }) else {
                NSSound.beep()
                return
            }
            self.fileMenu.performActionForItem(at:index)
        }
    }
    private var paletteItems: [String:NSMenuItem] = [:]
    private var palette: WorkspacePalette?
    private var checkingPalette = false

    private var canPresentPalette: Bool {
        guard ready, !inCenter, !regional, palette == nil, !checkingPalette, let window, window.isKeyWindow,
              window.attachedSheet == nil, NSApp.modalWindow == nil,
              (window.firstResponder as? NSTextInputClient)?.hasMarkedText() != true else { return false }
        return true
    }

    func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        if inCenter { return menuItem === centerSearch }
        switch menuItem.action {
        case #selector(showPalette): return canPresentPalette
        case #selector(languageAction), #selector(regionAction): return !reading && canPresentPalette
        case #selector(switchInspector(_:)), #selector(togglePaper): return !regional
        case #selector(searchTemplates), #selector(toggleTemplates):
            return ready && !regional && !reading && (window?.firstResponder as? NSTextInputClient)?.hasMarkedText() != true
        default: return true
        }
    }

    // Read only editor state. Never send a query, a title or a selector to the web view.
    private func withAvailableEditor(_ perform: @escaping @MainActor () -> Void) {
        guard canPresentPalette, let web else { return }
        checkingPalette = true
        let responder = window?.firstResponder
        let mode = reading
        inspectEditor(web, reading:mode) { [weak self] allowed in
            guard let self else { return }
            self.checkingPalette = false
            guard allowed, self.canPresentPalette, self.window?.firstResponder === responder,
                  self.reading == mode else { NSSound.beep(); return }
            perform()
        }
    }

    private func paletteCommands() -> [WorkspaceCommand] {
        WorkspaceCommand.available(reading:reading) { command in
            guard let item = paletteItems[command.id], item.target === self,
                  item.menu != nil, item.action != nil, !item.isHidden, item.isEnabled else { return false }
            return item.menu !== fileMenu || enabled(command.id)
        }.map { WorkspaceCommand($0.id, labels.text($0.title), labels.text($0.hint), readOnly:$0.readOnly) }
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
        let home = fileMenu.addItem(withTitle:"返回文档中心",action:#selector(backToCenter),keyEquivalent:"h")
        home.keyEquivalentModifierMask=[.command,.shift]
        home.target=self
        home.image=NSImage(systemSymbolName:"house",accessibilityDescription:nil)
        centerMenu = home
        let find = fileMenu.addItem(withTitle:"搜索文档",action:#selector(findDocument),keyEquivalent:"f")
        find.target=self
        centerSearch=find
        fileMenu.addItem(.separator())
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
        let settings = view.addItem(withTitle:"语言与地区",action:#selector(languageAction),keyEquivalent:"")
        settings.target = self
        settings.image = NSImage(systemSymbolName:"globe", accessibilityDescription:nil)
        let regions = view.addItem(withTitle:"地区模板…",action:#selector(regionAction),keyEquivalent:"")
        regions.target = self
        regions.image = NSImage(systemSymbolName:"doc.text", accessibilityDescription:nil)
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
        var items: [ID] = [.toggleSidebar,.sidebarTrackingSeparator,ID("centerHome"),.flexibleSpace,ID("appearance"),.space,
         ID("fresh"),ID("open"),ID("importWord"),ID("save"),ID("peerButton"),.space,ID("printPdf"),ID("export"),
         .space,ID("reviewCenter"),ID("format"),ID("document")]
        if let predictionButton, let index = items.firstIndex(of: ID("reviewCenter")) {
            items.insert(predictionButton.itemIdentifier, at: index)
        }
        return items
    }
    func toolbar(_ toolbar:NSToolbar, itemForItemIdentifier id:ID, willBeInsertedIntoToolbar flag:Bool) -> NSToolbarItem? {
        if id == predictionButton?.itemIdentifier { return predictionButton }
        if id.rawValue == "centerHome" {
            let item = NSToolbarItem(itemIdentifier:id)
            item.label = centerLabels["returnCenter"] ?? "返回文档中心"
            item.image = NSImage(systemSymbolName:"house",accessibilityDescription:item.label)
            item.toolTip = item.label + "  ⇧⌘H"
            item.target = self
            item.action = #selector(backToCenter)
            item.isBordered = true
            item.visibilityPriority = .high
            return item
        }
        if id.rawValue == "reviewCenter" {
            let item = NSToolbarItem(itemIdentifier:id)
            item.label = "审阅中心"
            item.image = NSImage(systemSymbolName:"doc.text.magnifyingglass",accessibilityDescription:item.label)
            item.toolTip = "打开文档审阅中心"
            item.target = self
            item.action = #selector(showReviewCenter)
            item.isBordered = true
            item.visibilityPriority = .high
            return item
        }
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
    @objc private func showReviewCenter() { openReviewCenter?() }

    @objc private func languageAction() {
        withAvailableEditor { [weak self] in self?.send("language","") }
    }
    @objc private func regionAction() {
        withAvailableEditor { [weak self] in self?.send("regional","") }
    }

    // Capture only known application labels, after all tool and help items
    // have been installed. Titles never determine a command or template ID.
    private func rememberMenu(_ menu:NSMenu) {
        if WorkspaceLabels.has(menu.title) { localMenus.append((menu, menu.title)) }
        for item in menu.items {
            if WorkspaceLabels.has(item.title) { localItems.append((item, item.title)) }
            if let child = item.submenu { rememberMenu(child) }
        }
    }

    private func updateEditorTitle() {
        guard !inCenter, WorkspaceLabels.has(editorTitle) else { return }
        window?.title = labels.text(editorTitle)
    }

    private func selectLanguage(_ tag:String) {
        let next = WorkspaceLabels(tag)
        guard next.tag != labels.tag else { return }
        if let root = menuRoot, localItems.isEmpty { rememberMenu(root) }
        labels = next
        updateEditorTitle()
        for (menu, source) in localMenus { menu.title = next.text(source) }
        for (item, source) in localItems { item.title = next.text(source) }
        for item in bar.items {
            switch item.itemIdentifier.rawValue {
            case "appearance":
                item.label = next.text("外观")
                item.toolTip = next.text("切换外观")
                if let popup = item as? NSMenuToolbarItem {
                    for entry in popup.menu.items {
                        if let original = Self.themes.first(where: { $0.0 == entry.identifier?.rawValue }) {
                            entry.title = next.text(original.1)
                        }
                    }
                }
            case "reviewCenter":
                item.label = next.text("审阅中心")
                item.toolTip = next.text("文档审阅中心")
            case "format","document":
                let format = item.itemIdentifier.rawValue == "format"
                item.label = next.text(format ? "格式" : "文稿")
                item.title = item.label
                item.toolTip = item.label + (format ? "  ⌘1" : "  ⌘2")
            default: break
            }
        }
        sidebar.localize(next)
        languageChanged?(next)
    }

    private func mapped(_ key:String) -> String {
        guard reading else {return key}
        return ["open":"backDraft","export":"saveWord"][key] ?? key
    }
    private func enabled(_ key:String) -> Bool {
        if inCenter { return key == "fresh" || key == "open" }
        return ready && (!reading || ["open","importWord","export","filingButton","wordLibrary"].contains(key)) && !disabled.contains(mapped(key))
    }
    @objc private func backToCenter() {
        if ready && !inCenter {centerCommand?("home")}
    }
    @objc private func findDocument() {
        if inCenter {centerCommand?("search")}
    }
    private func updateCommands() {
        let back=centerLabels["returnCenter"] ?? "返回文档中心"
        centerMenu?.title=back
        centerMenu?.isHidden=inCenter
        centerMenu?.isEnabled=ready && !inCenter
        centerSearch?.title=centerLabels["search"] ?? "搜索文档"
        centerSearch?.isHidden = !inCenter
        centerSearch?.isEnabled=inCenter
        centerSearch?.keyEquivalent=inCenter ? "f" : ""
        if let item=bar.items.first(where:{$0.itemIdentifier.rawValue=="centerHome"}) {
            item.label=back
            item.toolTip=back+"  ⇧⌘H"
            item.isEnabled=ready && !inCenter
        }
        for (key,label,_,shortcut) in Self.commands {
            let title = labels.text(reading ? actionTitles[key] ?? label : label)
            let item = bar.items.first{$0.itemIdentifier.rawValue == key}
            item?.isEnabled = enabled(key)
            item?.label = title
            let keyEquivalent = reading && key == "export" ? "s" : reading && key == "save" ? "" : shortcut
            item?.toolTip = keyEquivalent.isEmpty ? title : title+"  ⌘"+keyEquivalent.uppercased()
            if key == "export" || key == "importWord" { item?.title = title }
            let entry = fileMenu.items.first{$0.identifier?.rawValue == key}
            entry?.title = inCenter ? (centerLabels[key == "fresh" ? "newDocument" : "openFile"] ?? title) : title
            entry?.isHidden = inCenter && key != "fresh" && key != "open"
            entry?.isEnabled = enabled(key)
            entry?.keyEquivalent = keyEquivalent
        }
        inspector.updateExport(word:enabled("export"),pdf:enabled("printPdf"),reading:reading)
        sidebar.updateAvailability()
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
        // An editor update already in flight cannot take the menu language
        // back from the visible document centre.
        let tag = inCenter ? labels.tag : (info["ui"] as? String ?? "zh-Hans-CN")
        let entering = info["region"] as? Bool == true
        let changed = mode != reading || entering != regional || Set(actions) != disabled || labels.tag != tag
        selectLanguage(tag)
        if entering && !regional && !inspectorKey.isEmpty { displayInspector("") }
        if (reading || regional) != (mode || entering) {
            let nav=split.splitViewItems[0]
            if mode || entering { beforeReading=nav.isCollapsed;nav.isCollapsed=true }
            else { nav.isCollapsed=beforeReading || (window?.frame.width ?? 0)<1070 }
        }
        reading=mode
        regional=entering
        disabled=Set(actions)
        if changed { updateCommands() }
        if let status=info["status"] as? String,window?.subtitle != status { window?.subtitle=String(status.prefix(48)) }
        setAppearance(theme)
        sidebar.reflect(kind:active,pin:pin,reading:mode || entering)
        if let fields=info["options"] as? [String:Any] { inspector.refresh(fields,kind:active,reading:mode) }
    }

    @objc private func switchInspector(_ sender:AnyObject) {
        let key=(sender as? NSToolbarItem)?.itemIdentifier.rawValue ?? (sender as? NSMenuItem)?.identifier?.rawValue
        guard let key,["format","document"].contains(key) else {return}
        displayInspector(inspectorKey==key && !split.splitViewItems[2].isCollapsed ? "" : key)
    }
    private func displayInspector(_ key:String) {
        guard ready, !regional || key.isEmpty else {return}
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
        if inCenter {centerCommand?(key);return}
        send("file",mapped(key))
    }
    @objc private func themeAction(_ sender:NSMenuItem) {
        guard let key=sender.identifier?.rawValue else {return}
        send("theme",key)
    }
    @objc private func togglePaper() { send("view","toggle") }
    private func openSidebar(search: Bool) {
        guard !reading else { return }
        withAvailableEditor { [weak self] in
            guard let self, !self.reading, let window = self.window,
                  (self.sidebar.search.currentEditor() as? NSTextInputClient)?.hasMarkedText() != true else { return }
            let items = self.split.splitViewItems
            if !search && !items[0].isCollapsed {
                self.split.toggleSidebar(nil)
                return
            }
            // Both side panels need more space than a narrow window provides.
            // Close via the inspector command to update the toolbar and preview.
            if window.frame.width < 1340 && !items[2].isCollapsed { self.displayInspector("") }
            items[0].isCollapsed = false
            guard search else { return }
            self.sidebar.showTemplates()
            if window.makeFirstResponder(self.sidebar.search) { self.sidebar.search.selectText(nil) }
        }
    }
    @objc private func toggleTemplates() { openSidebar(search:false) }
    @objc private func searchTemplates() { openSidebar(search:true) }
    private func send(_ action:String,_ value:String) {
        guard ready, !inCenter else {return}
        if action == "file", value == "printPdf", requestBodyPDF?() == true { return }
        web?.callAsyncJavaScript("macWorkspace(command,key)", arguments:["command":action,"key":value], in:nil,in:.page) { result in
            if case .failure = result { NSSound.beep() }
        }
    }
}


private enum SidebarDestination {
    case file(String), tool(DocumentReviewCenter.Tool), center
}

/// The template catalog stays shared. Only the shortcuts are Mac-specific.
@available(macOS 26, *)
@MainActor
private final class TemplateSidebar: NSViewController, NSTableViewDelegate, NSTableViewDataSource, NSSearchFieldDelegate {
    private struct Row {
        let action:String, title:String, detail:String
        var destination:SidebarDestination?
        var symbol:String?
        var isGroup:Bool {action=="group"}
        static func shortcut(_ title:String,_ detail:String,_ symbol:String,_ destination:SidebarDestination) -> Self {
            Self(action:"shortcut",title:title,detail:detail,destination:destination,symbol:symbol)
        }
    }
    private let icons = ["工作联系函":"envelope","会议纪要":"list.clipboard","约谈记录表":"person.2","会议通知":"calendar.badge.clock","项目请示":"square.and.pencil",
        "项目合同":"doc.text","对外通知":"megaphone","公告":"speaker.wave.2","温馨提示":"info.circle",
        "业主通知与提示":"person.2","整改通知书":"doc.badge.ellipsis","户内整改日报":"calendar","承接查验汇报":"checklist","集团整改汇报":"tablecells",
        "工程维改工作报告":"wrench.and.screwdriver","工程管理表单":"tablecells","工作报事单":"text.badge.plus","突发事件":"bolt"]
    private let shortcuts:[Row] = [
        Row(action:"group",title:"我的文稿",detail:""),
        .shortcut("最近草稿","恢复或继续编辑","clock.arrow.circlepath",.file("shelfButton")),
        .shortcut("我的模板","使用已存模板","doc.on.doc",.file("wordLibrary")),
        .shortcut("发文台账","查看已归档文书","tray.full",.file("filingButton")),
        Row(action:"group",title:"识别与写作",detail:""),
        .shortcut("图片文字识别","从本机图片提取文字 OCR","text.viewfinder",.tool(.ocr)),
        .shortcut("录音转文字","转写本机录音","waveform",.tool(.speech)),
        .shortcut("文种推荐","选择合适的文种","list.bullet.rectangle",.tool(.kind)),
        .shortcut("文字复核","输入或粘贴待检查的文字","text.magnifyingglass",.tool(.language)),
        Row(action:"group",title:"阅读与附件",detail:""),
        .shortcut("PDF 复核","打开本地 PDF","doc.richtext",.tool(.pdf)),
        .shortcut("OFD 阅读","打开本地 OFD（实验版）","doc.text",.tool(.ofd)),
        .shortcut("文件快览","预览本机文件","eye",.tool(.quicklook)),
        .shortcut("浏览图片","查看图片缩略图","photo.on.rectangle",.tool(.attachments)),
        .shortcut("文件完整性校验","核对本机文件","checkmark.shield",.tool(.integrity))
    ]
    private let sections=NSSegmentedControl(labels:["模板","常用"],trackingMode:.selectOne,target:nil,action:nil)
    private var labels=WorkspaceLabels()
    func localize(_ value: WorkspaceLabels) {
        labels=value
        sections.setLabel(value.text("模板"), forSegment:0)
        sections.setLabel(value.text("常用"), forSegment:1)
        let hint=value.text(showingTools ? "搜索常用功能" : "搜索模板")
        search.placeholderString=hint
        search.setAccessibilityLabel(hint)
        list.setAccessibilityLabel(value.text(showingTools ? "常用功能" : "文书模板"))
        refresh()
    }
    private var showingTools=false
    private var templateQuery="", toolQuery=""
    var navigate:((SidebarDestination)->Void)?
    var fileEnabled:((String)->Bool)?
    private var pinned:[Row]=[], all:[Row]=[], rows:[Row]=[]
    private var kind="", pin=""
    private var expanded=false, reading=false
    // Clicking a template must not blur the editor before it can veto a
    // switch. Keep ordinary keyboard traversal and the tools list unchanged.
    private final class TemplateList: NSTableView {
        var browsingTemplates = true
        override var acceptsFirstResponder: Bool {
            if browsingTemplates, NSApp.currentEvent?.type == .leftMouseDown,
               let responder = window?.firstResponder,
               responder is NSTextInputClient || responder is WKWebView { return false }
            return super.acceptsFirstResponder
        }
        override func mouseDown(with event: NSEvent) {
            if browsingTemplates, (window?.firstResponder as? NSTextInputClient)?.hasMarkedText() == true { return }
            super.mouseDown(with: event)
        }
    }
    var choose:((String,String,@escaping @MainActor () -> Void)->Void)?
    private var choice: UUID?
    let search=NSSearchField()
    private let list=TemplateList()
    private let more=NSButton()
    private let scroll=NSScrollView()

    override func loadView() {
        let container=NSView(frame:NSRect(x:0,y:0,width:240,height:760))
        view=container
        sections.identifier = .init("workspaceSections")
        sections.selectedSegment = 0
        sections.segmentDistribution = .fillEqually
        sections.target=self
        sections.action=#selector(changeSection)
        sections.setAccessibilityLabel("侧栏分区")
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
        for v in [sections,search,scroll,more] as [NSView] {
            v.translatesAutoresizingMaskIntoConstraints=false
            container.addSubview(v)
        }
        let guide=container.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            sections.topAnchor.constraint(equalTo:guide.topAnchor,constant:8),
            sections.leadingAnchor.constraint(equalTo:guide.leadingAnchor,constant:11),
            sections.trailingAnchor.constraint(equalTo:guide.trailingAnchor,constant:-11),
            search.topAnchor.constraint(equalTo:sections.bottomAnchor,constant:10),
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
        if reading { choice = nil }
        self.kind=kind
        self.pin=pin
        self.reading=reading
        sections.isEnabled = !reading
        search.isEnabled = !reading
        more.isEnabled = !reading
        list.isEnabled = !reading
        guard !showingTools else {return}
        let index=rows.firstIndex{!$0.isGroup && ($0.action=="pinned" ? $0.title==pin : $0.title==kind)}
        if !reading,let i=index {
            if list.selectedRow != i { list.selectRowIndexes(IndexSet(integer:i),byExtendingSelection:false) }
        } else if list.selectedRow >= 0 { list.deselectAll(nil) }
    }
    func showTemplates() {
        sections.selectedSegment = 0
        changeSection()
    }
    @objc private func changeSection() {
        let next = sections.selectedSegment == 1
        guard next != showingTools else { return }
        if reading || (search.currentEditor() as? NSTextInputClient)?.hasMarkedText() == true {
            sections.selectedSegment = showingTools ? 1 : 0
            return
        }
        if showingTools { toolQuery=search.stringValue } else { templateQuery=search.stringValue }
        showingTools=next
        list.browsingTemplates = !next
        search.stringValue=next ? toolQuery : templateQuery
        let hint=labels.text(next ? "搜索常用功能" : "搜索模板")
        search.placeholderString=hint
        search.setAccessibilityLabel(hint)
        list.setAccessibilityLabel(labels.text(next ? "常用功能" : "文书模板"))
        more.image=NSImage(systemSymbolName:next ? "checklist" : "square.stack.3d.up",accessibilityDescription:nil)
        refresh()
    }
    private func available(_ row:Row) -> Bool {
        if case .file(let key)? = row.destination { return fileEnabled?(key) == true }
        return true
    }
    func updateAvailability() {
        if showingTools { list.reloadData() }
    }
    private func refresh(){
        choice = nil
        let q=search.stringValue.trimmingCharacters(in:.whitespacesAndNewlines)
        if q.isEmpty { rows = showingTools ? shortcuts : expanded ? all : pinned }
        else {
            let source=showingTools ? shortcuts : all
            rows=source.filter { !$0.isGroup && ($0.title+" "+labels.text($0.title)+" "+$0.detail).localizedCaseInsensitiveContains(q) }
            if rows.isEmpty { rows=[Row(action:"group",title:showingTools ? "没有匹配的功能" : "没有匹配的模板",detail:"")] }
        }
        more.title = labels.text(showingTools ? "文档审阅中心" : expanded || !q.isEmpty ? "常用模板" : "全部模板")
        list.deselectAll(nil)
        list.reloadData()
        reflect(kind:kind,pin:pin,reading:reading)
        if !rows.isEmpty {list.scrollRowToVisible(0)}
    }
    func controlTextDidChange(_ notification: Notification) {refresh()}
    @objc private func enter() {
        if NSEvent.pressedMouseButtons==0,NSApp.currentEvent?.type == .keyDown,
           [36,76].contains(NSApp.currentEvent?.keyCode ?? 0) {
            guard !reading, (search.currentEditor() as? NSTextInputClient)?.hasMarkedText() != true else { return }
            guard let i=rows.firstIndex(where:{ !$0.isGroup && available($0) }) else { NSSound.beep(); return }
            if showingTools && i != rows.firstIndex(where:{ !$0.isGroup }) && list.selectedRow != i {
                // A disabled top result must not silently launch another tool.
                list.selectRowIndexes(IndexSet(integer:i), byExtendingSelection:false)
                list.scrollRowToVisible(i)
                return
            }
            open(i)
        }else{refresh()}
    }
    @objc private func toggleAll(){
        if showingTools { navigate?(.center);return }
        expanded = search.stringValue.isEmpty && !expanded
        search.stringValue=""
        refresh()
    }
    @objc private func activate(){open(list.selectedRow)}
    private func open(_ index:Int){
        guard !reading,rows.indices.contains(index),!rows[index].isGroup else {return}
        let row=rows[index]
        if let destination=row.destination {
            guard showingTools, available(row) else { return }
            list.deselectAll(nil)
            navigate?(destination)
            return
        }
        // The table selects on mouse-down, before the editor decides. Only
        // the published draft state may highlight a different document.
        reflect(kind:kind,pin:pin,reading:reading)
        choice = nil
        guard (search.currentEditor() as? NSTextInputClient)?.hasMarkedText() != true else { return }
        let ticket = UUID()
        choice = ticket
        choose?(row.action,row.title) { [weak self] in
            guard let self, self.choice == ticket, !self.showingTools, !self.reading,
                  (self.search.currentEditor() as? NSTextInputClient)?.hasMarkedText() != true else { return }
            self.choice = nil
            if !self.search.stringValue.isEmpty {
                self.search.stringValue=""
                self.expanded=false
                self.refresh()
            }
        }
    }
    func numberOfRows(in tableView:NSTableView) -> Int {rows.count}
    func tableView(_ tableView:NSTableView, isGroupRow row:Int) -> Bool {rows[row].isGroup}
    func tableView(_ tableView:NSTableView, shouldSelectRow row:Int) -> Bool {!reading && !rows[row].isGroup && available(rows[row])}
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
        let caption = labels.text(value.title)
        cell.textField?.stringValue=caption
        cell.textField?.textColor=group ? .secondaryLabelColor : available(value) ? .labelColor : .disabledControlTextColor
        cell.imageView?.contentTintColor=available(value) ? .controlAccentColor : .disabledControlTextColor
        cell.imageView?.image=NSImage(systemSymbolName:value.symbol ?? icons[value.title] ?? "doc.text",accessibilityDescription:nil)
        cell.toolTip=value.detail.isEmpty ? caption : caption+"\n"+labels.text(value.detail)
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

// Both surfaces check the same editing state. No text, filenames, selected
// action or search string crosses the bridge.
@MainActor private func inspectEditor(_ web: WKWebView, reading: Bool?,
                                      reviewID: String, verifying: Bool,
                                      reply: @escaping @MainActor (Bool, Bool) -> Void) {
    // Only an availability code leaves the page. The document identity and
    // selection offsets stay local. Weak keys cannot retain a replaced draft.
    web.callAsyncJavaScript("""
        const mode = document.body.classList.contains('reading');
        if (globalThis.letterRegional?.isOpen?.() || dispatchHub.active || letterGuide.active || filing.printing ||
            previewSync.imePending || previewSync.composing(document.activeElement) ||
            document.querySelector('dialog[open]') ||
            Array.from(document.querySelectorAll('[aria-modal=true]')).some(el => el.getClientRects().length)) return 0;
        if (!ignoreMode) return mode === reading ? 1 : 0;
        if (pending || wordSession.busy) return 0;
        const key = Symbol.for('letter.review.context');
        const anchor = mode ? document.getElementById('sourceName')?.firstChild : document.body;
        if (!anchor) return 0;
        const el = document.activeElement;
        const editable = !mode && el && ['subject','body','docTitle','docBody'].includes(el.id) &&
            el.matches('textarea,input[type=text],input:not([type])') && !el.disabled && !el.readOnly &&
            !el.closest('[inert],[hidden]') && el.getClientRects().length &&
            Number.isInteger(el.selectionStart) && Number.isInteger(el.selectionEnd);
        if (!verifying) {
            const nodes = new WeakSet([anchor]);
            if (editable) nodes.add(el);
            globalThis[key] = {reviewID, nodes, mode, revision, identity:letterIdentity,
                stamp:projectUI.stamp, kind:projectUI.kind,
                range:editable ? [el.selectionStart,el.selectionEnd] : null};
            return editable ? 2 : 1;
        }
        const old = globalThis[key];
        if (!old || old.reviewID !== reviewID) return 0;
        delete globalThis[key];
        if (old.mode !== mode || !old.nodes.has(anchor) || old.identity !== letterIdentity ||
            old.revision !== revision || old.stamp !== projectUI.stamp || old.kind !== projectUI.kind) return 0;
        return editable && old.nodes.has(el) && old.range &&
            old.range[0] === el.selectionStart && old.range[1] === el.selectionEnd ? 2 : 1;
        """, arguments:["reading":reading ?? false, "ignoreMode":reading == nil,
                        "reviewID":reviewID, "verifying":verifying], in:nil, in:.page) { result in
        guard case .success(let raw) = result, let code = raw as? Int else { reply(false,false); return }
        reply(code == 1 || code == 2, code == 2)
    }
}

@MainActor private func inspectEditor(_ web: WKWebView, reading: Bool,
                                      reply: @escaping @MainActor (Bool) -> Void) {
    inspectEditor(web, reading:reading, reviewID:"", verifying:false) { allowed, _ in reply(allowed) }
}

/// A native launcher only. Each tool keeps its own permission, confirmation
/// and file handling path. Bind the actual menu item, not a title or selector
/// supplied by the page. Build the views only if the user opens the center.
@MainActor
final class DocumentReviewCenter: NSObject, NSMenuItemValidation {
    enum Tool: String, CaseIterable {
        case pdf, ofd, quicklook, attachments, ai, language, ocr, speech, kind, integrity, spotlight, models
    }

    private struct Binding {
        let item: NSMenuItem
        weak var menu: NSMenu?
        weak var target: AnyObject?
        let action: Selector

        init?(_ item: NSMenuItem) {
            guard let menu = item.menu, let target = item.target, let action = item.action else { return nil }
            self.item = item
            self.menu = menu
            self.target = target
            self.action = action
        }

        @MainActor var available: Bool {
            guard let menu, let target, item.menu === menu, item.target === target,
                  item.action == action, !item.isHidden, item.isEnabled else { return false }
            return !item.isHiddenOrHasHiddenAncestor
        }
    }

    private weak var web: WKWebView?
    private weak var owner: NSWindow?
    private var page: URL?
    private var tools: [Tool:Binding] = [:]
    private var panel: NSPanel?
    private var request: UUID?
    private var choice: Tool?

    func install(in menu: NSMenu, owner: NSWindow, web: WKWebView, page: URL, items: [Tool:NSMenuItem]) {
        guard self.page == nil else { return }
        self.owner = owner
        NotificationCenter.default.addObserver(self, selector:#selector(ownerWillClose(_:)),
            name:NSWindow.willCloseNotification, object:owner)
        self.web = web
        self.page = page.standardizedFileURL.resolvingSymlinksInPath()
        tools = items.compactMapValues(Binding.init)
        let item = menu.insertItem(withTitle:"文档审阅中心…", action:#selector(show), keyEquivalent:"", at:0)
        item.target = self
        if menu.items.count > 1 { menu.insertItem(.separator(), at:1) }
    }

    private var ready: Bool {
        guard panel == nil, let owner, owner.isVisible, owner.attachedSheet == nil,
              NSApp.modalWindow == nil, NSApp.keyWindow == nil || NSApp.keyWindow === owner,
              (owner.firstResponder as? NSTextInputClient)?.hasMarkedText() != true,
              let web, web.window === owner, !web.isLoading, let url = web.url, url.isFileURL,
              url.host?.isEmpty != false, url.standardizedFileURL.resolvingSymlinksInPath() == page else { return false }
        return true
    }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        item.action == #selector(show) && request == nil && ready
    }

    @objc private func ownerWillClose(_ note: Notification) { invalidate() }

    func invalidate() {
        request = nil
        if let panel, panel.sheetParent === owner, choice == nil {
            owner?.endSheet(panel, returnCode:.cancel)
        }
        panel = nil
        choice = nil
    }

    private func check(_ id: UUID, tool: Tool? = nil,
                       action: @escaping @MainActor (NSWindow, Bool) -> Void) {
        guard request == id else { return }
        guard ready, let web else { request = nil; return }
        let focus = owner?.firstResponder
        inspectEditor(web, reading:nil, reviewID:id.uuidString, verifying:tool != nil) { [weak self] allowed, text in
            guard let self, self.request == id else { return }
            guard allowed, self.ready, let window = self.owner, window.firstResponder === focus,
                  tool != .ai || text else { self.request = nil; return }
            action(window, text)
        }
    }

    func openFromSidebar(_ tool:Tool) {
        guard request == nil, ready, tools[tool]?.available == true else { return }
        let id = UUID()
        request = id
        check(id) { [weak self] _,_ in self?.perform(tool,id:id) }
    }

    private func perform(_ tool:Tool,id:UUID) {
        check(id, tool:tool) { [weak self] _, _ in
            guard let self else { return }
            defer { if self.request == id { self.request = nil } }
            guard let binding = self.tools[tool], binding.available, let menu = binding.menu else { return }
            menu.update()
            guard self.request == id, self.ready, binding.available,
                  let index = menu.items.firstIndex(where:{ $0 === binding.item }) else { return }
            self.request = nil
            menu.performActionForItem(at:index)
        }
    }

    @objc func show() {
        guard request == nil, ready else { return }
        let id = UUID()
        request = id
        check(id) { [weak self] window, text in
            guard let self else { return }
            let sheet = self.makePanel(text:text)
            let focus = window.firstResponder
            self.panel = sheet
            self.choice = nil
            window.beginSheet(sheet) { [weak self, weak window, weak sheet] response in
                guard let self, self.request == id, let sheet, sheet === self.panel else { return }
                let tool = self.choice
                self.panel = nil
                self.choice = nil
                guard let window, window === self.owner else { self.request = nil; return }
                if let view = focus as? NSView, view.window === window { window.makeFirstResponder(view) }
                guard response == .OK, let tool else { self.request = nil; return }
                // Keep this ticket reserved across dismissal and the asynchronous
                // page check. A late reply cannot consume a newer sheet's choice.
                DispatchQueue.main.async { [weak self] in
                    self?.perform(tool,id:id)
                }
            }
        }
    }

    @objc private func select(_ button: NSButton) {
        guard request != nil, button.isEnabled, let panel, button.window === panel, panel.sheetParent === owner, choice == nil,
              let id = button.identifier?.rawValue, let tool = Tool(rawValue:id),
              tools[tool]?.available == true else { return }
        choice = tool
        owner?.endSheet(panel, returnCode:.OK)
    }

    @objc private func cancel(_ sender: NSButton) {
        guard let panel, sender.window === panel, choice == nil else { return }
        owner?.endSheet(panel, returnCode:.cancel)
    }

    private func makePanel(text: Bool) -> NSPanel {
        let sheet = NSPanel(contentRect:NSRect(x:0,y:0,width:732,height:452),
                            styleMask:[.titled], backing:.buffered, defer:false)
        sheet.title = "文档审阅中心"
        sheet.isReleasedWhenClosed = false
        let root = NSStackView()
        root.orientation = .vertical
        root.alignment = .leading
        root.spacing = 12
        root.edgeInsets = NSEdgeInsets(top:18,left:22,bottom:16,right:22)
        let headline = NSTextField(labelWithString:"文档审阅中心")
        headline.font = .systemFont(ofSize:22,weight:.semibold)
        root.addArrangedSubview(headline)
        let note = NSTextField(labelWithString:"选择工具后再指定文件或文字。打开此窗口不会读取文稿内容。")
        note.textColor = .secondaryLabelColor
        root.addArrangedSubview(note)
        let groups: [(String,[(Tool,String,String,String)])] = [
            ("阅读与附件", [
                (.pdf,"PDF 复核","doc.richtext","浏览、缩放与搜索"),
                (.ofd,"OFD 阅读器","doc.text","离线预览（实验）"),
                (.quicklook,"文件快览","eye","只读预览本机文件"),
                (.attachments,"图片附件","photo.on.rectangle","浏览图片缩略图")
            ]),
            ("文字与语音", [
                (.ai,"本地 AI 审阅","sparkles","审阅选区或当前字段"),
                (.language,"文字复核","text.magnifyingglass","检查语言与标点"),
                (.ocr,"图片转文字","text.viewfinder","识别本机图片"),
                (.speech,"录音转文字","waveform","转写录音文件")
            ]),
            ("文书与管理", [
                (.kind,"文种推荐","list.bullet.rectangle","按用途推荐文种"),
                (.integrity,"文件校验","checkmark.shield","比对 SHA-256 摘要"),
                (.spotlight,"标题索引","magnifyingglass","管理已选文件的索引"),
                (.models,"模型管理","cpu","安装、校验与选择模型")
            ])
        ]
        for (title, entries) in groups {
            let items = entries.filter { tools[$0.0] != nil }
            guard !items.isEmpty else { continue }
            let heading = NSTextField(labelWithString:title)
            heading.font = .systemFont(ofSize:13,weight:.semibold)
            root.addArrangedSubview(heading)
            let row = NSStackView()
            row.orientation = .horizontal
            row.distribution = .fillEqually
            row.spacing = 10
            for (id, label, icon, detail) in items {
                let button = NSButton(title:label, target:self, action:#selector(select(_:)))
                button.identifier = .init(id.rawValue)
                button.image = NSImage(systemSymbolName:icon,accessibilityDescription:nil)
                button.imagePosition = .imageLeading
                button.bezelStyle = .rounded
                button.controlSize = .large
                button.toolTip = detail
                button.isEnabled = tools[id]?.available == true && (id != .ai || text)
                button.setAccessibilityLabel(label + "，" + detail)
                let caption = NSTextField(labelWithString:detail)
                caption.font = .systemFont(ofSize:11)
                caption.textColor = .secondaryLabelColor
                caption.alignment = .center
                let cell = NSStackView(views:[button,caption])
                cell.orientation = .vertical
                cell.alignment = .width
                cell.spacing = 3
                row.addArrangedSubview(cell)
            }
            root.addArrangedSubview(row)
            row.widthAnchor.constraint(equalTo:root.widthAnchor,constant:-44).isActive = true
        }
        let close = NSButton(title:"关闭", target:self, action:#selector(cancel(_:)))
        close.keyEquivalent = "\u{1b}"
        root.addArrangedSubview(close)
        sheet.contentView = root
        return sheet
    }
}
