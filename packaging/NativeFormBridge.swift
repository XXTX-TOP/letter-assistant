import AppKit
import WebKit

/// Presents a focused AppKit field at its measured position in this window.
/// The document and its formatting remain owned by the existing editor.
@MainActor final class NativeFormBridge: NSObject, WKScriptMessageHandler {
    private let page: URL
    private weak var web: WKWebView?
    private var overlay: NSView?
    private var active: Edit?
    private var pending = 0
    private var recovery: [Edit] = []
    private var showingRecovery = false
    private weak var toggleItem: NSMenuItem?
    private var changingMode = false
    private var navigation = UUID()

    private final class Edit {
        let id: String
        let label: String
        var next = 0
        var outstanding = 0
        var acceptedSeq = 0
        var predictionField: String?
        var recoveryChecked = false
        var accepted: String
        var latest: String
        var failed = false
        init(_ id: String, _ label: String, _ value: String) {
            self.id = id
            self.label = label
            accepted = value
            latest = value
        }
    }

    init(page: URL) { self.page = page.standardizedFileURL.resolvingSymlinksInPath() }
    func bind(to web: WKWebView, editMenu: NSMenu) {
        self.web = web
        let item = editMenu.addItem(withTitle: "原位使用 Mac 输入控件", action: #selector(toggleFields), keyEquivalent: "")
        item.target = self
        item.state = .on
        toggleItem = item
    }

    @objc private func toggleFields() {
        guard !changingMode, !blocksClose, active == nil, let item = toggleItem,
              let view = web, accepts(view) else { NSSound.beep(); return }
        let enable = item.state != .on
        let generation = navigation
        changingMode = true
        view.callAsyncJavaScript("return window.letterFormFields.setEnabled(enable)",
                                 arguments: ["enable":enable], in:nil, in:.page) { [weak self] result in
            guard let self, generation == self.navigation else { return }
            self.changingMode = false
            if case .success(let answer) = result, answer as? Bool == true {
                self.toggleItem?.state = enable ? .on : .off
            } else { NSSound.beep() }
        }
    }

    private func release(_ id: String, in view: WKWebView) {
        guard accepts(view) else { return }
        view.callAsyncJavaScript("return window.letterFormFields.release(session)",
                                 arguments:["session": id], in:nil, in:.page, completionHandler:nil)
    }
    private func accepts(_ view: WKWebView) -> Bool {
        guard view === web, let url = view.url, url.isFileURL, url.host?.isEmpty != false else { return false }
        return url.standardizedFileURL.resolvingSymlinksInPath() == page
    }
    private var marking: Bool {
        if #available(macOS 14, *) { return (overlay as? NativeFormControl)?.isComposing == true }
        return false
    }
    var blocksClose: Bool { marking || pending > 0 || !recovery.isEmpty }
    private func dismiss() {
        let old = overlay
        overlay = nil
        active = nil
        if #available(macOS 14, *) { (old as? NativeFormControl)?.retire() }
        old?.removeFromSuperview()
    }
    func pageLost() {
        navigation = UUID()
        changingMode = false
        toggleItem?.state = .on
        let previous = active
        dismiss()
        if let previous { recoverIfNeeded(previous) }
    }
    // A rejected write must never be redirected into the next draft. Recovery
    // stays local and requires an explicit choice before copying or discarding.
    private func recoverIfNeeded(_ edit: Edit) {
        edit.failed = true
        guard !edit.recoveryChecked else { return }
        edit.recoveryChecked = true
        guard !edit.accepted.utf16.elementsEqual(edit.latest.utf16) else { return }
        recovery.append(edit)
        showRecovery()
    }
    private func showRecovery() {
        guard !showingRecovery, let item = recovery.first, let parent = web?.window else { return }
        showingRecovery = true
        let alert = NSAlert()
        alert.messageText = "“" + item.label + "”有未同步的修改"
        alert.informativeText = "原稿或编辑状态已变化。请复制并保留刚输入的内容，核对原稿后再粘贴。"
        alert.addButton(withTitle: "复制未同步内容")
        alert.addButton(withTitle: "放弃未同步修改").hasDestructiveAction = true
        alert.beginSheetModal(for: parent) { [weak self] response in
            guard let self, self.recovery.first === item else { return }
            self.showingRecovery = false
            if response == .alertFirstButtonReturn {
                let pasteboard = NSPasteboard.general
                pasteboard.clearContents()
                guard pasteboard.setString(item.latest, forType:.string) else {
                    self.showRecovery()
                    return
                }
            } else if response != .alertSecondButtonReturn {
                self.showRecovery()
                return
            }
            self.recovery.removeFirst()
            self.showRecovery()
        }
    }
    static func frame(_ message: [String:Any], in bounds: NSRect, flipped: Bool) -> NSRect? {
        guard let viewport = message["viewport"] as? [String:Double],
              let rect = message["rect"] as? [String:Double],
              let w = viewport["w"], let h = viewport["h"], w >= 1, h >= 1,
              let x = rect["x"], let y = rect["y"], let width = rect["w"], let height = rect["h"],
              [x,y,width,height,w,h].allSatisfy({ $0.isFinite }),
              x >= 0, y >= 0, width >= 8, height >= 8, x + width <= w, y + height <= h,
              !bounds.isEmpty else { return nil }
        let dx = bounds.width / w, dy = bounds.height / h
        guard (0.25...4).contains(dx), abs(dx - dy) < 0.025 else { return nil }
        return NSRect(x: bounds.minX + x * dx, y: bounds.minY + (flipped ? y : h - y - height) * dy,
                      width: width * dx, height: height * dy)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard #available(macOS 14, *), message.name == "letterFormFields", message.frameInfo.isMainFrame,
              let view = message.webView, accepts(view), let data = message.body as? [String:Any],
              let session = data["session"] as? String, UUID(uuidString: session) != nil,
              let op = data["op"] as? String else { return }
        // Suggestions carry no geometry. A stale or malformed reply must
        // never pass through the frame rejection / field release path.
        if op == "suggest" {
            guard let edit = active, edit.id == session, !edit.failed, !marking,
                  !changingMode, recovery.isEmpty else { return }
            if data["prediction"] != nil {
                guard let role = edit.predictionField,
                      let fields = data["prediction"] as? [String:String], fields["field"] == role else { return }
            }
            (overlay as? NativeFormControl)?.suggest(data)
            return
        }
        if op == "invalidate" {
            if active?.id == session && !marking { dismiss() }
            return
        }
        let pausing = op == "pausePDF" || op == "pauseCenter"
        if pausing || op == "resumePDF" || op == "resumeCenter" {
            let reason: NativeFormControl.PauseReason =
                (op == "pauseCenter" || op == "resumeCenter") ? .center : .pdf
            guard let edit = active, edit.id == session, let field = overlay as? NativeFormControl,
                  !marking, !edit.failed, !changingMode, recovery.isEmpty,
                  field.pauseReason == (pausing ? nil : reason) else { return }
            // Never transfer a retained undo manager to a new field or replay
            // unacknowledged input into a newer draft.
            if let seq = data["seq"] as? Int, seq == edit.next {
                if pausing {
                    if field.pause(reason) { return }
                } else if edit.outstanding == 0, edit.acceptedSeq == seq,
                          let box = Self.frame(data, in: view.bounds, flipped: view.isFlipped) {
                    field.frame = box
                    if field.resume(in: view) { return }
                }
            }
            dismiss()
            release(session, in: view)
            return
        }
        var refused = op == "open"
        defer { if refused { release(session, in:view) } }
        guard let window = view.window, window.isVisible, window.attachedSheet == nil,
              let box = Self.frame(data, in: view.bounds, flipped: view.isFlipped) else {
            if active?.id == session && !marking { dismiss(); refused = true }
            return
        }
        if op == "move" {
            if active?.id == session, overlay?.frame != box {
                (overlay as? NativeFormControl)?.clearSuggestion()
                overlay?.frame = box
            }
            return
        }
        guard op == "open", !marking, !changingMode, toggleItem?.state == .on, recovery.isEmpty, let label = data["label"] as? String,
              !label.isEmpty, label.utf16.count <= 100, let value = data["value"] as? String,
              let kind = data["kind"] as? String, let limit = data["limit"] as? Int,
              (1...50000).contains(limit), value.utf16.count <= limit,
              let start = data["start"] as? Int, let length = data["length"] as? Int,
              start >= 0, length >= 0, start <= value.utf16.count, length <= value.utf16.count - start else { return }
        let edit = Edit(session, label, value)
        if let role = data["predictionField"] as? String,
           (role == "body" && kind == "multiline" && label == "正文") ||
           (role == "title" && kind == "multiline" && label == "函件主题") ||
           (role == "title" && kind == "text" && label == "标题") {
            edit.predictionField = role
        }
        guard let field = NativeFormControl(kind: kind, label: label, value: value, limit: limit, start: start,
                                            length: length, send: { [weak self] action, value, range in
            self?.send(edit, action, value, range)
        }) else { return }
        field.setHintReport { [weak self,weak edit] seq,action,metrics in
            DispatchQueue.main.async { [weak self,weak edit] in
                guard let self,let edit,self.active === edit,!edit.failed,
                      let view=self.web,self.accepts(view) else{return}
                view.callAsyncJavaScript("globalThis.letterFormFields?.hintReceipt?.(session,seq,action,metrics)",
                    arguments:["session":edit.id,"seq":seq,"action":action.rawValue,"metrics":metrics],in:nil,in:.page,completionHandler:nil)
            }
        }
        field.setHintCancellation { [weak self, weak edit] session, seq in
            // A normal keystroke supersedes the old request in apply(). Wait
            // one turn to avoid a second WebKit call for every character.
            DispatchQueue.main.async { [weak self, weak edit] in
                guard let self, let edit, self.active === edit, !edit.failed,
                      edit.id == session, edit.next == seq,
                      let view = self.web, self.accepts(view) else { return }
                // Optional, text-free and independent of edit acknowledgement.
                view.callAsyncJavaScript("return window.letterFormFields?.cancelHint?.(session,seq)",
                                         arguments: ["session": session, "seq": seq],
                                         in: nil, in: .page, completionHandler: nil)
            }
        }
        dismiss()
        refused = false
        active = edit
        overlay = field
        field.frame = box
        view.addSubview(field, positioned: .above, relativeTo: nil)
        field.activate()
    }

    private func send(_ edit: Edit, _ action: String, _ value: String, _ range: NSRange) {
        guard active === edit, !edit.failed, let view = web, accepts(view) else { return }
        let changed = !edit.latest.utf16.elementsEqual(value.utf16)
        edit.next += 1
        let seq = edit.next
        edit.outstanding += 1
        edit.latest = value
        var args: [String:Any] = ["session":edit.id, "seq":edit.next, "action":action, "value":value,
                                  "start":range.location, "length":range.length]
        if action != "change" { dismiss() }
        else if #available(macOS 14, *) {
            let field = overlay as? NativeFormControl
            args["nativeFocused"] = field?.ownsInputFocus == true
            if changed, field?.reportingShortCommit == true { args["confirmedTail"] = true }
            if changed { field?.trackSuggestion(session: edit.id, seq: edit.next) }
            else { field?.clearSuggestion() }
        }
        pending += 1
        view.callAsyncJavaScript("return window.letterFormFields.apply(edit)", arguments:["edit":args],
                                 in:nil, in:.page) { [weak self] result in
            guard let self else { return }
            self.pending -= 1
            edit.outstanding -= 1
            if case .success(let answer) = result, answer as? Bool == true {
                if seq > edit.acceptedSeq {
                    edit.acceptedSeq = seq
                    edit.accepted = value
                }
            } else if !edit.failed {
                edit.failed = true
                if self.active === edit {
                    if #available(macOS 14, *), let field = self.overlay as? NativeFormControl, field.isComposing {
                        // An earlier write failed while the next IME transaction
                        // was in flight. Its final text belongs only to recovery.
                        field.finishRejectedInput { [weak self, weak edit] value in
                            guard let self, let edit, self.active === edit, edit.failed else { return }
                            edit.latest = value
                            self.dismiss()
                            if edit.outstanding == 0 { self.recoverIfNeeded(edit) }
                        }
                    } else { self.dismiss() }
                }
                self.release(edit.id, in:view)
            }
            // Undo can return to an earlier value. Compare only after this
            // edit's replies settle. Page loss still recovers immediately.
            // A failed but still active field is waiting for the IME above.
            if edit.failed && edit.outstanding == 0 && self.active !== edit { self.recoverIfNeeded(edit) }
        }
    }
}
