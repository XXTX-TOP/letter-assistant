#if PREVIEW_TEXTKIT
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
    private(set) var failure: NativeBodyDelta.Fault?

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
        guard canLeave, session > (mailbox?.session ?? -1),
              let storage = textStorage, valid(selection, in: text as NSString) else { return false }
        changing = true
        defer { changing = false }
        tracker?.close()
        breakUndoCoalescing()
        history.removeAllActions()
        isRichText = false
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

    override func resignFirstResponder() -> Bool {
        guard canLeave else { return false }
        return super.resignFirstResponder()
    }

    override func didChangeText() {
        super.didChangeText()
        flush()
    }

    // The mailbox owns sequencing, including edits made while awaiting an ack.
    // A failure leaves the editor intact and prevents a silent switch.
    private func flush() {
        guard !changing, failure == nil, !hasMarkedText(), composition == nil,
              let box = mailbox, let storage = textStorage, let deliver else { return }
        let selection = selectedRange()
        do {
            guard let change = try box.delivery(from: storage, selection: selection,
                                                marked: false, plainText: true) else { return }
            deliver(change.message(session: box.session))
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
        guard !changing, failure == nil else { return }
        changing = true
        defer { changing = false; flush() }
        if let saved = composition {
            guard range.location == NSNotFound || range == saved.marked || range == saved.replaced
            else { failure = .outOfSync; return }
            guard restore(saved), !empty(value) else { return }
            super.insertText(value, replacementRange: saved.replaced)
        } else {
            super.insertText(value, replacementRange: range)
        }
    }
}
#endif
