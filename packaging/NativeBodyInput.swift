import AppKit

/// Opt-in plain-text view. The host owns focus, mounting and transport.
/// Use a fresh, strictly increasing session for every document activation.
@MainActor final class NativeBodyInput: NSTextView {
    private struct Composition {
        let selection: NSRange
        let replaced: NSRange
        let original: NSAttributedString
        let unchangedLength: Int
        var marked: NSRange
        var events: Int
    }
    private var composition: Composition?
    private var changing = false
    private weak var observed: NSTextStorage?
    private var tracker: NativeBodyDelta?
    private var mailbox: NativeBodyMailbox?
    private var deliver: (([String: Any]) -> Void)?
    private let history = UndoManager()
    override var undoManager: UndoManager? { history }
    var onProblem: ((String) -> Void)?
    private(set) var failure: NativeBodyDelta.Fault? {
        didSet { if failure != nil { onProblem?("同步已暂停。请先保留原生输入框内的正文。") } }
    }

#if LETTER_TEST_FIXTURES
    // Counts and UTF-16 positions only. Never print a document or marked text.
    var bindState: String {
        "view=\(selectedRange()) mark=\(markedRange()) expected=\(String(describing: composition?.marked)) " +
        "events=\(tracker?.events ?? -1)/\(composition?.events ?? -1) settled=\(tracker?.isSettled == true) " +
        "revision=\(tracker?.revision ?? -1)/\(mailbox?.confirmed ?? -1) failure=\(String(describing: failure))"
    }
#endif

    var canLeave: Bool {
        guard !changing, failure == nil, composition == nil, !hasMarkedText() else { return false }
        guard let mailbox else { return true }
        return observed != nil && observed === textStorage && mailbox.canFinish(marked: false)
    }

    @discardableResult
    func load(session: Int, text: String, selection: NSRange,
              send: @escaping ([String: Any]) -> Void) -> Bool {
        guard canLeave, text.utf16.count <= NativeBodyDelta.bodyLimit, session > (mailbox?.session ?? -1),
              let storage = textStorage, valid(selection, in: text as NSString) else { return false }
        changing = true
        defer { changing = false }
        if mailbox == nil {
            for name in [Notification.Name.NSUndoManagerDidUndoChange, Notification.Name.NSUndoManagerDidRedoChange] {
                NotificationCenter.default.addObserver(self, selector: #selector(historyChanged(_:)),
                                                       name: name, object: history)
            }
        }
        tracker?.close()
        breakUndoCoalescing()
        history.removeAllActions()
        isRichText = false
        importsGraphics = false
        allowsUndo = true
        withoutHistory {
            self.string = text
            setSelectedRange(selection)
        }
        let source = NativeBodyDelta(storage)
        observed = storage
        tracker = source
        mailbox = NativeBodyMailbox(session: session, source: source)
        deliver = send
        return true
    }

    @discardableResult
    func acknowledge(session: Int, revision: Int) -> Bool {
        guard mailbox?.acknowledge(session: session, revision: revision) == true else { return false }
        flush()
        return true
    }

    // End only after a verified finish or an explicit discard. Disconnect
    // the observer before AppKit can emit teardown edits or switch focus.
    private var ending = false
    func endSession() {
        ending = true
        changing = true
        deliver = nil
        onProblem = nil
        NotificationCenter.default.removeObserver(self, name: nil, object: history)
        tracker?.close()
        tracker = nil
        mailbox = nil
        composition = nil
        history.removeAllActions()
    }

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if composition != nil, event.modifierFlags.intersection(.deviceIndependentFlagsMask) == .command,
           event.charactersIgnoringModifiers == "z" {
            cancelComposition()
            return true
        }
        return super.performKeyEquivalent(with: event)
    }

    override func resignFirstResponder() -> Bool {
        if ending { return super.resignFirstResponder() }
        guard canLeave else { return false }
        return super.resignFirstResponder()
    }

    // TextKit can restore the text storage during undo without sending
    // didChangeText to a detached/resigning view. Publish the entire group
    // once. Already-flushed deltas and late acknowledgements are no-ops.
    @objc private func historyChanged(_ note: Notification) {
        guard note.object as? UndoManager === history else { return }
        flush()
    }

    override func shouldChangeText(in range: NSRange, replacementString value: String?) -> Bool {
        if let value, let storage = textStorage, !changing, composition == nil {
            guard valid(range, in: storage.mutableString),
                  value.utf16.count <= NativeBodyDelta.bodyLimit - (storage.length - range.length),
                  !value.contains("\0") && !value.contains("\r") else {
                onProblem?("正文最多 50000 个 UTF-16 单元。请检查篇幅及换行符，原文已保留。")
                return false
            }
        }
        return super.shouldChangeText(in: range, replacementString: value)
    }

    override func didChangeText() {
        super.didChangeText()
        if !history.isUndoing && !history.isRedoing { flush() }
    }

    // The mailbox owns sequencing, including edits made while awaiting an ack.
    // A failure leaves the editor intact and prevents a silent switch.
    private func flush() {
        guard !changing, failure == nil, !hasMarkedText(), composition == nil,
              let box = mailbox, let storage = textStorage, let deliver else { return }
        let selection = selectedRange()
        do {
            if let message = try box.inputMessage(from: storage, selection: selection, marked: false) {
                deliver(message)
            }
        } catch {
            failure = error as? NativeBodyDelta.Fault ?? .outOfSync
        }
    }

    private func valid(_ range: NSRange, in text: NSString) -> Bool {
        func boundary(_ i: Int) -> Bool {
            i == text.length || !(0xdc00...0xdfff).contains(text.character(at: i))
        }
        return range.location >= 0 && range.location <= text.length && range.length >= 0 &&
            range.length <= text.length - range.location && boundary(range.location) && boundary(NSMaxRange(range))
    }

    private func withoutHistory(_ block: () -> Void) {
        history.disableUndoRegistration()
        defer { history.enableUndoRegistration() }
        block()
    }

    private func empty(_ value: Any) -> Bool {
        (value as? NSAttributedString)?.length == 0 || (value as? String)?.isEmpty == true
    }

    override func setMarkedText(_ value: Any, selectedRange selection: NSRange, replacementRange range: NSRange) {
        guard !changing, failure == nil, let storage = textStorage, observed === storage, let tracker else { return }
        if empty(value) { cancelComposition(); return }
        if let saved = composition {
            guard saved.events == tracker.events, markedRange() == saved.marked,
                  range.location == NSNotFound || range == saved.marked else { failure = .outOfSync; return }
        } else {
            let current = selectedRange()
            let target = range.location == NSNotFound ? current : range
            guard selectedRanges.count == 1, valid(target, in: storage.mutableString) else { return }
            breakUndoCoalescing()
            composition = Composition(selection: current, replaced: target,
                                      original: storage.attributedSubstring(from: target),
                                      unchangedLength: storage.length - target.length,
                                      marked: target, events: tracker.events)
        }
        changing = true
        defer { changing = false }
        withoutHistory {
            super.setMarkedText(value, selectedRange: selection, replacementRange: range)
        }
        let marked = markedRange()
        guard hasMarkedText(), marked.location == composition?.replaced.location,
              valid(marked, in: storage.mutableString), storage.length - marked.length == composition?.unchangedLength
        else { failure = .outOfSync; return }
        composition?.marked = marked
        composition?.events = tracker.events
    }

    // Restore before committing so TextKit registers one ordinary replacement
    // against the original selection, with no phonetic input in its undo record.
    private func restore(_ saved: Composition) -> Bool {
        guard let storage = textStorage, observed === storage, saved.events == tracker?.events,
              markedRange() == saved.marked, valid(saved.marked, in: storage.mutableString)
        else { failure = .outOfSync; return false }
        // Ending the mark alone can leave TextKit 2's marked range alive.
        // Replace only the verified provisional range via NSTextInputClient,
        // with undo registration disabled. Never guess after a second writer.
        withoutHistory {
            super.insertText(saved.original.string, replacementRange: saved.marked)
            breakUndoCoalescing()
        }
        guard !hasMarkedText(), storage === textStorage,
              storage.length - saved.replaced.length == saved.unchangedLength,
              valid(saved.replaced, in: storage.mutableString),
              storage.mutableString.substring(with: saved.replaced).utf16.elementsEqual(saved.original.string.utf16)
        else { failure = .outOfSync; return false }
        withoutHistory { setSelectedRange(saved.selection) }
        composition = nil
        return true
    }

    private func cancelComposition() {
        guard !changing, let saved = composition else { return }
        changing = true
        defer { changing = false; flush() }
        _ = restore(saved)
    }

    override func cancelOperation(_ sender: Any?) {
        if composition != nil { cancelComposition() } else { super.cancelOperation(sender) }
    }

    override func unmarkText() {
        if !changing, composition != nil { cancelComposition() } else { super.unmarkText() }
    }

    override func insertText(_ value: Any, replacementRange range: NSRange) {
        guard !changing, failure == nil, let storage = textStorage,
              let raw = (value as? NSAttributedString)?.string ?? (value as? String) else { return }
        changing = true
        defer { changing = false; flush() }
        let target: NSRange
        if let saved = composition {
            guard range.location == NSNotFound || range == saved.marked || range == saved.replaced
            else { failure = .outOfSync; return }
            guard restore(saved), !raw.isEmpty else { return }
            target = saved.replaced
        } else {
            target = range.location == NSNotFound ? selectedRange() : range
        }
        // NSTextView accepts paste as an attributed string. The shared editor
        // has a plain LF-only field; refuse overflow before replacing a selection.
        let plain = raw.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
        guard valid(target, in: storage.mutableString), !plain.contains("\0"),
              plain.utf16.count <= NativeBodyDelta.bodyLimit - (storage.length - target.length) else {
            onProblem?("正文过长或含不支持的字符，原文已保留。")
            return
        }
        super.insertText(plain, replacementRange: target)
    }
}

/// Scan only on an explicit find command. No text index, global find
/// pasteboard or search history. All offsets are native UTF-16 positions.
enum NativeBodyFind {
    static func match(_ query: String, in text: NSString, from selection: NSRange,
                      backwards: Bool = false) -> NSRange? {
        let length = text.length
        guard !query.isEmpty, query.utf16.count <= length, selection.location >= 0,
              selection.location <= length, selection.length >= 0,
              selection.length <= length - selection.location else { return nil }
        let options: NSString.CompareOptions = backwards ? [.literal, .backwards] : [.literal]
        func search(_ first: Int, _ last: Int) -> NSRange? {
            var low = first, high = last
            while low < high {
                let hit = text.range(of: query, options: options, range: NSRange(location: low, length: high - low))
                guard hit.location != NSNotFound, hit.length > 0 else { return nil }
                // Never select just the base of an accented letter, an emoji
                // fragment, or a combining mark without its base.
                let whole = text.rangeOfComposedCharacterSequences(for: hit)
                if hit == whole { return hit }
                if backwards {
                    high = text.rangeOfComposedCharacterSequence(at: NSMaxRange(hit) - 1).location
                } else {
                    low = NSMaxRange(text.rangeOfComposedCharacterSequence(at: hit.location))
                }
            }
            return nil
        }
        let start = backwards ? 0 : NSMaxRange(selection)
        let end = backwards ? selection.location : length
        if let hit = search(start, end) { return hit }
        // A match can straddle the initial caret, so wrapping must include it.
        return start == 0 && end == length ? nil : search(0, length)
    }
}
