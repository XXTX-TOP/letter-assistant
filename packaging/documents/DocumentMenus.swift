import AppKit

@main
@MainActor final class DocumentApplication: NSObject, NSApplicationDelegate {
    static func main() {
#if DOCUMENT_SESSION_FIXTURE
        // Stop before AppKit or a test document can create a window on a work Mac.
        let environment = ProcessInfo.processInfo.environment
        guard environment["GITHUB_ACTIONS"] == "true",
              environment["RUNNER_ENVIRONMENT"] == "github-hosted",
              Bundle.main.bundleIdentifier?.hasPrefix("com.xxtx.letter-assistant.lab.documents.check.") == true else {
            FileHandle.standardError.write(Data("Requires an isolated GitHub-hosted macOS runner.\n".utf8))
            exit(78)
        }
#endif
        let app = NSApplication.shared
        let delegate = DocumentApplication()
        app.delegate = delegate
#if DOCUMENT_SESSION_FIXTURE
        app.setActivationPolicy(.accessory)
#else
        app.setActivationPolicy(.regular)
#endif
        NSDocumentController.shared.autosavingDelay = 12
        DocumentMenus.idle()
        withExtendedLifetime(delegate) { app.run() }
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
#if DOCUMENT_SESSION_FIXTURE
        WindowCheck.start()
#else
        if NSDocumentController.shared.documents.isEmpty { DocumentMenus.newDocument() }
        NSApp.activate(ignoringOtherApps: true)
#endif
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag { DocumentMenus.newDocument() }
        return true
    }
    @objc func newTab(_ sender: Any?) { DocumentMenus.newDocument(tab:true) }
    @objc func openRecent(_ sender: NSMenuItem) {
        guard let url = sender.representedObject as? URL else { return }
        NSDocumentController.shared.openDocument(withContentsOf:url,display:true) { _, _, error in
            if let error { NSApp.presentError(error) }
        }
    }
}

@MainActor enum DocumentMenus {
    static func newDocument(kind: String = "", variant: String = "", data: Data? = nil, tab: Bool = false) {
        let parent = NSApp.mainWindow
        let controller = NSDocumentController.shared
        do {
            guard let d = try controller.makeUntitledDocument(ofType:DocumentData.type) as? OfficeDocument else {
                throw DocumentIssue.unavailable
            }
            d.initialTemplate = kind; d.initialVariant = variant
            if let data {
                try d.read(from:data,ofType:DocumentData.type)
                d.updateChangeCount(.changeDone)
            }
            controller.addDocument(d)
            d.makeWindowControllers()
            if let child = d.windowControllers.first?.window {
                if tab, let parent, parent.delegate is DocumentWindow {
                    parent.addTabbedWindow(child, ordered:.above)
                } else if let parent {
                    child.setFrame(parent.frame, display:false)
                    _ = child.cascadeTopLeft(from: NSPoint(x:parent.frame.minX+22,y:parent.frame.maxY-22))
                }
            }
            d.showWindows()
        } catch { NSApp.presentError(error) }
    }

    static func idle() {
        let bar = NSMenu(), app = NSMenu()
        let item = NSMenuItem(); bar.addItem(item); item.submenu = app
        app.addItem(withTitle:"关于工作联系函助手", action:#selector(NSApplication.orderFrontStandardAboutPanel(_:)),keyEquivalent:"")
        app.addItem(withTitle:"退出工作联系函助手", action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        complete(bar, window:nil)
        activate(bar)
    }
    static func activate(_ menu: NSMenu) {
        let windows = menu.items.first { $0.submenu?.title == "窗口" }?.submenu
        NSApp.mainMenu = menu
        NSApp.windowsMenu = windows
        NSApp.helpMenu = menu.items.first { $0.submenu?.title == "帮助" }?.submenu
        refreshRecent(menu)
    }
    private static func refreshRecent(_ menu: NSMenu) {
        guard let recent = menu.items.first(where: { $0.submenu?.title == "文件" })?.submenu?.items
            .first(where: { $0.identifier?.rawValue == "recent" })?.submenu else { return }
        recent.removeAllItems()
        let controller = NSDocumentController.shared
        for url in controller.recentDocumentURLs {
            let entry = recent.addItem(withTitle:url.lastPathComponent, action:#selector(DocumentApplication.openRecent(_:)), keyEquivalent:"")
            entry.representedObject = url; entry.target = NSApp.delegate
        }
        if !recent.items.isEmpty { recent.addItem(.separator()) }
        recent.addItem(withTitle:"清除菜单", action:#selector(NSDocumentController.clearRecentDocuments(_:)), keyEquivalent:"").target=controller
    }
    static func complete(_ bar: NSMenu, window: DocumentWindow?) {
        let file: NSMenu
        if let original = bar.items.first(where: { $0.submenu?.title == "文件" })?.submenu {
            file = original
        } else {
            file = NSMenu(title:"文件")
            let top = NSMenuItem(); bar.insertItem(top,at:1); top.submenu = file
            file.addItem(withTitle:"新建文稿",action:#selector(NSDocumentController.newDocument(_:)),keyEquivalent:"n").target=NSDocumentController.shared
            file.addItem(withTitle:"打开文稿…",action:#selector(NSDocumentController.openDocument(_:)),keyEquivalent:"o").target=NSDocumentController.shared
            if window != nil {
                for (key,title,shortcut) in [("save","保存","s"),("importWord","导入 Word…","i"),
                                             ("wordLibrary","我的模板","T"),("systemPrint","打印…","p"),
                                             ("printPdf","导出 PDF…","P"),("export","导出 Word…","e"),
                                             ("textMetrics","字形检查","g")] {
                    add(file, window, key, title, shortcut)
                }
            }
        }
        let tab = file.insertItem(withTitle:"新建标签页", action:#selector(DocumentApplication.newTab(_:)),keyEquivalent:"t",at:1)
        tab.target = NSApp.delegate
        let entry = file.insertItem(withTitle:"打开最近文稿",action:nil,keyEquivalent:"",at:3)
        entry.identifier = .init("recent");entry.submenu = NSMenu(title:entry.title)
        if let window {
            if let edit = bar.items.first(where: { $0.submenu?.title == "编辑" })?.submenu {
                edit.addItem(.separator())
                for (name,title,key) in [("focusBody","展开编辑或返回原稿","e"),
                                         ("focusStyle","正文格式…","m"),("focusClip","添加附件…","a")] {
                    add(edit,window,name,title,key)
                    edit.items.last?.keyEquivalentModifierMask = [.command,.control]
                }
            }
            file.addItem(.separator())
            add(file,window,"legacy","导入旧版草稿…","")
            add(file,window,"portable","导出通用草稿…","")
            add(file,window,"copy","复制为新文稿","D")
            for (title,action,key) in [("另存为…","saveDocumentAs:","S"), ("重新命名…","renameDocument:",""),
                                       ("移到…","moveDocument:",""), ("浏览所有版本…","revertDocumentToSaved:",""),
                                       ("关闭当前文稿","performClose:","w")] {
                file.addItem(withTitle:title,action:Selector(action),keyEquivalent:key)
            }
            if let view = bar.items.first(where: { $0.submenu?.title == "显示" })?.submenu {
                view.addItem(.separator())
                view.addItem(withTitle:"自定义工具栏…",action:#selector(NSWindow.runToolbarCustomizationPalette(_:)),keyEquivalent:"")
                view.addItem(withTitle:"显示或隐藏工具栏",action:#selector(NSWindow.toggleToolbarShown(_:)),keyEquivalent:"")
            }
        }
        let parent = NSMenuItem(), windows = NSMenu(title:"窗口")
        let index = bar.items.firstIndex { $0.submenu?.title == "帮助" } ?? bar.numberOfItems
        bar.insertItem(parent,at:index);parent.submenu = windows
        for (title,action,key) in [("最小化","performMiniaturize:","m"),("缩放","performZoom:",""),
                                    ("显示标签页栏","toggleTabBar:",""),("移到新窗口","moveTabToNewWindow:",""),
                                    ("合并所有窗口","mergeAllWindows:",""),("全部置于前台","arrangeInFront:","")] {
            windows.addItem(withTitle:title,action:Selector(action),keyEquivalent:key)
        }
    }
    private static func add(_ file:NSMenu,_ owner:DocumentWindow?,_ key:String,_ title:String,_ shortcut:String) {
        let entry=file.addItem(withTitle:title,action:#selector(DocumentWindow.menuCommand(_:)),keyEquivalent:shortcut)
        entry.identifier = .init(key);entry.target=owner
    }
}
