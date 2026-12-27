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

@available(macOS 14.0, *)
@MainActor private final class FormTextView: NSTextView {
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
        for name in [NSTextView.didChangeSelectionNotification, Notification.Name.NSUndoManagerDidUndoChange,
                     Notification.Name.NSUndoManagerDidRedoChange] {
            NotificationCenter.default.addObserver(self, selector: #selector(selectionChanged(_:)),
                name: name, object: name == NSTextView.didChangeSelectionNotification ? self : history)
        }
    }

    func retire() {
        report = nil
        NotificationCenter.default.removeObserver(self, name: NSTextView.didChangeSelectionNotification, object: self)
        NotificationCenter.default.removeObserver(self, name: .NSUndoManagerDidUndoChange, object: history)
        NotificationCenter.default.removeObserver(self, name: .NSUndoManagerDidRedoChange, object: history)
        history.removeAllActions()
    }

    @objc private func selectionChanged(_ notification: Notification) {
        if notification.object as? UndoManager === history {
            report?("change")
            return
        }
        guard !composing, !history.isUndoing, !history.isRedoing else { return }
        // Selection notifications also occur mid-edit. Only publish the settled pair.
        DispatchQueue.main.async { [weak self] in self?.report?("change") }
    }

    override func didChangeText() {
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
        else if !composing { report?("cancel") }
    }
    override func insertTab(_ sender: Any?) { if !composing { report?("next") } }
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
        guard report == nil || !composing else { return false }
        guard super.resignFirstResponder() else { return false }
        (enclosingScrollView?.superview as? NativeFormControl)?.didResign()
        return true
    }
}
