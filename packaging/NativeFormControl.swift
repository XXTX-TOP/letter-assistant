import AppKit

// One editor per focus session. Field values and offsets are shared with the
// DOM; document formatting, run attributes and attachments stay with the host.
@available(macOS 14.0, *)
@MainActor final class NativeFormControl: NSView {
    private var send: ((String, String, NSRange) -> Void)?
    private var ending = false
    private var editor: FormTextView?
    private var scroll: NSScrollView?
    private var picker: NSDatePicker?
    private var clear: NSButton?
    private var levelPopup: NSPopUpButton?
    private let history = UndoManager()
    private static let levels = ["加急", "紧急", "普通"]
    private var confirmed: String
    private var selection: NSRange
    var isComposing: Bool { editor?.composing == true }
    var currentValue: String { confirmed }
    var currentSelection: NSRange {
        guard let editor, !editor.composing else { return selection }
        return editor.selectedRange()
    }
    override var undoManager: UndoManager? { editor?.undoManager ?? history }

    init?(kind: String, label: String, value: String, limit: Int, start: Int, length: Int,
          send: @escaping (String, String, NSRange) -> Void) {
        let cap = limit == 0 ? Int.max : limit
        let range = NSRange(location: start, length: length)
        confirmed = value
        selection = .init(location: 0, length: 0)
        super.init(frame: NSRect(x: 0, y: 0, width: 200, height: 32))
        // NSView finalization expects the superclass focus state even for a
        // rejected initial value. Never return nil before super.init(frame:).
        guard cap >= value.utf16.count else { return nil }
        setAccessibilityLabel(label)
        switch kind {
        case "text", "multiline":
            let text = FormTextView(usingTextLayoutManager: true)
            text.multiline = kind == "multiline"
            text.cap = cap
            guard text.accepts(value), text.valid(range, in: value as NSString) else { return nil }
            selection = range
            text.isRichText = false
            text.importsGraphics = false
            text.isAutomaticQuoteSubstitutionEnabled = false
            text.isAutomaticDashSubstitutionEnabled = false
            text.isAutomaticTextReplacementEnabled = false
            text.inlinePredictionType = .no // One owner for the visible Tab offer.
            text.isAutomaticDataDetectionEnabled = false
            text.isAutomaticLinkDetectionEnabled = false
            text.isContinuousSpellCheckingEnabled = false
            text.isAutomaticSpellingCorrectionEnabled = false
            text.font = .systemFont(ofSize: text.multiline ? 15 : 14)
            text.textColor = .textColor
            text.backgroundColor = .textBackgroundColor
            text.insertionPointColor = .textColor
            text.setAccessibilityLabel(label)
            text.textContainerInset = NSSize(width: 2, height: 3)
            text.isVerticallyResizable = text.multiline
            text.isHorizontallyResizable = !text.multiline
            text.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
            text.textContainer?.containerSize = text.maxSize
            text.textContainer?.widthTracksTextView = text.multiline
            text.autoresizingMask = text.multiline ? [.width] : [.height]
            text.string = value
            text.setSelectedRange(range)
            text.allowsUndo = true
            text.undoManager?.removeAllActions()
            let box = NSScrollView(frame: bounds)
            box.hasVerticalScroller = text.multiline
            box.autohidesScrollers = true
            box.borderType = .bezelBorder
            box.documentView = text
            scroll = box
            editor = text
            addSubview(box)
            text.observeChanges()
            text.report = { [weak self] action in self?.report(action) }
        case "date":
            guard cap >= 10 else { return nil }
            let date = FormDatePicker()
            date.datePickerElements = [.yearMonthDay]
            date.datePickerStyle = .textFieldAndStepper
            date.calendar = Self.calendar
            date.timeZone = Self.calendar.timeZone
            date.locale = Locale(identifier: "zh_CN")
            date.minDate = Self.parse("1900-01-01")
            date.maxDate = Self.parse("9999-12-31")
            if !value.isEmpty {
                guard let parsed = Self.parse(value) else { return nil }
                date.dateValue = parsed
            }
            date.target = self
            date.action = #selector(changed)
            date.setAccessibilityLabel(label)
            date.navigate = { [weak self] action in self?.report(action) }
            picker = date
            addSubview(date)
            let button = FormDateButton(title: "", target: self, action: #selector(toggleDate))
            button.navigate = { [weak self] action in self?.report(action) }
            button.bezelStyle = .inline
            clear = button
            addSubview(button)
            showDate()
        case "level":
            guard Self.levels.contains(value), cap >= 2 else { return nil }
            let popup = FormLevelMenu(frame: bounds, pullsDown: false)
            popup.addItems(withTitles: Self.levels)
            popup.selectItem(withTitle: value)
            popup.setAccessibilityLabel(label)
            popup.target = self
            popup.action = #selector(changed)
            popup.navigate = { [weak self] action in self?.report(action) }
            levelPopup = popup
            addSubview(popup)
        default: return nil
        }
        self.send = send
        needsLayout = true
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override func layout() {
        super.layout()
        if let scroll, let editor {
            scroll.frame = bounds
            let size = scroll.contentSize
            editor.minSize = size
            editor.setFrameSize(NSSize(width: editor.multiline ? size.width : max(size.width, editor.frame.width),
                                       height: editor.multiline ? max(size.height, editor.frame.height) : size.height))
            editor.sizeToFit()
        }
        levelPopup?.frame = bounds
        if let picker, let clear {
            let w = confirmed.isEmpty ? bounds.width : min(26, bounds.width / 4)
            clear.frame = NSRect(x: bounds.width - w, y: 0, width: w, height: bounds.height)
            let style: NSDatePicker.Style = bounds.width < 158 ? .textField : .textFieldAndStepper
            let size: NSControl.ControlSize = bounds.width < 138 ? .small : .regular
            if picker.datePickerStyle != style { picker.datePickerStyle = style }
            if picker.controlSize != size { picker.controlSize = size }
            picker.frame = NSRect(x: 0, y: 0, width: bounds.width - w, height: bounds.height)
        }
    }

    func activate() {
        guard send != nil, !ending, !isComposing else { return }
        layoutSubtreeIfNeeded()
        if let editor {
            window?.makeFirstResponder(editor)
            editor.scrollRangeToVisible(editor.selectedRange())
        } else if let levelPopup {
            window?.makeFirstResponder(levelPopup)
        } else {
            window?.makeFirstResponder(confirmed.isEmpty ? clear : picker)
        }
    }

    // AppKit can move focus between the date and its clear button. Do not
    // interpret this internal handoff as leaving the active form field.
    fileprivate func didResign() {
        DispatchQueue.main.async { [weak self] in
            guard let self, let window = self.window, self.send != nil else { return }
            if let view = window.firstResponder as? NSView, view.isDescendant(of: self) { return }
            self.report("done")
        }
    }

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if editor == nil, let first = window?.firstResponder as? NSView,
           first.isDescendant(of: self), event.charactersIgnoringModifiers?.lowercased() == "z" {
            let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
            if flags == .command { if history.canUndo { history.undo() }; return true }
            if flags == [.command, .shift] { if history.canRedo { history.redo() }; return true }
        }
        return super.performKeyEquivalent(with: event)
    }

    func clearSuggestion() { editor?.discardSuggestion() }

    func trackSuggestion(session: String, seq: Int) {
        guard let editor, !ending, send != nil else { return }
        editor.track(session: session, seq: seq, value: confirmed, selection: selection)
    }

    func suggest(_ message: [String: Any]) {
        guard !ending, send != nil else { return }
        editor?.suggest(message)
    }

    func retire() {
        send = nil
        editor?.retire()
        history.removeAllActions()
        picker?.target = nil
        levelPopup?.target = nil
        clear?.target = nil
    }

    private func report(_ action: String) {
        guard let send, !ending, !isComposing else { return }
        if let editor {
            let oldSelection = selection
            selection = editor.selectedRange()
            let next = editor.string
            if action == "change", oldSelection == selection, confirmed.utf16.elementsEqual(next.utf16) { return }
            confirmed = next
        }
        if action != "change" { ending = true }
        send(action, confirmed, selection)
    }

    private static var calendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(secondsFromGMT: 0)!
        return c
    }

    private static func iso(_ date: Date) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
    }

    private static func parse(_ value: String) -> Date? {
        let parts = value.split(separator: "-").compactMap { Int($0) }
        guard value.utf8.count == 10, parts.count == 3, (1900...9999).contains(parts[0]),
              (1...12).contains(parts[1]), (1...31).contains(parts[2]),
              let date = calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])),
              iso(date) == value else { return nil }
        return date
    }

    private func showDate() {
        picker?.isHidden = confirmed.isEmpty
        clear?.title = confirmed.isEmpty ? "选择日期" : "×"
        clear?.setAccessibilityLabel(confirmed.isEmpty ? "选择日期，默认今天" : "清除日期")
        needsLayout = true
    }

    @objc private func toggleDate() {
        var local = Self.calendar
        local.timeZone = .current
        let today = local.dateComponents([.year, .month, .day], from: Date())
        commitChoice(confirmed.isEmpty ? Self.iso(Self.calendar.date(from: today)!) : "")
        activate()
    }

    @objc private func changed() {
        if let picker { commitChoice(Self.iso(picker.dateValue)) }
        else if let choice = levelPopup?.titleOfSelectedItem { commitChoice(choice) }
    }

    private func commitChoice(_ value: String) {
        guard send != nil, !ending, value != confirmed else { return }
        let previous = confirmed
        history.registerUndo(withTarget: self) { $0.commitChoice(previous) }
        confirmed = value
        if let picker {
            if let date = Self.parse(value) { picker.dateValue = date }
            showDate()
        } else { levelPopup?.selectItem(withTitle: value) }
        report("change")
    }
}

@available(macOS 14.0, *)
private func formNavigation(_ event: NSEvent) -> String? {
    guard event.modifierFlags.intersection([.control, .option, .command]).isEmpty else { return nil }
    switch event.keyCode {
    case 48: return event.modifierFlags.contains(.shift) ? "previous" : "next"
    case 53: return "cancel"
    case 36, 76: return "done"
    default: return nil
    }
}

@available(macOS 14.0, *)
@MainActor private final class FormDateButton: NSButton {
    override var acceptsFirstResponder: Bool { true }
    override func resignFirstResponder() -> Bool {
        guard super.resignFirstResponder() else { return false }
        (superview as? NativeFormControl)?.didResign()
        return true
    }
    var navigate: ((String) -> Void)?
    override func keyDown(with event: NSEvent) {
        if let action = formNavigation(event) {
            if action == "done" { performClick(nil) } else { navigate?(action) }
        } else { super.keyDown(with: event) }
    }
}

@available(macOS 14.0, *)
@MainActor private final class FormDatePicker: NSDatePicker {
    override func resignFirstResponder() -> Bool {
        guard super.resignFirstResponder() else { return false }
        (superview as? NativeFormControl)?.didResign()
        return true
    }
    var navigate: ((String) -> Void)?
    override func keyDown(with event: NSEvent) {
        if let action = formNavigation(event) {
            if action != "cancel" { sendAction(self.action, to: target) }
            navigate?(action)
        } else { super.keyDown(with: event) }
    }
}

@available(macOS 14.0, *)
@MainActor private final class FormLevelMenu: NSPopUpButton {
    override func resignFirstResponder() -> Bool {
        guard super.resignFirstResponder() else { return false }
        (superview as? NativeFormControl)?.didResign()
        return true
    }
    var navigate: ((String) -> Void)?
    override func keyDown(with event: NSEvent) {
        if let action = formNavigation(event) { navigate?(action) }
        else { super.keyDown(with: event) }
    }
}

// Captured only when the bridge sends an apply. No ranges or text from a
// reply are ever used to replace a selection or reconstruct the original.
struct FormSuggestion {
    let session: String
    let seq: Int
    let value: String
    let start: Int

    @MainActor static func insertAsOneEdit(_ text: String, into editor: NSTextView) {
        guard !editor.hasMarkedText(), editor.selectedRanges.count == 1, editor.selectedRange().length == 0 else { return }
        editor.breakUndoCoalescing()
        editor.insertText(text, replacementRange: editor.selectedRange())
        editor.breakUndoCoalescing()
    }

    func matches(_ text: String, selection: NSRange, focused: Bool, composing: Bool) -> Bool {
        focused && !composing && selection == NSRange(location: start, length: 0)
            && value.utf16.elementsEqual(text.utf16)
    }

    // Coordinates in a flipped TextKit view. If the next glyph would be
    // covered, offer the complete phrase in a small strip beside the line.
    static func placement(caret: NSRect, size: NSSize, inline: Bool, viewport: NSRect,
                          host: NSRect) -> (box: NSRect, strip: Bool)? {
        guard caret.height > 0, viewport.contains(NSPoint(x: caret.minX, y: caret.midY)) else { return nil }
        let box = NSRect(x: ceil(caret.maxX) + 1, y: round(caret.midY - size.height / 2),
                         width: size.width, height: size.height)
        if inline && viewport.contains(box) && host.contains(box) { return (box, false) }
        let width = size.width + 12, height = size.height + 6
        let x = max(host.minX, min(box.minX, host.maxX - width))
        for y in [ceil(caret.maxY) + 2, floor(caret.minY) - height - 2] {
            let strip = NSRect(x: x, y: y, width: width, height: height)
            if host.contains(strip) { return (strip, true) }
        }
        return nil
    }

    // nil means unrelated. An empty reply retracts just this edit's preview.
    func reply(_ message: [String: Any], limit: Int) -> String? {
        func integer(_ key: String) -> Int? {
            guard let number = message[key] as? NSNumber,
                  CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
            return number as? Int
        }
        guard message["session"] as? String == session, integer("seq") == seq,
              integer("start") == start, let suffix = message["suffix"] as? String else { return nil }
        // Match the shared completion policy. In particular, never insert
        // line breaks, control characters, markup or invisible suffixes.
        guard suffix.utf16.count <= min(64, limit - value.utf16.count),
              suffix.unicodeScalars.allSatisfy({
                  (0x3400...0x9fff).contains($0.value) || "，。；：！？、（）《》“”‘’…—".unicodeScalars.contains($0)
              }) else { return "" }
        return suffix
    }
}

@MainActor private final class FormTail: NSView {
    let text: NSAttributedString
    let measured: NSSize
    var strip = false
    private(set) var painted = false
    init(_ suffix: String, font: NSFont) {
        text = NSAttributedString(string: suffix, attributes: [.font: font, .foregroundColor: NSColor.secondaryLabelColor])
        measured = NSRect(origin: .zero, size: text.size()).integral.size
        super.init(frame: .zero)
        setAccessibilityElement(false)
    }
    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
    override func draw(_ dirtyRect: NSRect) {
        if strip {
            let path = NSBezierPath(roundedRect: bounds.insetBy(dx: 0.5, dy: 0.5), xRadius: 5, yRadius: 5)
            NSColor.textBackgroundColor.setFill()
            path.fill()
            NSColor.separatorColor.setStroke()
            path.stroke()
        }
        text.draw(at: strip ? NSPoint(x: 6, y: 3) : .zero)
        if dirtyRect.contains(bounds) { painted = true }
    }
}

@available(macOS 14.0, *)
@MainActor private final class FormTextView: NSTextView {
    private var request: FormSuggestion?
    private var tail: FormTail?
    private var replaying = false

    func track(session: String, seq: Int, value: String, selection: NSRange) {
        discardSuggestion()
        guard !replaying, !composing, selection.length == 0, selection.location > 0, selection.location <= value.utf16.count,
              selectedRanges.count == 1, !history.isUndoing, !history.isRedoing else { return }
        request = FormSuggestion(session: session, seq: seq, value: value, start: selection.location)
    }

    private func hideTail() {
        guard let tail else { return }
        self.tail = nil
        tail.removeFromSuperview()
        setAccessibilityHelp(nil)
    }

    override func viewWillMove(toWindow newWindow: NSWindow?) {
        discardSuggestion()
        super.viewWillMove(toWindow: newWindow)
    }

    @objc private func viewportChanged(_ note: Notification) {
        if tail != nil { discardSuggestion() }
    }

    func discardSuggestion() {
        request = nil
        hideTail()
    }

    private var host: NSView? { (enclosingScrollView?.superview as? NativeFormControl)?.superview }

    private func placement(_ candidate: FormTail) -> NSRect? {
        guard let request, let host, let window, window.isKeyWindow, window.isVisible, window.attachedSheet == nil,
              !isHiddenOrHasHiddenAncestor, isEditable, selectedRanges.count == 1,
              request.matches(string, selection: selectedRange(), focused: window.firstResponder === self,
                              composing: composing) else { return nil }
        let caret = selectedRange()
        var actual = caret
        let screen = firstRect(forCharacterRange: caret, actualRange: &actual)
        guard actual.location == caret.location else { return nil }
        let rect = convert(window.convertFromScreen(screen), from: nil)
        let text = request.value as NSString
        let end = caret.location == text.length || text.character(at: caret.location) == 10
        let size = candidate.measured
        guard let result = FormSuggestion.placement(caret: rect, size: size, inline: end,
            viewport: visibleRect, host: convert(host.visibleRect, from: host)) else { return nil }
        candidate.strip = result.strip
        return convert(result.box, to: host)
    }

    func suggest(_ message: [String: Any]) {
        guard let suffix = request?.reply(message, limit: cap) else { return }
        // A withdrawal ends this sequence, including any offer still in flight.
        guard !suffix.isEmpty else { discardSuggestion(); return }
        hideTail()
        guard let font else { return }
        let candidate = FormTail(suffix, font: font)
        guard let host, let box = placement(candidate) else { return }
        candidate.frame = box
        tail = candidate
        host.addSubview(candidate, positioned: .above, relativeTo: nil)
        setAccessibilityHelp("建议补全“" + suffix + "”。按 Tab 采纳，按 Esc 收起。")
    }

    private func visibleSuffix() -> String? {
        guard let tail, tail.painted, tail.superview === host, !tail.isHiddenOrHasHiddenAncestor,
              tail.visibleRect.contains(tail.bounds),
              placement(tail) == tail.frame else { return nil }
        return tail.text.string
    }

    @objc private func lostKey(_ note: Notification) {
        if note.object as? NSWindow === window { discardSuggestion() }
    }

    var multiline = false
    var cap = Int.max
    var report: ((String) -> Void)?
    private let history = UndoManager()
    override var undoManager: UndoManager? { history }
    private var changing = false
    private var pending: (target: NSRange, original: String, selection: NSRange)?
    var composing: Bool { changing || pending != nil || hasMarkedText() }

    func accepts(_ text: String) -> Bool {
        !text.utf16.contains(0) && !text.utf16.contains(13) && !text.utf16.contains(0xfffc) &&
            (multiline || text.rangeOfCharacter(from: .newlines) == nil)
    }

    func valid(_ range: NSRange, in text: NSString) -> Bool {
        func edge(_ offset: Int) -> Bool {
            offset == text.length || !(0xdc00...0xdfff).contains(text.character(at: offset))
        }
        return range.location >= 0 && range.location <= text.length &&
            range.length >= 0 && range.length <= text.length - range.location &&
            edge(range.location) && edge(NSMaxRange(range))
    }

    func observeChanges() {
        NotificationCenter.default.addObserver(self, selector: #selector(lostKey(_:)),
                                               name: NSWindow.didResignKeyNotification, object: nil)
        for view in [self as NSView, enclosingScrollView?.contentView].compactMap({ $0 }) {
            NotificationCenter.default.addObserver(self, selector: #selector(viewportChanged(_:)),
                                                   name: NSView.frameDidChangeNotification, object: view)
        }
        if let clip = enclosingScrollView?.contentView {
            NotificationCenter.default.addObserver(self, selector: #selector(viewportChanged(_:)),
                                                   name: NSView.boundsDidChangeNotification, object: clip)
        }
        for name in [NSTextView.didChangeSelectionNotification, Notification.Name.NSUndoManagerDidUndoChange,
                     Notification.Name.NSUndoManagerDidRedoChange] {
            NotificationCenter.default.addObserver(self, selector: #selector(selectionChanged(_:)),
                name: name, object: name == NSTextView.didChangeSelectionNotification ? self : history)
        }
    }

    func retire() {
        discardSuggestion()
        report = nil
        NotificationCenter.default.removeObserver(self, name: NSWindow.didResignKeyNotification, object: nil)
        NotificationCenter.default.removeObserver(self, name: NSView.frameDidChangeNotification, object: self)
        if let clip = enclosingScrollView?.contentView {
            NotificationCenter.default.removeObserver(self, name: NSView.frameDidChangeNotification, object: clip)
            NotificationCenter.default.removeObserver(self, name: NSView.boundsDidChangeNotification, object: clip)
        }
        NotificationCenter.default.removeObserver(self, name: NSTextView.didChangeSelectionNotification, object: self)
        NotificationCenter.default.removeObserver(self, name: .NSUndoManagerDidUndoChange, object: history)
        NotificationCenter.default.removeObserver(self, name: .NSUndoManagerDidRedoChange, object: history)
        history.removeAllActions()
    }

    @objc private func selectionChanged(_ notification: Notification) {
        if notification.object as? UndoManager === history {
            discardSuggestion()
            replaying = true
            defer { replaying = false }
            report?("change")
            return
        }
        if let request, selectedRanges.count != 1 || selectedRange() != NSRange(location: request.start, length: 0) {
            discardSuggestion()
        }
        guard !composing, !history.isUndoing, !history.isRedoing else { return }
        // Selection notifications also occur mid-edit. Only publish the settled pair.
        DispatchQueue.main.async { [weak self] in self?.report?("change") }
    }

    override func didChangeText() {
        discardSuggestion()
        super.didChangeText()
        if !composing && !history.isUndoing && !history.isRedoing { report?("change") }
    }

    override func shouldChangeText(in range: NSRange, replacementString text: String?) -> Bool {
        if !changing, let text {
            let old = string as NSString
            guard pending == nil, selectedRanges.count == 1, valid(range, in: old), accepts(text),
                  text.utf16.count <= cap - (old.length - range.length) else {
                NSSound.beep()
                return false
            }
        }
        return super.shouldChangeText(in: range, replacementString: text)
    }

    // Do not put provisional input into the undo stack. Keep the replaced text
    // so cancelling marked input over a selection cannot delete the selection.
    override func setMarkedText(_ value: Any, selectedRange selection: NSRange, replacementRange range: NSRange) {
        discardSuggestion()
        guard !changing, let raw = (value as? NSAttributedString)?.string ?? value as? String else { return }
        if raw.isEmpty { unmarkText(); return }
        guard valid(selection, in: raw as NSString) else { return }
        if pending == nil {
            let current = selectedRange()
            let target = range.location == NSNotFound ? current : range
            let old = string as NSString
            guard valid(target, in: old), selectedRanges.count == 1 else { return }
            breakUndoCoalescing()
            pending = (target, old.substring(with: target), current)
        } else if range.location != NSNotFound && range != markedRange() { return }
        changing = true
        history.disableUndoRegistration()
        defer { history.enableUndoRegistration(); changing = false }
        super.setMarkedText(value, selectedRange: selection, replacementRange: range)
    }

    private func restore() -> Bool {
        guard let pending else { return true }
        let marked = markedRange()
        guard hasMarkedText(), marked.location == pending.target.location,
              valid(marked, in: string as NSString) else { return false }
        history.disableUndoRegistration()
        defer { history.enableUndoRegistration() }
        super.insertText(pending.original, replacementRange: marked)
        breakUndoCoalescing()
        guard !hasMarkedText(), valid(pending.selection, in: string as NSString) else { return false }
        setSelectedRange(pending.selection)
        self.pending = nil
        return true
    }

    override func unmarkText() {
        guard pending != nil, !changing else { super.unmarkText(); return }
        changing = true
        defer { changing = false }
        _ = restore()
    }

    override func insertText(_ value: Any, replacementRange range: NSRange) {
        discardSuggestion()
        guard !changing, let raw = (value as? NSAttributedString)?.string ?? value as? String else { return }
        changing = true
        defer { changing = false; report?("change") }
        let target: NSRange
        if let pending {
            guard range.location == NSNotFound || range == markedRange() || range == pending.target,
                  restore(), !raw.isEmpty else { return }
            target = pending.target
        } else { target = range.location == NSNotFound ? selectedRange() : range }
        let text = raw.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
        let old = string as NSString
        guard valid(target, in: old), accepts(text),
              text.utf16.count <= cap - (old.length - target.length) else { NSSound.beep(); return }
        super.insertText(text, replacementRange: target)
    }

    override func paste(_ sender: Any?) { pasteAsPlainText(sender) }
    override func pasteAsPlainText(_ sender: Any?) {
        guard !composing, selectedRanges.count == 1,
              NSPasteboard.general.availableType(from: [.fileURL, .URL, .tiff, .png]) == nil,
              let plain = NSPasteboard.general.string(forType: .string), !plain.isEmpty else { NSSound.beep(); return }
        breakUndoCoalescing()
        insertText(plain, replacementRange: selectedRange())
        breakUndoCoalescing()
    }

    override func cancelOperation(_ sender: Any?) {
        if pending != nil { unmarkText() }
        else if !composing {
            let visible = visibleSuffix() != nil
            discardSuggestion()
            if !visible { report?("cancel") }
        }
    }
    override func insertTab(_ sender: Any?) {
        guard !composing else { return }
        let suffix = visibleSuffix()
        discardSuggestion()
        guard let suffix else { report?("next"); return }
        FormSuggestion.insertAsOneEdit(suffix, into: self)
    }
    override func insertBacktab(_ sender: Any?) { if !composing { report?("previous") } }
    override func insertNewline(_ sender: Any?) {
        guard !composing else { return }
        if multiline { super.insertNewline(sender) } else { report?("done") }
    }
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if event.modifierFlags.intersection(.deviceIndependentFlagsMask) == .command {
            if event.keyCode == 36 || event.keyCode == 76 {
                if !composing { report?("done") }
                return true
            }
            if composing && event.charactersIgnoringModifiers == "z" { unmarkText(); return true }
        }
        return super.performKeyEquivalent(with: event)
    }
    override func resignFirstResponder() -> Bool {
        discardSuggestion()
        guard report == nil || !composing else { return false }
        guard super.resignFirstResponder() else { return false }
        (enclosingScrollView?.superview as? NativeFormControl)?.didResign()
        return true
    }
}
