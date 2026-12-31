import AppKit
import WebKit
import UniformTypeIdentifiers

// Only a selection made in the native view, an NSOpenPanel or an explicit
// Finder open can initiate a file read. Page messages never contain paths,
// bookmarks, or permission to resolve an arbitrary identifier.
@MainActor
final class MacCenterHost {
    private weak var window: NSWindow?
    private weak var web: WKWebView?
    private let transfers: NativeFiles
    private let library: CenterLocalFiles
    private let pdf: NativePDFReview
    private let ofd: OfflineOFDReader
    private let title: String
    private var original: NSViewController?
    private var toolbar: NSToolbar?
    private var originalSize: NSSize
    private var previouslyVisible = true
    private var userClearing = false
    private var firstSnapshot = false
    private var snapshot = [String: Any]()
    private var pendingURL: URL?
    private var editorChoice: CenterLocalFiles.PanelChoice?
    private var generation: UInt = 0
    private var selectionTask: Task<Void, Never>?
    private var availabilityTask: Task<Void, Never>?
    private var missing = Set<String>()
    private var allowed = Set<String>()
    private var changed: @MainActor (Bool,[String:String],String?) -> Void
    private var readyForFiles = false
    private var returning = false
    private(set) var visible = false
    private(set) var loaded = false
    private(set) var opening = false
    private var toolSurface: ToolSurface?
    private var detached: DraftWindow?
    var presentingTools: Bool { toolSurface != nil }

    private lazy var center = NativeDocumentCenter(action: { [weak self] action, value in
        self?.command(action, value)
    }, thumbnail: { [weak self] id, version in
        await self?.cover(id: id, version: version)
    })

    init(_ owner: NSWindow, web: WKWebView, transfers: NativeFiles, pdf: NativePDFReview,
         ofd: OfflineOFDReader, library: CenterLocalFiles? = nil,
         changed: @escaping @MainActor (Bool,[String:String],String?) -> Void) {
        self.window = owner
        self.web = web
        self.transfers = transfers
        self.library = library ?? CenterLocalFiles()
        self.pdf = pdf
        self.ofd = ofd
        self.changed = changed
        title = owner.title
        originalSize = owner.minSize
        center.didDropFile = { [weak self] url in self?.receiveSelection(url) }
        pdf.didOpenLocal = { [weak self] url in self?.noteReader(url) }
        ofd.didOpenLocal = { [weak self] url in self?.noteReader(url) }
    }

    private var valid: Bool {
        guard let web else { return false }
        return transfers.acceptsPage(web.url)
    }

    private var busy: Bool { opening || snapshot["busy"] as? Bool != false }
    private var strings: [String:String] { snapshot["strings"] as? [String:String] ?? [:] }
    private var rows: [[String:Any]] { snapshot["rows"] as? [[String:Any]] ?? [] }

    // WebKit replies are read in the same main-actor callback. Only a Bool
    // crosses the continuation. A navigation invalidates every in-flight read.
    private func call(_ script: String, _ values: [String: Any]) async -> Bool {
        guard valid, let web else { return false }
        let epoch = generation
        return await withCheckedContinuation { continuation in
            web.callAsyncJavaScript(script, arguments: values, in: nil, in: .page) { [weak self] reply in
                let ok = (try? reply.get() as? Bool) == true
                continuation.resume(returning: ok && epoch == self?.generation)
            }
        }
    }

    private func reply(_ data: [String: Any]) async -> Bool {
        await call("return await window.letterDocumentCenter.file(data)", ["data":data])
    }

    func receive(_ body: [String:Any]) {
        guard valid, let kind = body["event"] as? String else { return }
        switch kind {
        case "home":
            guard let data = body["snapshot"] as? [String: Any],
                  let rows = data["rows"] as? [[String:Any]], rows.count <= 1100,
                  let options = data["templates"] as? [[String:Any]], options.count <= 300,
                  let labels = data["strings"] as? [String:String],
                  labels["center"] != nil, let pending = data["busy"] as? Bool else { return }
            snapshot = data
            let refs = Set(rows.compactMap { row -> String? in
                guard row["source"] as? String == "external", let id = row["id"] as? String,
                      id.hasPrefix("x-"), id.count == 38 else { return nil }
                return String(id.dropFirst(2))
            })
            let rescan = !visible || allowed != refs
            allowed = refs
            missing.formIntersection(refs)
            show()
            if rescan { checkLocalRefs() }
            if !pending {
                firstSnapshot = true
                readyForFiles = true
                dispatchPending()
            }
        case "edit":
            guard !presentingTools else { return }
            loaded = true
            readyForFiles = true
            revealEditor()
            dispatchPending()
        case "selected":
            guard !visible, !opening, !returning, let choice = editorChoice else { return }
            editorChoice = nil
            if choice.matches(body) { noteReader(choice.url, panel:choice) }
        case "retain":
            guard userClearing, visible, let ids = body["ids"] as? [String],
                  Set(ids) == allowed, ids.count == allowed.count else { return }
            userClearing = false
            if !library.keepOnly(allowed) { warn("storeWarning") }
        default: break
        }
    }

    private func show() {
        guard let window else { return }
        let entering = !visible
        if entering {
            visible = true
            original = window.contentViewController
            toolbar = window.toolbar
            previouslyVisible = toolbar?.isVisible ?? true
            originalSize = window.minSize
            window.toolbar = nil
            window.minSize = NSSize(width: 760, height: 552)
            let frame = window.frame
            window.contentViewController = center.viewController
            window.setFrame(frame, display: true)
        }
        let mode = snapshot["theme"] as? String
        window.appearance = mode == "light" ? NSAppearance(named:.aqua) :
            (mode == "dark" ? NSAppearance(named:.darkAqua) : nil)
        if !presentingTools { window.title = strings["center"] ?? title }
        // "language" can be the user's "auto" preference. The resolved UI
        // locale is available before an editor or its event bridge exists.
        changed(true, strings, snapshot["ui"] as? String)
        render()
        if entering { center.focus() }
    }

    private func render() {
        guard visible else { return }
        var data = snapshot
        if opening { data["busy"] = true }
        if !missing.isEmpty {
            data["rows"] = rows.map { row in
                var result = row
                if let id = row["id"] as? String, id.hasPrefix("x-"), missing.contains(String(id.dropFirst(2))) {
                    result["missing"] = true
                }
                return result
            }
        }
        center.update(data)
    }

    private func checkLocalRefs() {
        availabilityTask?.cancel()
        let refs = allowed
        availabilityTask = Task { [weak self] in
            guard let self else { return }
            var absent = Set<String>()
            for id in refs {
                guard !Task.isCancelled, self.visible else { return }
                if !(await self.library.check(id)) { absent.insert(id) }
            }
            guard !Task.isCancelled, self.visible, refs == self.allowed else { return }
            if self.missing != absent { self.missing = absent; self.render() }
        }
    }

    private func revealEditor() {
        guard let window else { return }
        if visible {
            visible = false
            availabilityTask?.cancel()
            center.hide()
            let frame = window.frame
            if let original { window.contentViewController = original }
            window.toolbar = toolbar
            window.toolbar?.isVisible = previouslyVisible
            window.minSize = originalSize
            window.setFrame(frame, display:true)
            window.title = title
            original = nil; toolbar = nil
            window.makeFirstResponder(web)
        }
        changed(false,strings,nil)
        snapshot.removeAll()
        allowed.removeAll()
        userClearing = false
    }

    func navigation() {
        restoreCenter()
        if readyForFiles || returning { pendingURL = nil }
        editorChoice = nil
        returning = false
        library.discardPending()
        generation &+= 1
        selectionTask?.cancel()
        availabilityTask?.cancel()
        opening = false
        readyForFiles = false
        firstSnapshot = false
        loaded = false
        userClearing = false
    }

    func goHome() {
        guard !returning else { return }
        guard !visible, valid, !opening, window?.attachedSheet == nil else {
            pendingURL = nil
            NSSound.beep()
            return
        }
        let epoch = generation
        returning = true
        Task { [weak self] in
            guard let self, epoch == self.generation else { return }
            let ok = await self.call("return await window.letterDocumentCenter.home()", [:])
            guard epoch == self.generation else { return }
            self.returning = false
            guard ok, self.visible else {
                self.pendingURL = nil
                NSSound.beep()
                return
            }
            self.editorChoice = nil
            self.dispatchPending()
        }
    }

    func stageEditorChoice(_ url: URL?) async {
        editorChoice = nil
        let epoch = generation
        guard let url, !visible, loaded, valid, !opening, !returning,
              let choice = await library.stagePanel(url),
              epoch == generation, !visible, valid else { return }
        editorChoice = choice
    }

    func shortcut(_ key: String) {
        guard visible, !busy, window?.attachedSheet == nil else { return }
        switch key {
        case "fresh": center.showTemplates()
        case "open", "importWord": pick()
        case "search": center.focusSearch()
        case "smart", "batch", "tabs": center.openTool(key)
        default: break
        }
    }

    // The home screen normally detaches the WKWebView. Reuse it without
    // showing the editor sidebar or assigning any URL to a second WebView.
    // While attached, fileStream still has its original trust and panel checks.
    @MainActor
    private final class ToolSurface {
        let id: String
        let controller = NSViewController()
        let parent: NSView
        let constraints: [NSLayoutConstraint]
        let web: WKWebView
        let above: NSView?
        init?(_ web: WKWebView, _ window: NSWindow, _ id:String) {
            self.id=id
            guard let parent=web.superview, web.window == nil,
                  let index=parent.subviews.firstIndex(of:web) else { return nil }
            self.web=web
            self.parent=parent
            above=parent.subviews.dropFirst(index+1).first
            constraints=parent.constraints.filter { ($0.firstItem === web) || ($0.secondItem === web) }
            // Reparent only the standard four-edge MacWorkspace layout.
            guard constraints.count==4,!web.translatesAutoresizingMaskIntoConstraints else { return nil }
            let view=NSView(frame:window.contentLayoutRect)
            controller.view=view
            NSLayoutConstraint.deactivate(constraints)
            web.removeFromSuperview()
            view.addSubview(web)
            let guide=view.safeAreaLayoutGuide
            NSLayoutConstraint.activate([
                web.leadingAnchor.constraint(equalTo:guide.leadingAnchor),
                web.trailingAnchor.constraint(equalTo:guide.trailingAnchor),
                web.topAnchor.constraint(equalTo:guide.topAnchor),
                web.bottomAnchor.constraint(equalTo:guide.bottomAnchor)
            ])
        }
        func restore() {
            web.removeFromSuperview()
            if let above, above.superview === parent {
                parent.addSubview(web,positioned:.below,relativeTo:above)
            } else {
                parent.addSubview(web)
            }
            NSLayoutConstraint.activate(constraints)
        }
    }

    func requestToolClose() {
        guard presentingTools,valid,window?.attachedSheet == nil else { return }
        Task { [weak self] in
            guard let self,self.presentingTools else { return }
            let ok = await self.call("return window.letterDocumentCenter.action('closeTool')===true",[:])
            if !ok && self.presentingTools { NSSound.beep() }
        }
    }

    // The workbench owns draft state and its undo stack. Allow its single
    // blank window, with no script handlers or external navigation. URL scheme
    // registrations are inherited and immutable. Both NativeFiles and NativeMedia
    // reject requests unless the requesting view actually displays the editor.
    func permitsDetach(_ source:WKWebView,_ action:WKNavigationAction)->Bool {
        guard valid,visible,opening,let window,let surface=toolSurface,surface.id=="tabs",
              detached==nil,window.attachedSheet==nil,source===web,source.window===window,
              window.contentViewController===surface.controller else {return false}
        return action.sourceFrame.isMainFrame && action.sourceFrame.webView===source &&
            action.targetFrame==nil && action.request.url?.absoluteString=="about:blank"
    }

    func detach(_ source:WKWebView,_ configuration:WKWebViewConfiguration,
                _ action:WKNavigationAction)->WKWebView? {
        guard permitsDetach(source,action),let window else {return nil}
        configuration.userContentController=WKUserContentController()
        let child=DraftWindow(self,configuration,window)
        detached=child
        if window.isVisible { child.panel.makeKeyAndOrderFront(nil) }
        return child.page
    }

    // The assistant's main menu does not bind Command-W. Only the secondary
    // draft owns this shortcut. Use the same composition guard as the red close button.
    @MainActor private final class DraftPanel:NSWindow {
        override func performKeyEquivalent(with event:NSEvent)->Bool {
            if event.type == .keyDown,event.charactersIgnoringModifiers?.lowercased()=="w",
               event.modifierFlags.intersection([.command,.shift,.control,.option]) == .command {
                if !event.isARepeat {performClose(nil)}
                return true
            }
            return super.performKeyEquivalent(with:event)
        }
    }

    @MainActor private final class DraftWindow:NSObject,NSWindowDelegate,WKUIDelegate,WKNavigationDelegate {
        weak var host:MacCenterHost?
        let panel:NSWindow
        let page:WKWebView
        private var joining=false
        init(_ host:MacCenterHost,_ configuration:WKWebViewConfiguration,_ parent:NSWindow) {
            self.host=host
            let bounds=parent.screen?.visibleFrame ?? parent.frame
            let rect=NSRect(x:bounds.midX-425,y:bounds.midY-380,width:min(850,bounds.width),
                            height:min(760,max(200,bounds.height-48)))
            page=WKWebView(frame:NSRect(origin:.zero,size:rect.size),configuration:configuration)
            panel=DraftPanel(contentRect:rect,styleMask:[.titled,.closable,.miniaturizable,.resizable],
                           backing:.buffered,defer:false)
            super.init()
            panel.isReleasedWhenClosed=false
            panel.minSize=NSSize(width:430,height:320)
            panel.setFrame(panel.constrainFrameRect(panel.frame,to:parent.screen),display:false)
            panel.title=host.strings["multiDocument"] ?? host.title
            panel.contentView=page
            panel.delegate=self
            page.uiDelegate=self
            page.navigationDelegate=self
            panel.makeFirstResponder(page)
        }
        func webView(_ view:WKWebView,decidePolicyFor action:WKNavigationAction,
                     decisionHandler:@escaping (WKNavigationActionPolicy)->Void) {
            let blank=view===page && action.targetFrame?.isMainFrame==true &&
                action.request.url?.absoluteString=="about:blank"
            decisionHandler(blank ? .allow : .cancel)
        }
        func webView(_ view:WKWebView,runOpenPanelWith parameters:WKOpenPanelParameters,
                     initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping ([URL]?)->Void) {
            completionHandler(nil)
        }
        func windowShouldClose(_ sender:NSWindow)->Bool {
            guard let host,sender===panel,host.detached===self,!joining else {return false}
            joining=true
            Task { [weak self,weak host] in
                guard let self,let host,host.detached===self else {return}
                let ok=await host.call("return globalThis.letterTabs?.rejoin()===true",[:])
                self.joining=false
                guard host.detached===self else {return}
                if ok {self.finish()} else {NSSound.beep()}
            }
            return false
        }
        func webViewDidClose(_ view:WKWebView) {
            if page===view {finish()}
        }
        func finish() {
            guard let host,host.detached===self else {return}
            host.detached=nil
            panel.delegate=nil
            page.uiDelegate=nil
            page.navigationDelegate=nil
            panel.close()
            if let owner=host.window,owner.isVisible,host.presentingTools {
                owner.makeKeyAndOrderFront(nil)
                owner.makeFirstResponder(host.web)
            }
        }
    }

    private func restoreCenter() {
        guard let current=toolSurface else { return }
        detached?.finish()
        current.restore()
        toolSurface=nil
        opening=false
        guard let window,visible,window.contentViewController === current.controller else { return }
        let frame=window.frame
        window.contentViewController=center.viewController
        window.setFrame(frame,display:true)
        window.title=strings["center"] ?? title
        render()
        center.focus()
    }

    private func presentTool(_ id: String) {
        let labels=["smart":"smartFormat","batch":"batchGenerate","tabs":"multiDocument"]
        guard let label=labels[id],let window,let web,firstSnapshot,!returning,!presentingTools,
              window.attachedSheet == nil,window.contentViewController === center.viewController else { return }
        guard let pane=ToolSurface(web,window,id) else { warn("editorFailed");return }
        let epoch=generation,frame=window.frame
        opening=true
        toolSurface=pane
        window.contentViewController=pane.controller
        window.setFrame(frame,display:true)
        window.title=strings[label] ?? title
        window.makeFirstResponder(web)
        Task { [weak self] in
            guard let self,epoch == self.generation,self.toolSurface === pane else { return }
            let ok=await self.call("return (await window.letterDocumentCenter.action('tool',id))===true",["id":id])
            guard epoch == self.generation,self.toolSurface === pane else { return }
            self.restoreCenter()
            if !ok { self.warn("editorFailed") }
            self.dispatchPending()
        }
    }

    private func command(_ action: String, _ value: String) {
        guard visible, !busy, valid else { return }
        if action == "tool" { presentTool(value);return }
        if action == "pick" { pick();return }
        if action == "open", value.hasPrefix("x-") {
            let id = String(value.dropFirst(2))
            guard allowed.contains(id) else { return }
            if missing.contains(id) { pick();return }
            open(nil, id:id)
            return
        }
        guard ["open","resume","clear","favorite","language","theme","create"].contains(action) else { return }
        if action == "clear" { userClearing = true }
        let current = generation
        Task { [weak self] in
            guard let self, current == self.generation else { return }
            let ok = await self.call("return (await window.letterDocumentCenter.action(action,value)) !== false",
                                     ["action":action,"value":value])
            if action == "clear" { self.userClearing = false }
            if !ok, self.visible, self.valid { self.render() }
        }
    }

    private func pick() {
        guard let window, window.attachedSheet == nil, !busy else { return }
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = false
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.resolvesAliases = false
        panel.allowedContentTypes = ["json","docx","dotx","txt","md","pdf","ofd"].compactMap {
            UTType(filenameExtension:$0)
        }
        panel.title = strings["openFile"] ?? "打开文件"
        let epoch = generation
        panel.beginSheetModal(for:window) { [weak self, weak window] response in
            guard response == .OK, let url = panel.url else { return }
            // AppKit can deliver OK while this very picker is still the
            // attached sheet. Defer only its selection, never a Finder/drop
            // request, then recheck the owner, page and all modal guards.
            DispatchQueue.main.async { [weak self, weak window] in
                guard let self, let window, self.window === window,
                      self.generation == epoch, self.valid, self.visible,
                      self.firstSnapshot, window.isVisible else { return }
                self.receiveSelection(url)
            }
        }
    }

    func receiveSelection(_ url: URL) {
        guard url.isFileURL, !opening, !returning, pendingURL == nil,
              window?.attachedSheet == nil else { NSSound.beep();return }
        guard readyForFiles else { pendingURL = url;return }
        guard visible, firstSnapshot else {
            // A Finder open in an existing session must pass the same save,
            // IME and replacement checks as a user returning to the center.
            pendingURL = url
            goHome()
            return
        }
        guard !busy else { pendingURL = url;return }
        open(url, id:nil)
    }

    private func dispatchPending() {
        if let url = pendingURL, !opening, !returning, !visible || !busy {
            pendingURL = nil
            receiveSelection(url)
        }
    }

    private func open(_ source: URL?, id: String?) {
        guard !opening, visible, valid else { return }
        opening = true
        render()
        let epoch = generation
        selectionTask = Task { [weak self] in
            guard let self else { return }
            defer {
                if self.generation == epoch {
                    self.library.discardPending()
                    self.opening = false
                    self.render()
                }
            }
            do {
                let url: URL
                if let id { url = try await self.library.resolve(id) }
                else if let source { url = source }
                else { return }
                try await self.library.preflight(url)
                let data = try await self.library.approvedBytes(url,id:id)
                guard self.visible, self.valid, !Task.isCancelled, epoch == self.generation else { return }
                let ok: Bool
                switch url.pathExtension.lowercased() {
                case "pdf":
                    try self.pdf.presentApproved(data)
                    ok = true
                case "ofd": ok = await self.ofd.presentApproved(data)
                default:
                    let token = self.transfers.offerForCenter(data)
                    defer { self.transfers.finishCenterRead(token) }
                    ok = await self.reply(["transfer":token,"name":url.lastPathComponent,"size":data.count])
                }
                guard self.valid, !Task.isCancelled, self.generation == epoch else { return }
                guard ok else { self.warn("openFailed");return }
                await self.remember(url, epoch:epoch)
            } catch {
                guard self.generation == epoch else { return }
                if let id, !(await self.library.check(id)) {
                    self.missing.insert(id);self.warn("missingFile")
                } else { self.warn("openFailed") }
            }
        }
    }

    private func noteReader(_ url: URL, panel: CenterLocalFiles.PanelChoice? = nil) {
        guard !opening, readyForFiles, valid else { return }
        let epoch = generation
        opening = true
        Task { [weak self] in
            guard let self else { return }
            await self.remember(url,epoch:epoch,panel:panel)
            if self.generation == epoch { self.opening = false;self.render() }
        }
    }

    private func remember(_ url: URL, epoch: UInt, panel: CenterLocalFiles.PanelChoice? = nil) async {
        do {
            let metadata = try await library.record(url,panel:panel)
            guard generation == epoch, valid else { return }
            if !(await reply(["record":metadata])) { warn("storeWarning") }
        } catch { warn("storeWarning") }
    }

    private func warn(_ key: String) {
        if visible {
            snapshot["notice"] = strings[key] ?? "无法打开，请检查文件并重试。"
            render()
        } else if valid {
            web?.callAsyncJavaScript("notify(text)", arguments:["text":strings[key] ?? "最近文档记录未保存，原件未更改。"],
                                     in:nil, in:.page, completionHandler:nil)
        }
    }

    private func cover(id: String, version: String) async -> NSImage? {
        guard visible, !Task.isCancelled, valid, let web else { return nil }
        if id.hasPrefix("x-") {
            let key = String(id.dropFirst(2))
            guard allowed.contains(key), !missing.contains(key) else { return nil }
            return await library.thumbnail(key)
        }
        return await withCheckedContinuation { continuation in
            web.callAsyncJavaScript("return await window.letterDocumentCenter.image(id,version)",
                                    arguments:["id":id,"version":version],in:nil,in:.page) { [weak self] answer in
                guard self?.visible == true, let text = try? answer.get() as? String,
                      text.utf8.count <= 1_200_000, let comma = text.firstIndex(of:","),
                      ["data:image/jpeg;base64","data:image/png;base64","data:image/webp;base64"].contains(String(text[..<comma])),
                      let bytes = Data(base64Encoded:String(text[text.index(after:comma)...])),
                      let image = NSImage(data:bytes), image.size.width <= 1280, image.size.height <= 1280 else {
                    continuation.resume(returning:nil);return
                }
                continuation.resume(returning:image)
            }
        }
    }
}
