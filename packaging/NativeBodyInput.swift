import AppKit

/// Opt-in plain-text view. The host owns focus, mounting and transport.
/// Use a fresh, strictly increasing session for every document activation.
@MainActor final class NativeBodyInput: NSTextView, FormTailOwner {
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
    // Neither the committed body nor a copy of it belongs in the hint.
    // The mailbox supplies the session/revision. This token also expires
    // on cursor-only, composition or viewport changes between callbacks.
    private(set) var hintToken: UUID?
    private var hintStart = 0
    private var tail: FormTail?
    private let prediction = FormPrediction()
    private var tabs = FormTabSequence()
    private let arrows = FormArrowSequence()
    private var pasting = false
    let evidence=SuggestionEvidence()
    private var accepting = false
    private let history = SuggestionUndoManager()
    override var undoManager: UndoManager? { history }

    // The window has a different undo manager. Resolve the Edit menu on
    // this editor, then recheck its ownership when AppKit sends the action.
    // Pending acknowledgements do not block typing or undo. The mailbox
    // already serializes outgoing edits behind the in-flight revision.
    private var ownsBodyHistory: Bool {
        guard let window, window.isKeyWindow, window.firstResponder === self,
              window.attachedSheet == nil, isEditable, !isHiddenOrHasHiddenAncestor,
              mailbox != nil, deliver != nil, let observed, observed === textStorage else { return false }
        return !ending && !changing && !pasting && !accepting && failure == nil &&
               !history.isUndoing && !history.isRedoing
    }
    private var canReplayBody: Bool {
        ownsBodyHistory && composition == nil && !hasMarkedText()
    }

    @objc(undo:) private func undoBody(_ sender: Any?) {
        guard canReplayBody, history.canUndo else { return }
        history.undo()
    }

    @objc(redo:) private func redoBody(_ sender: Any?) {
        guard canReplayBody, history.canRedo else { return }
        history.redo()
    }

    override func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        switch menuItem.action {
        case #selector(undoBody(_:)): return canReplayBody && history.canUndo
        case #selector(redoBody(_:)): return canReplayBody && history.canRedo
        default: return super.validateMenuItem(menuItem)
        }
    }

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

    func observeViewport(_ clip: NSClipView) {
        clip.postsBoundsChangedNotifications = true
        clip.postsFrameChangedNotifications = true
        for name in [NSView.boundsDidChangeNotification, NSView.frameDidChangeNotification] {
            NotificationCenter.default.addObserver(self, selector: #selector(viewportChanged(_:)),
                                                   name: name, object: clip)
        }
    }

    @objc private func viewportChanged(_ note: Notification) { discardHint() }
    @objc private func selectionChanged(_ note: Notification) {
        if hintToken != nil && (selectedRanges.count != 1 || selectedRange() != NSRange(location: hintStart, length: 0)) {
            discardHint()
        }
    }

    func discardHint() {
        evidence.discard()
        hintToken = nil
        prediction.invalidate()
        if let tail {
            tail.removeFromSuperview()
            self.tail = nil
            setAccessibilityHelp(nil)
        }
    }

    private func placement(_ candidate: FormTail, token: UUID) -> NSRect? {
        guard hintToken == token, canLeave, isEditable, !history.isUndoing, !history.isRedoing,
              let window, window.isKeyWindow, window.isVisible, window.attachedSheet == nil,
              window.firstResponder === self, !isHiddenOrHasHiddenAncestor, let host = window.contentView,
              let storage = textStorage, selectedRanges.count == 1,
              selectedRange() == NSRange(location: hintStart, length: 0),
              hintStart == storage.length || (hintStart < storage.length &&
                  storage.mutableString.character(at: hintStart) == 10) else { return nil }
        let caret = selectedRange()
        var actual = caret
        let screen = firstRect(forCharacterRange: caret, actualRange: &actual)
        guard actual.location == caret.location, hintToken == token else { return nil }
        let line = convert(window.convertFromScreen(screen), from: nil)
        let column = visibleRect.intersection(convert(host.visibleRect, from: host))
        guard let position = FormSuggestion.placement(caret: line, size: candidate.measured,
            inline: candidate.canDrawInline, viewport: column, host: column,
            preferAbove: hintStart < storage.length) else { return nil }
        candidate.strip = position.strip
        return convert(position.box, to: host)
    }

    func presentHint(_ message: [String: Any]?, token: UUID, revision: Int) {
        guard hintToken == token, tail == nil else { return }
        defer { if tail == nil && !prediction.armed && hintToken == token { discardHint() } }
        guard let message, canLeave, let mailbox,
              mailbox.confirmed == revision, let storage = textStorage else { return }
        // Check every suffix against the remaining UTF-16 capacity without
        // materializing the document. A list can have no default insertion.
        let request = FormSuggestion(session: String(mailbox.session), seq: revision, value: "", start: hintStart)
        let room = NativeBodyDelta.bodyLimit - storage.length
        guard let offer = request.offer(message, limit: room) else { return }
        evidence.start(message,seq:revision)
        if offer != .withdrawn { _ = present(offer, token: token) }
        else if message["suffix"] as? String != "" || message["alternatives"] != nil || message["ranked"] != nil { return }
        if message["prediction"] != nil {
            prediction.start(message, request: request, field: "body", text: storage.mutableString,
                             room: room, editor: self, evidence: evidence, replay: { [weak self] words in
                guard let self, self.hintToken == token, self.mailbox?.confirmed == revision,
                      self.canLeave, let next = (self.tail?.offer ?? .withdrawn).appendingPrediction(words) else { return false }
                return self.present(next, token: token) && self.tail?.offer.generated.isEmpty == false
            }, remove: { [weak self] in self?.discardHint() })
        }
    }

    private func present(_ offer: FormOffer, token: UUID) -> Bool {
        let width = floor(visibleRect.width) - 12
        guard width > 0, let host = window?.contentView, let font,
              let (candidate, box) = FormTail.fitted(offer, font: font, maxWidth: width,
                  keepPage: tail?.paged == true, placement: { placement($0, token: token) }),
              hintToken == token else { return false }
        tail?.removeFromSuperview()
        evidence.attach(candidate)
        candidate.editor = self
        candidate.frame = box
        tail = candidate
        host.addSubview(candidate, positioned: .above, relativeTo: nil)
        if offer.expanded { candidate.displayIfNeeded() }
        setAccessibilityHelp(candidate.help)
        if offer.expanded {
            NSAccessibility.post(element: self, notification: .announcementRequested,
                                 userInfo: [.announcement: candidate.help, .priority: NSAccessibilityPriorityLevel.medium.rawValue])
        }
        return true
    }

    private var visibleHint: FormOffer? {
        guard let token = hintToken, let tail, tail.painted,
              tail.superview === window?.contentView, !tail.isHiddenOrHasHiddenAncestor,
              tail.visibleRect.contains(tail.bounds), placement(tail, token: token) == tail.frame else { return nil }
        return tail.offer
    }

    var tabAdvancesField: Bool { false }
    func dismissOnScroll() { discardHint() }

    func isCurrent(_ candidate: FormTail) -> Bool {
        tail === candidate && visibleHint != nil
    }

    func clicked(_ action: FormTailPointer.Target, in candidate: FormTail) {
        guard let token = hintToken, isCurrent(candidate) else { return }
        let offer = candidate.offer
        switch action {
        case .expand:
            guard let next = offer.moving(down: true, option: true) else { return }
            _ = present(next, token: token)
        case .nextPage:
            if let next = offer.nextPage() { _ = present(next, token: token) }
        case .row(let row):
            guard let text = offer.clickedSuffix(at: row) else { return }
            acceptHint(text)
        }
    }

    // Intercept only navigation that the input method forwarded to the field.
    override func doCommand(by selector: Selector) {
        if arrows.consume(selector, in: self, select: { event in
            guard let token = hintToken, let tail,
                  let next = tail.optionForArrow(event.keyCode, flags: event.modifierFlags),
                  isCurrent(tail) else { return false }
            return present(next, token: token)
        }) { return }
        super.doCommand(by: selector)
    }

#if LETTER_TEST_FIXTURES
    var fixtureHint: String? { visibleHint?.insertion }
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
        discardHint()
        if mailbox == nil {
            NotificationCenter.default.addObserver(self, selector: #selector(selectionChanged(_:)),
                name: NSTextView.didChangeSelectionNotification, object: self)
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
        discardHint()
        NotificationCenter.default.removeObserver(self, name: NSTextView.didChangeSelectionNotification, object: self)
        if let clip = enclosingScrollView?.contentView {
            NotificationCenter.default.removeObserver(self, name: NSView.boundsDidChangeNotification, object: clip)
            NotificationCenter.default.removeObserver(self, name: NSView.frameDidChangeNotification, object: clip)
        }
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
        if composition != nil, ownsBodyHistory, event.charactersIgnoringModifiers?.lowercased() == "z" {
            let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
            if flags == .command { cancelComposition(); return true }
            if flags == [.command, .shift] { return true }
        }
        return super.performKeyEquivalent(with: event)
    }

    override func resignFirstResponder() -> Bool {
        discardHint()
        if ending { return super.resignFirstResponder() }
        guard canLeave else { return false }
        return super.resignFirstResponder()
    }

    // TextKit can restore the text storage during undo without sending
    // didChangeText to a detached/resigning view. Publish the entire group
    // once. Already-flushed deltas and late acknowledgements are no-ops.
    @objc private func historyChanged(_ note: Notification) {
        guard note.object as? UndoManager === history else { return }
        evidence.replay(note,length:textStorage?.length)
        discardHint()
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
        history.beforeEdit()
        return super.shouldChangeText(in: range, replacementString: value)
    }

    override func didChangeText() {
        evidence.edited(history)
        discardHint()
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

    // Take one local snapshot before switching a disconnected editor to
    // read-only. The last WebKit revision can lag behind confirmed typing.
    // Never commit/cancel a mark or mutate the live storage to get this copy.
    func confirmedBodyForRecovery() -> String? {
        guard !ending, !changing, let storage = textStorage, observed === storage else { return nil }
        guard let saved = composition else { return hasMarkedText() ? nil : storage.string }
        guard failure == nil, hasMarkedText(), saved.events == tracker?.events,
              markedRange() == saved.marked, saved.marked.location == saved.replaced.location,
              valid(saved.marked, in: storage.mutableString),
              storage.length - saved.marked.length == saved.unchangedLength else { return nil }
        return storage.mutableString.replacingCharacters(in: saved.marked, with: saved.original.string)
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
        discardHint()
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
        if composition != nil { cancelComposition(); return }
        let offered = hintToken != nil
        if visibleHint != nil {evidence.reject(tail)}
        discardHint()
        if !offered { super.cancelOperation(sender) }
    }

    override func insertTab(_ sender: Any?) {
        guard !changing, composition == nil, !hasMarkedText() else { return }
        let displayed = tail != nil
        let offer = visibleHint
        if let event = NSApp.currentEvent, event.window === window, tabs.ignores(event, offer: offer) { return }
        guard let text = offer?.insertion else {
            discardHint()
            if !displayed { super.insertTab(sender) }
            return
        }
        acceptHint(text)
    }

    private func acceptHint(_ text: String) {
        let ticket=evidence.ticket(for:text,in:tail?.offer)
        discardHint()
        accepting = true
        defer { accepting = false }
        evidence.insert(text,into:self,ticket:ticket)
    }

    private func pasted<T>(_ read: () -> T) -> T {
        discardHint()
        let old = pasting
        pasting = true
        defer { pasting = old }
        return read()
    }

    override func paste(_ sender: Any?) { pasted { super.paste(sender) } }
    override func pasteAsPlainText(_ sender: Any?) { pasted { super.pasteAsPlainText(sender) } }
    override func pasteAsRichText(_ sender: Any?) { pasted { super.pasteAsRichText(sender) } }
    override func readSelection(from pboard: NSPasteboard, type: NSPasteboard.PasteboardType) -> Bool {
        pasted { super.readSelection(from: pboard, type: type) }
    }

    override func unmarkText() {
        if !changing, composition != nil { cancelComposition() } else { super.unmarkText() }
    }

    override func insertText(_ value: Any, replacementRange range: NSRange) {
        guard !changing, failure == nil, let storage = textStorage,
              let raw = (value as? NSAttributedString)?.string ?? (value as? String) else { return }
        changing = true
        defer { changing = false; flush() }
        discardHint()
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
        guard !pasting, !accepting, !history.isUndoing, !history.isRedoing,
              !hasMarkedText(), (1...64).contains(plain.utf16.count), !plain.contains("\n"),
              selectedRanges.count == 1, selectedRange() == NSRange(location: target.location + plain.utf16.count, length: 0)
        else { return }
        hintStart = selectedRange().location
        hintToken = UUID()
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
