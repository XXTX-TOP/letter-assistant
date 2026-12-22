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
    private var generation = 0, revision = 0, offset = 0, length = 0
    private let current = NSRange(location: NSNotFound, length: 0)
    private var now: Double { ProcessInfo.processInfo.systemUptime * 1000 }
    private var initial: String { (1...2857).map { "第\($0)项现场复检记录。" }.joined(separator: "\n") }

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
            let original = initial
            length = original.utf16.count
            expect(at >= 5 && at < length && length == 38890, "fixed letter")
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
            history.beginUndoGrouping()
            respond("ready")
            return true
        }
        guard let key = payload as? String, key.hasPrefix("kit") else { return false }
        expect(scroll.superview === browser && window.firstResponder === text && text.textLayoutManager != nil, "responder")
        if key == "kitClose" {
            expect(revision == 23, "missing input")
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
        offset += 1
        length += 1
        revision += 1
        expect(!text.hasMarkedText() && text.selectedRange() == NSRange(location: offset, length: 0), "caret")
        expect(text.textStorage?.length == length && text.textLayoutManager != nil, "layout manager or length")
        respond(commit ? "commit" : "plain", insert: inserted - start, layout: displayed - inserted)
        return true
    }

    private func respond(_ key: String, insert: Double = 0, layout: Double = 0) {
        let delta: [String: Any] = ["key": key, "id": generation, "revision": revision,
                                    "offset": offset, "length": length, "insert": insert, "layout": layout]
        browser?.callAsyncJavaScript("window.receiveFixture(event)", arguments: ["event": delta],
                                     in: nil, in: .page) { result in
            if case .failure = result { print("Failed to deliver synthetic delta"); exit(6) }
        }
    }
}
#endif
