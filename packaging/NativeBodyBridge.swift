import AppKit
import WebKit

/// One plain body, one attached editor, one in-flight WebKit revision.
/// Registered only for the trusted local desktop page.
@MainActor final class NativeBodyBridge: NSObject, WKScriptMessageHandlerWithReply, NSWindowDelegate, NSMenuItemValidation {
    private let page: URL
    private weak var host: WKWebView?
    private weak var web: WKWebView?
    private var opening: UUID?
    private var sheet: NSPanel?
    private var side = false
    // Keep in sync with the reserved column in mac-workspace.css. The web
    // view may start after an AppKit sidebar, not at the window origin.
    private static let columnWidth: CGFloat = 420

    func attachment(for panel: NSWindow, in parent: NSWindow, proposed rect: NSRect) -> NSRect {
        guard side, panel === sheet, let view = host, view.window === parent else { return rect }
        let bounds = view.convert(view.bounds, to: nil)
        return NSRect(x: bounds.minX, y: min(bounds.maxY, rect.minY),
                      width: Self.columnWidth, height: 0)
    }
    private var input: NativeBodyInput?
    private var finder: NativeBodyFindBar?
    // Created with the sheet, never during routine app startup.
    private lazy var note = NSTextField(wrappingLabelWithString: "")
    private lazy var done = NSButton(title: "完成", target: self, action: #selector(finish))
    private lazy var copy = NSButton(title: "复制正文", target: self, action: #selector(copyText))
    private var token = UUID()
    private var id = 0
    private var revision = 0
    private var pending: Int?
    private var deadline: Task<Void, Never>?
    private var blocked = false
    private var recoveryBody: String?
    private var finishing = false
    private var closeRequested = false
    var presented: Bool { sheet != nil }
    private var pendingPDF: ((String, NSWindow) -> Void)?
    private var holdingPDF = false
    var pdfText: (String) -> String = { $0 }
    var pdfOwner: NSWindow? { holdingPDF ? sheet : nil }

    init(page: URL) {
        self.page = page.standardizedFileURL.resolvingSymlinksInPath()
        super.init()
    }

    /// Both the menu and the inline button use the same page-side IME,
    /// draft, collaboration, field visibility and rich text checks.
    func bind(to view: WKWebView, editMenu: NSMenu) {
        guard host == nil else { return }
        host = view
        let item = editMenu.addItem(withTitle: "独立编辑正文…", action: #selector(openCurrent), keyEquivalent: "e")
        item.keyEquivalentModifierMask = [.command, .option]
        item.target = self
        let split = editMenu.addItem(withTitle:"分栏编辑正文…", action:#selector(openSide), keyEquivalent:"e")
        split.keyEquivalentModifierMask = [.command, .option, .shift]
        split.target = self
    }

    // Use identical geometry checks at validation and at message delivery.
    private func supportsSide(_ view: WKWebView) -> Bool {
        view.bounds.width > 760 && view.bounds.height >= 360 && view.pageZoom == 1 && view.magnification == 1
    }

    private var canOpen: Bool {
        guard !presented, opening == nil, let host, let window = host.window,
              window.isVisible, window.attachedSheet == nil, NSApp.modalWindow == nil,
              NSApp.keyWindow == nil || NSApp.keyWindow === window,
              (window.firstResponder as? NSTextInputClient)?.hasMarkedText() != true,
              accepts(host) else { return false }
        return true
    }

    func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        guard canOpen, let host else { return false }
        return menuItem.action == #selector(openCurrent) ||
            (menuItem.action == #selector(openSide) && supportsSide(host))
    }

    @objc private func openCurrent() { requestEditor(side:false) }
    @objc private func openSide() { requestEditor(side:true) }

    private func requestEditor(side: Bool) {
        guard canOpen, let host, !side || supportsSide(host) else { return }
        let ticket = UUID()
        opening = ticket
        host.callAsyncJavaScript("return await globalThis.letterNativeBody.openCurrent(side)",
                                  arguments: ["side":side], in: nil, in: .page) { [weak self] result in
            guard let self, self.opening == ticket else { return }
            self.opening = nil
            if case .failure = result { NSSound.beep() }
        }
    }

    private func accepts(_ view: WKWebView?) -> Bool {
        guard view === host, let url = view?.url, url.isFileURL, url.host?.isEmpty != false else { return false }
        return url.standardizedFileURL.resolvingSymlinksInPath() == page
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        struct Request: Decodable {
            let id: Int
            let start: Int
            let count: Int
        }
        guard #available(macOS 14.0, *), !presented, message.name == "nativeBody", message.frameInfo.isMainFrame,
              let view = message.webView, accepts(view), let parent = view.window,
              parent.attachedSheet == nil, parent.isVisible,
              let body = message.body as? [String: Any], let action = body["key"] as? String,
              action == "open" || (action == "openSide" && supportsSide(view)),
              body.count == 5, let text = body["text"] as? String,
              text.utf16.count <= NativeBodyDelta.bodyLimit, !text.contains("\r"), !text.contains("\0"),
              let info = try? JSONSerialization.data(withJSONObject: body.filter { $0.key != "text" }),
              let msg = try? JSONDecoder().decode(Request.self, from: info), msg.id > 0 else {
            replyHandler(false, nil)
            return
        }
        let editor = NativeBodyInput(usingTextLayoutManager: true)
        let nonce = UUID()
        guard editor.load(session: msg.id, text: text, selection: NSRange(location: msg.start, length: msg.count),
                          send: { [weak self] delta in
                              guard let self, token == nonce else { return }
                              publish(delta)
                          }) else {
            replyHandler(false, nil)
            return
        }
        web = view
        id = msg.id
        token = nonce
        input = editor
        editor.evidence.report={ [weak self] seq,action,metrics in
            DispatchQueue.main.async { [weak self] in
                guard let self,self.token==nonce, !self.blocked,let view=self.web,self.accepts(view) else{return}
                view.callAsyncJavaScript("globalThis.letterNativeBody?.hintReceipt?.(sid,seq,action,metrics)",
                    arguments:["sid":self.id,"seq":seq,"action":action.rawValue,"metrics":metrics],in:nil,in:.page,completionHandler:nil)
            }
        }
        blocked = false
        finishing = false
        closeRequested = false
        revision = 0
        pending = nil
        editor.onProblem = { [weak self, weak editor] reason in
            guard let self, token == nonce else { return }
            if editor?.failure != nil { stop() } else { status(reason, warning: true) }
        }
        side = action == "openSide"
        present(editor, in: parent)
        replyHandler(true, nil)
    }

    private func present(_ editor: NativeBodyInput, in parent: NSWindow) {
        let width = side ? Self.columnWidth - 24 : min(560, max(400, (parent.contentLayoutRect.width * 0.44).rounded()))
        let height = side ? max(260, min(850, (host?.bounds.height ?? 400) - 56))
                          : min(610, max(300, parent.contentLayoutRect.height - 100))
        let panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: width, height: height),
                            styleMask: side ? [.titled] : [.titled, .resizable], backing: .buffered, defer: false)
        panel.title = "编辑正文"
        panel.isReleasedWhenClosed = false
        panel.hidesOnDeactivate = false
        panel.contentMinSize = NSSize(width: 380, height: 260)
        panel.delegate = self
        sheet = panel
        let root = NSView(frame: NSRect(x: 0, y: 0, width: width, height: height))
        panel.contentView = root
        let search = NativeBodyFindBar(editor) { [weak self] text in
            guard let self, !blocked, !finishing else { return }
            status(text)
        }
        finder = search
        let title = search.row
        let scroll = NSScrollView()
        scroll.borderType = .bezelBorder
        scroll.hasVerticalScroller = true
        scroll.hasHorizontalScroller = false
        scroll.autohidesScrollers = true
        editor.isHorizontallyResizable = false
        editor.isVerticallyResizable = true
        editor.minSize = NSSize(width: 0, height: 100)
        editor.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
        editor.autoresizingMask = [.width]
        editor.textContainer?.containerSize = NSSize(width: width - 36, height: CGFloat.greatestFiniteMagnitude)
        editor.textContainer?.widthTracksTextView = true
        editor.textContainerInset = NSSize(width: 13, height: 12)
        editor.font = .systemFont(ofSize: 17)
        editor.textColor = .textColor
        editor.backgroundColor = .textBackgroundColor
        editor.inlinePredictionType = .no
        editor.isAutomaticQuoteSubstitutionEnabled = false
        editor.isAutomaticDashSubstitutionEnabled = false
        editor.isAutomaticTextReplacementEnabled = false
        editor.isAutomaticSpellingCorrectionEnabled = false
        editor.isAutomaticLinkDetectionEnabled = false
        editor.isContinuousSpellCheckingEnabled = false
        editor.isGrammarCheckingEnabled = false
        editor.usesFindPanel = false
        editor.setAccessibilityLabel("文稿正文")
        scroll.documentView = editor
        note.font = .systemFont(ofSize: 12)
        note.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        note.setContentHuggingPriority(.init(230), for: .horizontal)
        status(pdfText("⌘ ↩  完成编辑"))
        copy.isHidden = true
        done.title = "完成"
        done.isEnabled = true
        done.keyEquivalent = "\r"
        done.keyEquivalentModifierMask = .command
        let controls = NSStackView(views: [copy, done])
        controls.spacing = 8
        controls.distribution = .fill
        for button in [copy, done] {
            button.setContentHuggingPriority(.required, for: .horizontal)
        }
        for item in [title, scroll, note, controls] as [NSView] {
            item.translatesAutoresizingMaskIntoConstraints = false
            root.addSubview(item)
        }
        NSLayoutConstraint.activate([
            title.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: 18),
            title.trailingAnchor.constraint(equalTo: root.trailingAnchor, constant: -18),
            title.topAnchor.constraint(equalTo: root.topAnchor, constant: 15),
            scroll.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: 16),
            scroll.trailingAnchor.constraint(equalTo: root.trailingAnchor, constant: -16),
            scroll.topAnchor.constraint(equalTo: title.bottomAnchor, constant: 12),
            scroll.bottomAnchor.constraint(equalTo: controls.topAnchor, constant: -14),
            note.leadingAnchor.constraint(equalTo: scroll.leadingAnchor, constant: 2),
            note.trailingAnchor.constraint(equalTo: controls.leadingAnchor, constant: -10),
            note.centerYAnchor.constraint(equalTo: controls.centerYAnchor),
            controls.trailingAnchor.constraint(equalTo: scroll.trailingAnchor),
            controls.bottomAnchor.constraint(equalTo: root.bottomAnchor, constant: -16)
        ])
        root.layoutSubtreeIfNeeded()
        editor.setFrameSize(scroll.contentSize)
        panel.initialFirstResponder = editor
        parent.beginSheet(panel)
        panel.makeFirstResponder(editor)
        editor.scrollRangeToVisible(editor.selectedRange())
        editor.observeViewport(scroll.contentView)
    }

    private func status(_ text: String, warning: Bool = false) {
        note.textColor = warning ? .systemRed : .secondaryLabelColor
        note.stringValue = text
    }

    // Only an edit can negotiate a suggestion. Completion is optional
    // metadata; never retry an edit or turn a malformed hint into a failure.
    static func receipt(_ value: Any?, offers: Bool) -> (ok: Bool, hint: [String: Any]?) {
        let pair = offers ? value as? [Any] : nil
        guard pair == nil || pair?.count == 2, let flag = (pair?.first ?? value) as? NSNumber,
              CFGetTypeID(flag) == CFBooleanGetTypeID(), flag.boolValue else { return (false, nil) }
        return (true, pair?[1] as? [String: Any])
    }

    private func call(_ body: String, _ args: [String: Any], offers: Bool = false,
                      then: @escaping (Bool, [String: Any]?) -> Void) {
        guard let web, accepts(web) else { then(false, nil); return }
        let current = token
        let op = UUID()
        operation = op
        deadline?.cancel()
        deadline = Task { [weak self] in
            do { try await Task.sleep(nanoseconds: 10_000_000_000) } catch { return }
            guard let self, current == token, operation == op else { return }
            operation = nil
            then(false, nil)
        }
        web.callAsyncJavaScript(body, arguments: args, in: nil, in: .page) { [weak self] result in
            guard let self, current == token, operation == op else { return }
            operation = nil
            deadline?.cancel()
            deadline = nil
            guard case .success(let value) = result, accepts(web) else { then(false, nil); return }
            let receipt = Self.receipt(value, offers: offers)
            then(receipt.ok, receipt.hint)
        }
    }
    private var operation: UUID?

    private func publish(_ delta: [String: Any]) {
        guard !blocked, !finishing, pending == nil, let seq = delta["revision"] as? Int,
              seq == revision + 1, delta["id"] as? Int == id else { stop(); return }
        pending = seq
        let request = input?.hintToken
        let script = request == nil ? "return globalThis.letterNativeBody.apply(delta)" : """
        const api=globalThis.letterNativeBody;
        return typeof api.applyWithOffer==='function' ? api.applyWithOffer(delta,true) : api.apply(delta)===true;
        """
        call(script, ["delta": delta], offers: request != nil) { [weak self] ok, hint in
            guard let self, !blocked else { return }
            guard ok, pending == seq, let input else { stop(); return }
            pending = nil
            revision = seq
            // Acknowledge may synchronously publish a queued second edit.
            guard input.acknowledge(session: id, revision: seq) else { stop(); return }
            if closeRequested && pending == nil { finish(); return }
            if let request = pendingPDF, pending == nil {
                pendingPDF = nil
                guard sheet?.isKeyWindow == true, sheet?.attachedSheet == nil else {
                    status(pdfText("窗口已切换，请重新导出 PDF。"))
                    return
                }
                status(pdfText("⌘ ↩  完成编辑"))
                requestPDF(request)
                return
            }
            guard !blocked, !finishing, !closeRequested, pending == nil, revision == seq,
                  let request else { return }
            input.presentHint(hint, token: request, revision: seq)
        }
    }

    // A document sheet already owns the parent. Wait for the last edit
    // (including any queued IME commit), then keep the editor and undo
    // stack in place while its own save panel is active.
    func requestPDF(_ present: @escaping (String, NSWindow) -> Void) {
        guard !blocked, !finishing, !closeRequested, !holdingPDF, pendingPDF == nil,
              let web, accepts(web), let input, let sheet, sheet.sheetParent === web.window,
              sheet.attachedSheet == nil, sheet.isKeyWindow else { return }
        guard !input.hasMarkedText(), finder?.composing != true else {
            status(pdfText("请先确认或取消正在输入的文字。"))
            return
        }
        input.discardHint()
        if pending != nil {
            pendingPDF = present
            status(pdfText("正在同步最后一笔…"))
            return
        }
        guard input.canLeave else { return }
        holdingPDF = true
        input.isEditable = false
        done.isEnabled = false
        let session = token
        web.callAsyncJavaScript("return await globalThis.letterNativeBody.preparePDF(sid, seq)",
            arguments:["sid":id,"seq":revision], in:nil, in:.page) { [weak self, weak sheet] result in
            guard let self, session == token, holdingPDF else { return }
            guard let sheet, sheet === self.sheet, accepts(self.web),
                  case .success(let value) = result, let title = value as? String else {
                endPDF()
                return
            }
            present(title, sheet)
        }
    }

    func endPDF() {
        guard holdingPDF else { return }
        holdingPDF = false
        guard !blocked, !finishing else { return }
        input?.isEditable = true
        done.isEnabled = true
        status(pdfText("⌘ ↩  完成编辑"))
    }

    // A new page can reuse a numeric session ID. Never send a late patch
    // or a detach into it. Keep the old text copyable until the user closes.
    func pageLost() {
        opening = nil
        guard presented else { return }
        token = UUID()
        web = nil
        stop()
    }

    private func stop() {
        // Focus changes and a second interruption must not recapture an
        // unverified value after TextKit has changed its marked range.
        if !blocked { recoveryBody = input?.confirmedBodyForRecovery() }
        input?.discardHint()
        blocked = true
        pendingPDF = nil
        holdingPDF = false
        closeRequested = false
        finishing = false
        pending = nil
        deadline?.cancel()
        operation = nil
        finder?.disable()
        input?.isEditable = false
        copy.isEnabled = recoveryBody != nil
        status(recoveryBody == nil ? "无法核实正文，请保留此窗口。" : "同步中断。可复制已确认的正文。", warning: true)
        done.title = "关闭…"
        done.isEnabled = true
        done.keyEquivalent = ""
        copy.isHidden = false
    }

    @objc private func copyText() {
        guard blocked, !finishing, let recoveryBody else { return }
        NSPasteboard.general.clearContents()
        let saved = NSPasteboard.general.setString(recoveryBody, forType: .string)
        status(saved ? "正文已复制，未强行覆盖原稿。" : "复制失败，请先保留文字。", warning: !saved)
    }

    @objc private func finish() {
        guard !finishing, !holdingPDF, let input, let sheet else { return }
        pendingPDF = nil
        input.discardHint()
        if blocked {
            let alert = NSAlert()
            alert.messageText = "关闭正文编辑窗口？"
            alert.informativeText = recoveryBody == nil
                ? "无法核实正在输入的文字。请保留窗口，关闭会丢失未同步的修改。"
                : "未同步的修改会丢失。请先复制需要保留的文字。"
            alert.addButton(withTitle: "继续保留")
            alert.addButton(withTitle: "放弃未同步的修改")
            alert.beginSheetModal(for: sheet) { [weak self] answer in
                if answer == .alertSecondButtonReturn { self?.detach() }
            }
            return
        }
        guard !input.hasMarkedText(), finder?.composing != true else {
            status("请先确认或取消正在输入的文字。")
            return
        }
        guard pending == nil else { closeRequested = true; status("正在同步最后一笔…"); return }
        guard input.canLeave else { stop(); return }
        finishing = true
        input.isEditable = false
        done.isEnabled = false
        let selection = input.selectedRange()
        call("return globalThis.letterNativeBody.finish(sid, seq, start, count)",
             ["sid": id, "seq": revision, "start": selection.location, "count": selection.length]) { [weak self] ok, _ in
            if ok { self?.close() } else { self?.stop() }
        }
    }

    private func detach() {
        guard blocked, !finishing else { return }
        finishing = true
        done.isEnabled = false
        call("return globalThis.letterNativeBody.detach(sid)", ["sid": id]) { [weak self] _, _ in self?.close() }
    }

    private func close() {
        opening = nil
        token = UUID()
        deadline?.cancel()
        deadline = nil
        operation = nil
        finder = nil
        recoveryBody = nil
        input?.endSession()
        if let sheet { sheet.sheetParent?.endSheet(sheet) }
        sheet = nil
        side = false
        web?.window?.makeFirstResponder(web)
        input = nil
        web = nil
    }

    func windowDidResignKey(_ notification: Notification) { input?.discardHint() }
    func windowDidResize(_ notification: Notification) { input?.discardHint() }
    func windowShouldClose(_ sender: NSWindow) -> Bool { finish(); return false }

    #if LETTER_TEST_FIXTURES
    var fixtureDoneButton: NSButton { done }
    var fixtureFinder: NativeBodyFindBar? { finder }
    var fixtureView: NativeBodyInput? { input }
    var fixtureSheet: NSPanel? { sheet }
    var fixtureSplit: Bool { side }
    var fixtureRevision: Int { revision }
    var fixtureBlocked: Bool { blocked }
    func fixtureDone() { done.performClick(nil) }
    func fixtureRelease() { if blocked { detach() } }
    #endif
}

/// One private query per sheet. Explicit navigation only, with no global
/// find pasteboard, recent searches, document changes or WebKit round trips.
@MainActor final class NativeBodyFindBar: NSObject, NSTextFieldDelegate {
    let row = NSStackView()
    let query = NSTextField()
    let show = NSButton()
    let previous = NSButton()
    let next = NSButton()
    let done = NSButton()
    private let heading = NSTextField(labelWithString: "正文")
    private let hint = NSTextField(labelWithString: "纯文本  ·  确认输入后同步到预览")
    private weak var input: NativeBodyInput?
    private let report: (String) -> Void

    init(_ input: NativeBodyInput, report: @escaping (String) -> Void) {
        self.input = input
        self.report = report
        super.init()
        heading.font = .systemFont(ofSize: 16, weight: .semibold)
        hint.font = .systemFont(ofSize: 12)
        hint.textColor = .secondaryLabelColor
        hint.lineBreakMode = .byTruncatingTail
        query.placeholderString = "在正文中查找"
        query.setAccessibilityLabel("查找正文")
        query.delegate = self
        for field in [hint, query] {
            field.setContentHuggingPriority(.init(230), for: .horizontal)
            field.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        }
        func button(_ b: NSButton, _ title: String, _ action: Selector, _ key: String, _ tip: String) {
            b.title = title
            b.bezelStyle = .rounded
            b.setContentHuggingPriority(.required, for: .horizontal)
            b.target = self
            b.action = action
            b.keyEquivalent = key
            if !key.isEmpty { b.keyEquivalentModifierMask = .command }
            b.toolTip = tip
        }
        button(show, "查找…", #selector(openSearch), "f", "查找正文（⌘F）")
        button(previous, "上一处", #selector(step(_:)), "g", "查找上一处（⇧⌘G）")
        previous.keyEquivalentModifierMask = [.command, .shift]
        button(next, "下一处", #selector(step(_:)), "g", "查找下一处（⌘G）")
        button(done, "收起", #selector(hideSearch), "", "返回正文（Esc）")
        row.orientation = .horizontal
        row.distribution = .fill
        row.alignment = .centerY
        row.spacing = 6
        row.detachesHiddenViews = true
        for view in [heading, hint, show, query, previous, next, done] as [NSView] {
            row.addArrangedSubview(view)
        }
        reveal(false)
    }

    var composing: Bool { (query.currentEditor() as? NSTextView)?.hasMarkedText() == true }

    func disable() {
        for control in [query, show, previous, next, done] as [NSControl] { control.isEnabled = false }
    }

    private func reveal(_ visible: Bool) {
        for view in [heading, hint, show] as [NSView] { view.isHidden = visible }
        for view in [query, previous, next, done] as [NSView] { view.isHidden = !visible }
        row.layoutSubtreeIfNeeded()
    }

    @objc private func openSearch() {
        guard let input, input.canLeave, input.isEditable, let window = input.window else { return }
        reveal(true)
        guard window.makeFirstResponder(query) else { reveal(false); return }
        query.selectText(nil)
        report("回车查找下一处  ·  Esc 返回正文")
    }

    @objc private func hideSearch() {
        guard !composing, let input, input.isEditable, input.window?.makeFirstResponder(input) == true else { return }
        reveal(false)
        input.scrollRangeToVisible(input.selectedRange())
        report("⌘ ↩  完成编辑")
    }

    @objc private func step(_ sender: NSButton) {
        guard !query.isHidden, !composing, let input, input.isEditable, input.canLeave,
              let body = input.textStorage?.mutableString else { return }
        let text = query.stringValue
        guard !text.isEmpty else { report("请输入要查找的内容。"); return }
        guard let hit = NativeBodyFind.match(text, in: body, from: input.selectedRange(),
                                            backwards: sender === previous) else {
            report("正文中没有匹配的文字。")
            return
        }
        input.setSelectedRange(hit)
        input.scrollRangeToVisible(hit)
        report("已选中匹配文字  ·  Esc 返回正文")
    }

    func control(_ control: NSControl, textView: NSTextView, doCommandBy selector: Selector) -> Bool {
        guard control === query, !textView.hasMarkedText() else { return false }
        switch selector {
        case #selector(NSResponder.insertNewline(_:)): step(next)
        case #selector(NSResponder.cancelOperation(_:)): hideSearch()
        default: return false
        }
        return true
    }
}
