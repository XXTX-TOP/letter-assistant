// Compiled only by the opt-in macOS hosted laboratory. This is not the
// application's text controller. Its vocabulary is intentionally limited to
// one generated letter and a few fixed edits. No clipboard or global events.
#if PREVIEW_TEXTKIT
import Cocoa
import WebKit

@MainActor final class FixtureEditor: NSObject, NSTextViewDelegate {
    private let history = UndoManager()
    func undoManager(for view: NSTextView) -> UndoManager? { history }

    private weak var browser: WKWebView?
    private let scroll = NSScrollView(frame: NSRect(x: 12, y: 42, width: 427, height: 164))
    private let text = NSTextView(usingTextLayoutManager: true)
    private var editing = false
    private var recorder: NativeBodyDelta?
    private var mailbox: NativeBodyMailbox?

    private func take() -> NativeBodyDelta.Change? {
        guard let recorder else { exit(6) }
        do { return try recorder.take(text, base: revision) }
        catch { print("Native delta rejected", error, recorder.events, revision); exit(6) }
    }

    private func closeRecorder() {
        expect(recorder?.revision == revision && (recorder?.events ?? 0) > revision, "notification coverage")
        recorder?.close()
        recorder = nil
    }
    private var generation = 0, revision = 0, offset = 0, length = 0
    private let current = NSRange(location: NSNotFound, length: 0)
    private var now: Double { ProcessInfo.processInfo.systemUptime * 1000 }
    private var photoLetter = false
    private var initial: String { (1...(photoLetter ? 2799 : 2857)).map { "第\($0)项现场复检记录。" }.joined(separator: "\n") }

    init(browser: WKWebView) {
        super.init()
        self.browser = browser
        // AppKit's default run-loop groups do not identify one test edit.
        // A message can be delivered in the same turn as a previous commit.
        history.groupsByEvent = false
        text.delegate = self
        scroll.hasVerticalScroller = true
        scroll.hasHorizontalScroller = false
        let size = scroll.contentSize
        text.frame = NSRect(origin: .zero, size: size)
        text.minSize = size
        text.maxSize = NSSize(width: size.width, height: .greatestFiniteMagnitude)
        text.isVerticallyResizable = true
        text.isHorizontallyResizable = false
        text.autoresizingMask = .width
        text.textContainer?.size = NSSize(width: size.width, height: .greatestFiniteMagnitude)
        text.textContainer?.widthTracksTextView = true
        text.textContainerInset = NSSize(width: 7, height: 10)
        text.isRichText = false
        text.allowsUndo = true
        text.font = .systemFont(ofSize: 15)
        scroll.documentView = text
    }

    private func expect(_ correct: Bool, _ reason: String) {
        if !correct { print("TextKit fixture:", reason); exit(6) }
    }

    func receive(_ payload: Any) -> Bool {
        guard let browser, let window = browser.window else { exit(6) }
        if let configuration = payload as? [String: Int],
           let at = configuration["at"], let id = configuration["id"] {
            expect(scroll.superview == nil && id > generation, "session")
            photoLetter = configuration["photos"] == 4
            let original = initial
            length = original.utf16.count
            expect(at >= 5 && at < length && length == (photoLetter ? 38078 : 38890), "fixed letter")
            generation = id
            revision = 0
            offset = at
            browser.addSubview(scroll)
            history.removeAllActions()
            history.disableUndoRegistration()
            text.string = original
            history.enableUndoRegistration()
            text.setSelectedRange(NSRange(location: at, length: 0))
            expect(window.makeFirstResponder(text), "no input client")
            text.scrollRangeToVisible(text.selectedRange())
            scroll.layoutSubtreeIfNeeded()
            scroll.displayIfNeeded()
            expect(text.textLayoutManager != nil && text.string == original, "configuration drift")
            expect(history.groupingLevel == 0, "unclosed history")
            guard let storage = text.textStorage, recorder == nil else { exit(6) }
            let source = NativeBodyDelta(storage)
            recorder = source
            if configuration["burst"] == 1 { mailbox = NativeBodyMailbox(session: id, source: source) }
            editing = configuration["selection"] == 1
            if !editing { history.beginUndoGrouping() }
            respond("ready")
            return true
        }
        if let mailbox {
            burst(mailbox, payload, browser, window)
            return true
        }
        guard let key = payload as? String, key.hasPrefix("kit") else { return false }
        expect(scroll.superview === browser && window.firstResponder === text && text.textLayoutManager != nil, "responder")
        if editing { exercise(key, browser, window); return true }
        if key == "kitClose" {
            expect(revision == 23, "missing input")
            closeRecorder()
            let result = (initial as NSString).replacingCharacters(
                in: NSRange(location: offset - revision, length: 0),
                with: String(repeating: "甲", count: revision - 1) + "家")
            expect(!text.hasMarkedText() && text.string == result, "final native body")
            text.breakUndoCoalescing()
            history.endUndoGrouping()
            expect(history.groupingLevel == 0 && history.canUndo, "typing group missing")
            let insertion = NSRange(location: offset, length: 0)
            let extended = (result as NSString).replacingCharacters(in: insertion, with: "乙")
            expect(text.selectedRange() == insertion, "caret before undo fixture")
            history.beginUndoGrouping()
            text.insertText("乙", replacementRange: current)
            text.breakUndoCoalescing()
            history.endUndoGrouping()
            expect(text.string == extended, "extra edit missing")
            expect(history.groupingLevel == 0 && history.canUndo, "extra history missing")
            history.undo()
            if text.string != result || text.selectedRange() != insertion {
                print("Undo deltas", text.string.utf16.count - length,
                      text.selectedRange().location - offset, text.selectedRange().length)
            }
            expect(text.string == result, "undo content")
            expect(text.selectedRange() == insertion, "undo caret")
            expect(history.canRedo, "redo missing")
            history.redo()
            expect(text.string == extended, "redo content")
            history.undo()
            expect(text.string == result && text.selectedRange() == insertion, "undo after redo")
            expect(text.textLayoutManager != nil, "downgraded on undo")
            window.makeFirstResponder(browser)
            scroll.removeFromSuperview()
            respond("closed")
            return true
        }
        if key == "kitMark" {
            text.setMarkedText("jia", selectedRange: NSRange(location: 3, length: 0), replacementRange: current)
            expect(text.hasMarkedText() && text.markedRange() == NSRange(location: offset, length: 3), "marked range")
            expect(take() == nil, "preedit must stay native")
            respond("marked")
            return true
        }
        let commit = key == "kitCommit"
        expect((key == "kitPlain" || commit) && text.hasMarkedText() == commit, "unsupported input")
        let start = now
        text.insertText(commit ? "家" : "甲", replacementRange: current)
        let inserted = now
        scroll.layoutSubtreeIfNeeded()
        scroll.displayIfNeeded()
        let displayed = now
        guard let patch = take() else { print("No edit from native text storage"); exit(6) }
        expect(patch.range == NSRange(location: offset, length: 0) && patch.removed.isEmpty &&
               patch.inserted == (commit ? "家" : "甲"), "native typed text mismatch")
        offset += 1
        length += 1
        revision += 1
        expect(!text.hasMarkedText() && text.selectedRange() == NSRange(location: offset, length: 0), "caret")
        expect(text.textStorage?.length == length && text.textLayoutManager != nil, "layout manager or length")
        respond(commit ? "commit" : "plain", insert: inserted - start, layout: displayed - inserted, fields: patch.fields)
        return true
    }

    // Non-timed, bounded controls for the same TextKit 2 responder. Only the
    // changed UTF-16 range crosses the bridge. Entire strings below are test
    // oracles on the Mac side; they never go to the web content process.
    private func exercise(_ key: String, _ browser: WKWebView, _ window: NSWindow) {
        let at = offset
        let replacement = "𠮷检\n复测"
        let first = NSRange(location: at, length: 2)
        let original = initial as NSString
        let old = original.substring(with: first)
        expect(old == "现场", "selection fixture")
        let changed = original.replacingCharacters(in: first, with: replacement)
        let trimmed = (changed as NSString).replacingCharacters(in: first, with: "")
        let marked = NSRange(location: at, length: 0)
        func edit(_ block: () -> Void) {
            text.breakUndoCoalescing()
            history.beginUndoGrouping()
            block()
            text.breakUndoCoalescing()
            history.endUndoGrouping()
            expect(history.groupingLevel == 0, "edit group")
        }
        func result(_ before: String, _ after: String, _ remove: String, _ insert: String) {
            let range = NSRange(location: at, length: remove.utf16.count)
            let caret = text.selectedRange()
            expect(!text.hasMarkedText() && text.textLayoutManager != nil, "unsettled edit")
            expect(text.string == after && (before as NSString).substring(with: range) == remove &&
                   (before as NSString).replacingCharacters(in: range, with: insert) == after, "unexpected TextKit range")
            expect(before.utf16.count == length && NSMaxRange(caret) <= after.utf16.count, "selection bounds")
            guard let patch = take() else { print("Missing native range", key); exit(6) }
            expect(patch.range == range && patch.removed == remove && patch.inserted == insert &&
                   patch.selection == caret, "captured range differs from fixture")
            length = after.utf16.count
            revision += 1
            var fields = patch.fields
            fields["op"] = key
            respond("edit", fields: fields)
        }
        switch key {
        case "kitCancel":
            expect(revision == 0 && !text.hasMarkedText(), "cancel starting state")
            text.setSelectedRange(marked)
            edit {
                for token in ["h", "he", "hedui"] {
                    text.setMarkedText(token, selectedRange: NSRange(location: token.utf16.count, length: 0), replacementRange: current)
                    expect(text.hasMarkedText() && text.markedRange().location == at, "candidate update")
                    expect(take() == nil && recorder?.revision == 0, "candidate leaked")
                }
                text.insertText("", replacementRange: current)
            }
            expect(!text.hasMarkedText() && text.string == initial && text.selectedRange() == marked, "cancel changed content")
            expect(take() == nil && recorder?.revision == 0, "cancelled edit leaked")
            respond("cancelled")
        case "kitReplace":
            expect(revision == 0 && text.string == initial, "replace base")
            text.setSelectedRange(first)
            edit { text.insertText(replacement, replacementRange: current) }
            result(initial, changed, old, replacement)
        case "kitDelete":
            expect(revision == 1 && text.string == changed, "delete base")
            text.setSelectedRange(first)
            edit { text.deleteBackward(nil) }
            result(changed, trimmed, "𠮷", "")
        case "kitUndoDeletion":
            expect(revision == 2 && history.canUndo && text.string == trimmed, "undo deletion")
            history.undo()
            result(trimmed, changed, "", "𠮷")
        case "kitUndoReplacement":
            expect(revision == 3 && history.canUndo && text.string == changed, "undo replacement")
            history.undo()
            result(changed, initial, replacement, old)
        case "kitRedoReplacement":
            expect(revision == 4 && history.canRedo && text.string == initial, "redo replacement")
            history.redo()
            result(initial, changed, old, replacement)
        case "kitRedoDeletion":
            expect(revision == 5 && history.canRedo && text.string == changed, "redo deletion")
            history.redo()
            result(changed, trimmed, "𠮷", "")
        case "kitDone":
            expect(revision == 6 && !history.canRedo && text.string == trimmed, "end of native history")
            closeRecorder()
            history.removeAllActions()
            window.makeFirstResponder(browser)
            scroll.removeFromSuperview()
            respond("closed")
        default:
            expect(false, "unknown editing operation")
        }
    }


    // Acceptance is deliberately delayed across more keystrokes and an
    // unconfirmed candidate. Both deltas go to the real WKWebView observer.
    private func burst(_ box: NativeBodyMailbox, _ action: Any, _ browser: WKWebView, _ window: NSWindow) {
        func takeReady() -> NativeBodyDelta.Change? {
            do {
                return try box.next(from: text.textStorage, selection: text.selectedRange(), marked: text.hasMarkedText())
            } catch {
                print("Burst delta rejected", error)
                exit(6)
            }
        }
        func deliver(_ patch: NativeBodyDelta.Change) {
            expect(patch.before == length && patch.base == revision, "outdated burst")
            revision += 1
            length += patch.inserted.utf16.count - patch.removed.utf16.count
            offset = patch.selection.location
            respond("edit", fields: patch.fields)
        }
        expect(scroll.superview === browser && window.firstResponder === text, "burst focus")
        if action as? String == "kitBurst" {
            expect(revision == 0 && !text.hasMarkedText(), "burst start")
            text.insertText("𠮷", replacementRange: current)
            guard let first = takeReady() else { exit(6) }
            expect(first.range.location == offset && first.inserted == "𠮷", "burst boundary")
            for _ in 0..<24 {
                text.insertText("字", replacementRange: current)
                expect(takeReady() == nil, "sent two pending deltas")
            }
            text.setMarkedText("he", selectedRange: NSRange(location: 2, length: 0), replacementRange: current)
            expect(text.hasMarkedText() && !box.canFinish(marked: true), "premature close")
            deliver(first)
            return
        }
        guard let ack = action as? [String: Int], let id = ack["id"], let seq = ack["ack"] else { exit(6) }
        expect(!box.acknowledge(session: id - 1, revision: seq), "wrong session")
        expect(!box.acknowledge(session: id, revision: seq + 1), "future receipt")
        expect(!box.canFinish(marked: false), "closed in flight")
        expect(box.acknowledge(session: id, revision: seq), "lost receipt")
        expect(!box.acknowledge(session: id, revision: seq), "duplicate receipt")
        if seq == 1 {
            expect(text.hasMarkedText() && takeReady() == nil && !box.canFinish(marked: true), "preedit escaped")
            text.insertText("核", replacementRange: current)
            guard let next = takeReady() else { exit(6) }
            expect(next.inserted == String(repeating: "字", count: 24) + "核", "lost pending edits")
            // Two edits on distant pages while the second receipt is outstanding.
            // Insert toward the end first, then change the earlier paragraph.
            // A programmatic replacement outside the selection can retain
            // the old caret. Move it *before* typing, as a user would.
            for (at, word) in [(30000, "𠮷"), (400, "核")] {
                text.setSelectedRange(NSRange(location: at, length: 0))
                text.insertText(word, replacementRange: current)
                expect(takeReady() == nil, "sent another edit before the pending receipt")
                expect(text.selectedRange() == NSRange(location: at + word.utf16.count, length: 0),
                       "unexpected insertion caret at \(at): \(text.selectedRange())")
            }
            expect(text.selectedRange().location == 401, "unconfirmed sparse edit")
            deliver(next)
            return
        }
        if seq == 2 {
            let range = text.selectedRange()
            do {
                _ = try box.next(from: text.textStorage, selection: range, marked: false)
                print("expected a refused contiguous edit")
                exit(6)
            } catch NativeBodyDelta.Fault.oversized {
                // Do not disable the per-message limit to accommodate this case.
            } catch { print("unexpected storage failure", error); exit(6) }
            guard let batch = try? box.sparse(from: text.textStorage, selection: range, marked: text.hasMarkedText())
                else { exit(6) }
            expect(batch.before == length && batch.base == revision && batch.edits.count == 2, "sparse base")
            revision += 1
            length += 3
            offset = range.location
            respond("edit", fields: batch.fields)
            return
        }
        expect(seq == 3 && box.canFinish(marked: text.hasMarkedText()), "unsettled close")
        expect(text.textStorage?.length == length && text.selectedRange().location == offset, "closing state")
        text.breakUndoCoalescing()
        history.endUndoGrouping()
        closeRecorder()
        mailbox = nil
        history.removeAllActions()
        window.makeFirstResponder(browser)
        scroll.removeFromSuperview()
        respond("closed")
    }

    private func respond(_ key: String, insert: Double = 0, layout: Double = 0, fields: [String: Any] = [:]) {
        var delta: [String: Any] = ["key": key, "id": generation, "revision": revision,
                                    "offset": offset, "length": length, "insert": insert, "layout": layout]
        delta.merge(fields) { prior, _ in prior }
        browser?.callAsyncJavaScript("window.receiveFixture(event)", arguments: ["event": delta],
                                     in: nil, in: .page) { result in
            if case .failure = result { print("Failed to deliver synthetic delta"); exit(6) }
        }
    }
}
#endif
