import AppKit
import WebKit

@MainActor final class DocumentWindow: NSWindowController, NSWindowDelegate, NSMenuItemValidation, WKScriptMessageHandlerWithReply {
    private let editor = LetterApp()
    private let id = UUID().uuidString
    private var documentMenu: NSMenu?
    private var ready = false, closing = false, released = false
    private var loadID = UUID()
    private var documentModel: OfficeDocument? { document as? OfficeDocument }
    var web: WKWebView { editor.web }
    private(set) lazy var focus = EditorToolbar(host:self)
    var saveStatus: String {
        guard let doc = documentModel else { return "" }
        return doc.saves.status(doc.content.generation, edited:doc.isDocumentEdited || doc.content.pending,
                                bound:doc.fileURL != nil, recovered:doc.autosavedContentsFileURL != nil)
    }
    func statusChanged() {
        if focus.active {focus.reflect(saveStatus)}
        else if ready && !editor.wordDirty && window?.subtitle != saveStatus {window?.subtitle = saveStatus}
    }
#if DOCUMENT_SESSION_FIXTURE
    var checkReady: Bool { ready }
    var checkWeb: WKWebView { web }
    func evaluate(_ script: String, _ arguments: [String: Any] = [:]) async throws -> Any {
        try await call(script, arguments)
    }
#endif
    var documentIsEdited: Bool { documentModel?.isDocumentEdited == true }

    init() { super.init(window: nil) }
    required init?(coder: NSCoder) { fatalError("No nib") }

    func mount() {
        editor.documentWindow = self
        editor.applicationDidFinishLaunching(Notification(name: NSApplication.didFinishLaunchingNotification))
    }

    func configure(_ config: WKWebViewConfiguration, menu: NSMenu) {
        self.documentMenu = menu
        let c = config.userContentController
        c.addScriptMessageHandler(self, contentWorld: .page, name: "documentSession")
        c.addUserScript(WKUserScript(source: "window.letterDocumentID='\(id)';",
                                     injectionTime: .atDocumentStart, forMainFrameOnly: true))
        if let url = Bundle.main.url(forResource:"EditorFocus",withExtension:"css"),
           let css = try? String(contentsOf:url,encoding:.utf8),
           let bytes = try? JSONEncoder().encode(css), let literal = String(data:bytes,encoding:.utf8) {
            let script = "(()=>{const s=document.createElement('style');s.textContent="+literal+";document.head.append(s)})();"
            c.addUserScript(WKUserScript(source:script,injectionTime:.atDocumentEnd,forMainFrameOnly:true))
        }
        for name in ["EditorFocus","EditorSession"] {
            if let url = Bundle.main.url(forResource: name, withExtension: "js"),
               let source = try? String(contentsOf: url, encoding: .utf8) {
                c.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
            }
        }
    }

    func attach(_ host: NSWindow) {
        host.isReleasedWhenClosed = false
        host.tabbingIdentifier = "com.xxtx.letter-assistant.draft"
        host.tabbingMode = .automatic
        host.isRestorable = true
        host.isExcludedFromWindowsMenu = false
        self.window = host
        shouldCloseDocument = true
        host.delegate = self
        if let menu = documentMenu { DocumentMenus.complete(menu, window: self) }
        if NSApp.windows.filter({ $0.isVisible && $0.delegate is DocumentWindow }).isEmpty {
            host.setFrameUsingName("DocumentWorkspace")
        }
    }
    func windowDidBecomeMain(_ notification: Notification) {
        if let menu = documentMenu { DocumentMenus.activate(menu) }
    }
    func windowWillClose(_ notification: Notification) {
        window?.saveFrame(usingName: "DocumentWorkspace")
        if NSApp.mainMenu === documentMenu { DocumentMenus.idle() }
        dispose()
    }
    func dispose() {
        guard !released else { return }
        released = true; ready = false; loadID = UUID()
        focus.dispose()
        editor.disposeEditor()
        documentMenu = nil
    }

    // A WKContentProcess can disappear while awaiting JS. Resume the Swift
    // continuation once, and ignore any late reply after a timeout.
    func call(_ script: String, _ arguments: [String: Any] = [:]) async throws -> Any {
        guard !released else { throw DocumentIssue.unavailable }
        return try await withCheckedThrowingContinuation { continuation in
            var awaiting = true
            let failure = DispatchWorkItem {
                guard awaiting else { return }
                awaiting = false
                continuation.resume(throwing: DocumentIssue.unavailable)
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 12, execute: failure)
            web.callAsyncJavaScript(script, arguments: arguments, in: nil, in: .page) { result in
                guard awaiting else { return }
                awaiting = false; failure.cancel()
                continuation.resume(with: result)
            }
        }
    }

    func capture(version: Int) async throws -> Data {
        guard ready, !released else { throw DocumentIssue.busy }
        let token = loadID, owner = UUID().uuidString
        do {
            guard let values = try await call("return letterDoc.begin(owner,version)", ["owner":owner,"version":version]) as? [Int],
                  token == loadID, ready,
                  values.count == 2, values[0] == version, (1...DocumentData.limit).contains(values[1])
            else { throw DocumentIssue.changed }
            var bytes = Data(), length = 0
            while length < values[1] {
                guard let part = try await call("return letterDoc.next(owner)", ["owner":owner]) as? String,
                      token == loadID, ready,
                      !part.isEmpty, part.utf16.count <= DocumentData.block else { throw DocumentIssue.invalid }
                length += part.utf16.count
                guard bytes.count + part.utf8.count <= DocumentData.limit else { throw DocumentIssue.tooLarge }
                bytes.append(contentsOf: part.utf8)
            }
            guard length == values[1], try await call("return letterDoc.end(owner)", ["owner":owner]) as? Bool == true,
                  token == loadID, ready
            else { throw DocumentIssue.changed }
            return bytes
        } catch {
            if token == loadID, ready { _ = try? await call("return letterDoc.end(owner)", ["owner":owner]) }
            throw error
        }
    }

    func reload() {
        ready = false; loadID = UUID()
        if focus.active { setFocus(false) }
        web.reload()
    }
    func setFocus(_ active: Bool, photos: Bool = false, names: Bool = false) {
        guard active != focus.active else { return }
        editor.focusBody(active)
        focus.set(active, photos:photos,names:names)
    }
    func didBind() { web.evaluateJavaScript("letterDoc.bind()", completionHandler: nil) }

    private func loadDraft() async {
        guard let doc = documentModel, !released else { return }
        let token = loadID
        do {
            let bytes = doc.content.data
            if let bytes {
                var offset = 0
                while offset < bytes.count {
                    guard token == loadID else { return }
                    let (part, next) = try DocumentData.part(bytes, offset: offset)
                    _ = try await call("letterDoc.stage(part); return true", ["part": part])
                    offset = next
                }
            }
            guard token == loadID else { return }
            let result = try await call("return await letterDoc.start(hasFile,kind,variant)",
                ["hasFile": bytes != nil, "kind":doc.initialTemplate, "variant":doc.initialVariant])
            if let location=result as? [Int], location.count==2, (1...80).contains(location[0]),
               (1...2).contains(location[1]) { throw DocumentIssue.missingPicture(location[0],location[1]) }
            guard result as? Bool == true else { throw DocumentIssue.invalid }
            guard token == loadID else { return }
            ready = true
            statusChanged()
            window?.makeFirstResponder(web)
        } catch {
            guard token == loadID, !released else { return }
            present(error as? DocumentIssue ?? .invalid)
        }
    }
    func present(_ error: Error) {
#if DOCUMENT_SESSION_FIXTURE
        WindowCheck.fail("Unexpected alert: " + error.localizedDescription)
#else
        guard let window, !released else { return }
        NSAlert(error: error).beginSheetModal(for: window)
#endif
    }

    func checkBeforeClosing(_ callback: @escaping (Bool) -> Void) {
        guard !closing else { callback(false); return }
        guard !released, ready else { callback(!documentIsEdited); return }
        guard !editor.transferBusy, !focus.busy else { present(DocumentIssue.busy); callback(false); return }
        closing = true
        let expected = documentModel?.content.generation, token = loadID
        // Reload can reset the edit counter. A menu or attachment can also
        // become active while WebKit or a modal close decision is pending.
        func stillCurrent() -> Bool {
            ready && !released && loadID == token && expected != nil &&
            expected == documentModel?.content.generation && !editor.transferBusy && !focus.busy
        }
        Task { @MainActor in
            defer { closing = false }
            do {
                let reply = try await call("return await letterDoc.finishWrites()")
                guard stillCurrent(), reply as? Bool != false else { callback(false); return }
                guard let message = reply as? String else { throw DocumentIssue.changed }
                if !message.isEmpty || editor.wordDirty {
                    let alert = NSAlert()
                    alert.messageText = editor.wordDirty ? "Word 原稿有未另存的修改" : "还有内容未保存"
                    alert.informativeText = message.isEmpty ? "如需保留，请返回后另存 Word。" : message
                    alert.addButton(withTitle:"返回编辑")
                    alert.addButton(withTitle:"放弃未保存的内容")
                    if alert.runModal() != .alertSecondButtonReturn { callback(false); return }
                }
                callback(stillCurrent())
            } catch {
                if stillCurrent() { present(error) }
                callback(false)
            }
        }
    }

    @discardableResult func performCommand(_ name: String) -> Bool {
        if focus.active && ["importWord","legacy","wordLibrary","filingButton","shelfButton"].contains(name) {
            command("notify('请先返回原稿，再打开其他编辑工具。')")
            return true
        }
        switch name {
        case "focusBody": command("return await letterFocus.toggle()")
        case "focusStyle": focus.showStyles()
        case "focusClip": focus.showAttachments()
        case "fresh": DocumentMenus.newDocument()
        case "open": NSDocumentController.shared.openDocument(nil)
        case "save": if ready { documentModel?.save(nil) }
        case "systemPrint": command("return await letterDoc.print()")
        case "legacy": command("letterDoc.legacy()")
        case "portable": command("letterDoc.portable()")
        case "textMetrics": inspectText()
        case "copy":
            guard let model = documentModel else { return false }
            Task { @MainActor in
                do { DocumentMenus.newDocument(data:try await model.copySource()) }
                catch { present(error) }
            }
        default: return false
        }
        return true
    }
    @objc func menuCommand(_ sender: NSMenuItem) {
        guard let key = sender.identifier?.rawValue else { return }
        if !performCommand(key) {
            web.callAsyncJavaScript("document.getElementById(key)?.click()",arguments:["key":key],
                                     in:nil,in:.page, completionHandler:nil)
        }
    }
    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        switch item.identifier?.rawValue {
        case "focusBody": return ready && !focus.busy
        case "focusStyle": return focus.active && !focus.busy
        case "focusClip": return focus.active && !focus.busy && focus.hasAttachments
        default: return ready
        }
    }
    private func command(_ js: String) {
        guard ready else { return }
        web.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page, completionHandler: nil)
    }

    private func inspectText() {
        guard ready else { return }
        Task { @MainActor in
            do {
                guard let input = try await call("return letterDoc.inspect()") as? [String:Any],
                      let request = DocumentFonts.Request(input) else { throw DocumentIssue.unavailable }
                let response = await DocumentFonts.shared.summary(request)
                guard let window, !released else { return }
                let alert = NSAlert()
                alert.messageText = request.selection ? "选区字形检查" : "正文字形检查"
                alert.informativeText = response
                alert.addButton(withTitle: "完成")
                alert.beginSheetModal(for: window, completionHandler: nil)
            } catch { present(error) }
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor @Sendable (Any?,String?) -> Void) {
        guard !released, message.webView === web, message.frameInfo.isMainFrame,
              web.url?.standardizedFileURL == editor.page.standardizedFileURL,
              let payload = message.body as? [String:Any], let op = payload["op"] as? String else {
            replyHandler(nil,"Invalid source");return
        }
        switch op {
        case "ready":
            guard !ready else { replyHandler(nil,"Already open");return }
            Task { await loadDraft() }
        case "edited":
            guard let g = payload["generation"] as? Int, g > 0 else { replyHandler(nil,"Invalid generation");return }
            documentModel?.changed(g)
        case "openDraftSessions":
            // The recovery shelf is shared. Only send opaque live identifiers,
            // never file paths, titles, contents or a second document's marks.
            let others = NSDocumentController.shared.documents
                .flatMap { $0.windowControllers }
                .compactMap { pane -> String? in
                    guard let other = pane as? DocumentWindow, other !== self, !other.released else { return nil }
                    return other.id
                }
            replyHandler(others, nil)
            return
        case "focusBody":
            guard ready, let active = payload["active"] as? Bool, !focus.busy else {
                replyHandler(false,nil);return
            }
            setFocus(active,photos:payload["photos"] as? Bool == true,names:payload["names"] as? Bool == true)
            statusChanged()
        case "bodyStyle":
            if focus.active {focus.reflectStyle(payload)}
        case "open", "save": performCommand(op)
        case "new": performCommand("fresh")
        case "template":
            guard ready,let kind = payload["name"] as? String,let variant = payload["variant"] as? String,
                  kind.utf8.count <= 240, variant.utf8.count <= 80 else { replyHandler(nil,"Invalid type");return }
            DocumentMenus.newDocument(kind:kind,variant:variant)
        default: replyHandler(nil,"Unknown command");return
        }
        replyHandler(true,nil)
    }
}
