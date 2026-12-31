import AppKit
import CoreText

// One editor per focus session. Field values and offsets are shared with the
// DOM; document formatting, run attributes and attachments stay with the host.
@available(macOS 14.0, *)
@MainActor final class NativeFormControl: NSView {
    private var send: ((String, String, NSRange) -> Void)?
    private var ending = false
    enum PauseReason { case pdf, center }
    private(set) var pauseReason: PauseReason?
    private var paused: Bool { pauseReason != nil }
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

    override func draw(_ dirtyRect: NSRect) {
        super.draw(dirtyRect)
        // The original radio group or date is still live in WKWebView. Cover
        // it for the lifetime of the overlay, including the clear button and
        // the gaps around translucent controls. Text views own their backing.
        guard levelPopup != nil || picker != nil else { return }
        NSColor.textBackgroundColor.withAlphaComponent(1).setFill()
        NSBezierPath(rect: dirtyRect.intersection(bounds)).fill()
    }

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
        guard send != nil, !ending, !paused, !isComposing else { return }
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
        guard !paused else { return }
        DispatchQueue.main.async { [weak self] in
            guard let self, let window = self.window, self.send != nil, !self.paused else { return }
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

    // Activating the overlay blurs WKWebView even while our text view
    // remains the key window's first responder. Sample every edit separately.
    var ownsInputFocus: Bool {
        guard let editor, let window, !ending, send != nil else { return false }
        return window.isKeyWindow && window.isVisible && window.attachedSheet == nil &&
            window.firstResponder === editor && editor.canRequestSuggestion && editor.isEditable &&
            !editor.isHiddenOrHasHiddenAncestor
    }

    var reportingShortCommit: Bool { editor?.reportingShortCommit == true }

    func clearSuggestion() { editor?.discardSuggestion() }

    // Keep history only in its original text view while the verified
    // document is hidden. A hidden field must not keep accepting keys.
    func pause(_ reason: PauseReason) -> Bool {
        guard !paused, ownsInputFocus, let window, let editor,
              editor.string.utf16.elementsEqual(confirmed.utf16) else { return false }
        pauseReason = reason
        clearSuggestion()
        selection = editor.selectedRange()
        guard window.makeFirstResponder(nil) else { pauseReason = nil; return false }
        isHidden = true
        return true
    }

    func resume(in owner: NSView) -> Bool {
        guard let reason=pauseReason, superview === owner, !ending, send != nil, let editor, let window,
              window.isKeyWindow, window.isVisible, window.attachedSheet == nil,
              window.firstResponder === window || window.firstResponder == nil ||
                (reason == .center && window.firstResponder === owner),
              !isComposing, editor.isEditable,
              editor.string.utf16.elementsEqual(confirmed.utf16) else { return false }
        isHidden = false
        editor.setSelectedRange(selection)
        pauseReason = nil
        activate()
        return window.firstResponder === editor
    }

    func setHintReport(_ send: @escaping SuggestionEvidence.Report) {
        editor?.evidence.report=send
    }

    func setHintCancellation(_ cancel: @escaping (String, Int) -> Void) {
        editor?.cancelHint = cancel
    }

    func finishRejectedInput(_ capture: @escaping (String) -> Void) {
        editor?.rejectedInput = capture
    }

    func trackSuggestion(session: String, seq: Int) {
        guard let editor, !ending, !paused, send != nil else { return }
        editor.track(session: session, seq: seq, value: confirmed, selection: selection)
    }

    func suggest(_ message: [String: Any]) {
        guard !ending, !paused, send != nil else { return }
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
        guard let send, !ending, !paused, !isComposing else { return }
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

// Both TextKit editors own their history. Several bridge callbacks may run
// in one AppKit turn, even after TextKit has stopped coalescing keystrokes.
// Split only at a real edit. An empty group after Tab would eat the first
// Undo, and closing the event group without replacing it unbalances AppKit.
@MainActor final class SuggestionUndoManager: UndoManager {
    private var boundary = false

    func separateNextEdit() { boundary = true }

    func beforeEdit() {
        guard boundary, isUndoRegistrationEnabled, !isUndoing, !isRedoing else { return }
        boundary = false
        guard groupsByEvent, groupingLevel == 1 else { return }
        endUndoGrouping()
        beginUndoGrouping()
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
        guard !text.isEmpty, !editor.hasMarkedText(), editor.selectedRanges.count == 1,
              editor.selectedRange().length == 0 else { return }
        let history = editor.undoManager as? SuggestionUndoManager
        editor.breakUndoCoalescing()
        history?.separateNextEdit()
        editor.insertText(text, replacementRange: editor.selectedRange())
        editor.breakUndoCoalescing()
        history?.separateNextEdit()
    }

    func matches(_ text: String, selection: NSRange, focused: Bool, composing: Bool) -> Bool {
        focused && !composing && selection == NSRange(location: start, length: 0)
            && value.utf16.elementsEqual(text.utf16)
    }

    // Coordinates in a flipped TextKit view. If the next glyph would be
    // covered, offer the complete phrase in a small strip beside the line.
    static func placement(caret: NSRect, size: NSSize, inline: Bool, viewport: NSRect,
                          host: NSRect, preferAbove: Bool = false) -> (box: NSRect, strip: Bool)? {
        guard caret.height > 0, viewport.contains(NSPoint(x: caret.minX, y: caret.midY)) else { return nil }
        let box = NSRect(x: ceil(caret.maxX) + 1, y: round(caret.midY - size.height / 2),
                         width: size.width, height: size.height)
        if inline && viewport.contains(box) && host.contains(box) { return (box, false) }
        let width = size.width + 12, height = size.height + 6
        // Keep the menu in the edit column even when the window also hosts
        // a preview. A very narrow field can still use the wider host.
        let column = viewport.intersection(host)
        let span = column.width >= width ? column : host
        let x = max(span.minX, min(box.minX, span.maxX - width))
        let above = floor(caret.minY) - height - 2, below = ceil(caret.maxY) + 2
        for y in (preferAbove ? [above, below] : [below, above]) {
            let strip = NSRect(x: x, y: y, width: width, height: height)
            if host.contains(strip) { return (strip, true) }
        }
        return nil
    }

    private func validSuffix(_ suffix: String, limit: Int) -> Bool {
        suffix.utf16.count <= min(64, limit - value.utf16.count) &&
            suffix.unicodeScalars.allSatisfy {
                (0x3400...0x9fff).contains($0.value) || "，。；：！？、（）《》“”‘’…—".unicodeScalars.contains($0)
            }
    }

    // nil means unrelated. An empty prefix may still have explicit choices.
    func reply(_ message: [String: Any], limit: Int) -> String? {
        func integer(_ key: String) -> Int? {
            guard let number = message[key] as? NSNumber,
                  CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
            return number as? Int
        }
        guard message["session"] as? String == session, integer("seq") == seq,
              integer("start") == start, let suffix = message["suffix"] as? String else { return nil }
        return validSuffix(suffix, limit: limit) ? suffix : ""
    }

    func offer(_ message: [String: Any], limit: Int) -> FormOffer? {
        guard let suffix = reply(message, limit: limit) else { return nil }
        // A rejected prefix must not be reinterpreted as an ambiguous offer.
        guard suffix == message["suffix"] as? String else { return .withdrawn }
        guard let raw = message["alternatives"] else {
            return message["ranked"] == nil ? FormOffer(prefix: suffix) : .withdrawn
        }
        guard let items = raw as? [Any], (2...5).contains(items.count),
              let options = items as? [String],
              options.allSatisfy({ !$0.isEmpty && validSuffix($0, limit: limit) }),
              Set(options).count == options.count else { return .withdrawn }
        if let flag = message["ranked"] {
            // Only an explicit JSON true can designate a complete first choice.
            // NSNumber(1) also casts to Bool in Swift, so check its CF type.
            guard let number = flag as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID(),
                  number.boolValue, !suffix.isEmpty, options.first == suffix else { return .withdrawn }
        } else {
            guard options.allSatisfy({ $0.hasPrefix(suffix) }) else { return .withdrawn }
        }
        // This display hint has no authority over the default or insertion.
        let flag = message["previewChoices"] as? NSNumber
        let preview = suffix.isEmpty && flag.map {
            CFGetTypeID($0) == CFBooleanGetTypeID() && $0.boolValue
        } == true
        return FormOffer(prefix: suffix, alternatives: options, previewChoices: preview)
    }
}

// One native owner. A worker receipt may enrich this exact edit, but
// never replace the prefix a user has already seen or reorder an open list.
@MainActor final class FormPrediction {
    typealias Reply = @MainActor @Sendable ([String], Bool) -> Void
    typealias Cancel = @MainActor () -> Void
    static var send: ((String, [String:String], @escaping Reply) -> Cancel?)?
    private static weak var active: FormPrediction?
    private var measurement: (@MainActor (Bool,[Int])->Void)?
    private var delivery: (@MainActor (SuggestionEvidence.Action)->Void)?
    static func captureDelivery() -> (@MainActor (SuggestionEvidence.Action)->Void)? {
        guard let owner=active,let key=owner.token,let event=owner.delivery else{return nil}
        return { [weak owner] action in
            guard let owner,active === owner,owner.token==key else{return}
            event(action)
        }
    }
    // Captured during the immediate send, never looked up when a reply arrives.
    static func captureMeasurement() -> (@MainActor (Bool,[Int])->Void)? {
        guard let owner=active,let key=owner.token,let measure=owner.measurement else{return nil}
        return { [weak owner] done,values in
            guard let owner,active === owner,owner.token==key else{return}
            measure(done,values)
        }
    }
    private var token: UUID?
    private var cancel: Cancel?
    private var retract: (() -> Void)?
    var armed: Bool { token != nil }

    static func revoke() {
        let clear = active?.retract
        active?.invalidate()
        clear?()
    }

    func invalidate() {
        if Self.active === self { Self.active = nil }
        let previous = cancel
        token = nil
        cancel = nil
        retract = nil
        measurement = nil
        delivery = nil
        previous?()
    }

    @discardableResult
    func start(_ message: [String:Any], request: FormSuggestion, field: String,
               text: NSString, room: Int, editor: NSTextView, evidence: SuggestionEvidence? = nil,
               replay: @escaping ([String]) -> Bool, remove: @escaping () -> Void) -> Bool {
        guard let send = Self.send, !armed, room > 0, let window = editor.window, window.isKeyWindow,
              window.firstResponder === editor, !editor.hasMarkedText(), editor.isEditable,
              !editor.isHiddenOrHasHiddenAncestor, editor.selectedRanges.count == 1,
              editor.selectedRange() == NSRange(location: request.start, length: 0),
              let info = message["prediction"] as? [String:String],
              Set(info.keys) == Set(["kind","prefix","field","grant"]),
              info["field"] == field, field == "title" || field == "body",
              let prefix = info["prefix"], (1...120).contains(prefix.utf16.count),
              request.start >= prefix.utf16.count, request.start <= text.length,
              request.start == text.length || (field == "body" && text.character(at: request.start) == 10),
              text.substring(with: NSRange(location: request.start - prefix.utf16.count,
                                           length: prefix.utf16.count)).utf16.elementsEqual(prefix.utf16)
        else { return false }
        Self.revoke()
        let key = UUID()
        token = key
        Self.active = self
        measurement=evidence?.meter()
        delivery=evidence?.observer()
        let cancel = send(request.session, info) { [weak self] words, end in
            guard let self, self.token == key, Self.active === self else { return }
            if end { self.cancel = nil }
            let fitting = words.filter { !$0.isEmpty && $0.utf16.count <= min(room,10) &&
                $0.unicodeScalars.allSatisfy { (0x3400...0x9fff).contains($0.value) } }
            if !fitting.isEmpty, replay(fitting), self.token == key { self.retract = remove }
            if end && self.retract == nil { self.invalidate() }
        }
        guard token == key, let cancel else {
            if token == key { invalidate() }
            return false
        }
        self.cancel = cancel
        return true
    }
}

struct FormOffer: Equatable {
    private(set) var generated = Set<String>()
    // The model can agree with a secondary local choice. Remember that word
    // for presentation only. The choice stays local and keeps its position.
    private var agreement: String?
    private var agreementLeads = false

    func annotated(_ word: String) -> String {
        generated.contains(word) ? word + " · AI" : word
    }

    // Show up to two whole words without changing the gray Tab target or
    // expanded list. If space runs out, keep the original one-word badge.
    func predictionPreview(fits: (String) -> Bool) -> (examples: [String], label: String)? {
        guard !expanded, !prefix.isEmpty, !generated.isEmpty, alternatives.count > 1 else { return nil }
        let rest = alternatives.filter { $0 != prefix && generated.contains($0) }
        let modelFirst = generated.contains(prefix)
        let examples: [String]
        if modelFirst {
            examples = Array(rest.prefix(2))
        } else {
            guard let first = rest.first, let second = agreement ?? rest.dropFirst().first else { return nil }
            examples = agreementLeads ? [second, first] : [first, second]
        }
        for count in stride(from: examples.count, through: modelFirst ? 1 : 2, by: -1) {
            let words = Array(examples.prefix(count))
            let text = "另选  " + (modelFirst ? words : words.map(annotated)).joined(separator: "、")
            // A fourth, longer prediction can arrive after the first
            // reply. Drop the count before dropping an already shown word.
            for end in ["   共\(alternatives.count)项 ⌥↓", "  ⌥↓"] where fits(text + end) {
                return (words, text + end)
            }
            // Keep a local alternative backed by the first model response
            // next to the distinct AI suggestion when only the text fits.
            if !modelFirst, agreement != nil, words.count == 2 {
                let compact = words.map(annotated).joined(separator: "、") + " ⌥↓"
                if fits(compact) { return (words, compact) }
            }
        }
        return nil
    }

    var primaryOnly: FormOffer {
        var result = FormOffer(prefix: prefix)
        if generated.contains(prefix) { result.generated.insert(prefix) }
        return result
    }

    func appendingPrediction(_ words: [String]) -> Self? {
        guard !expanded, !words.isEmpty else { return nil }
        var list = alternatives
        if list.isEmpty && !prefix.isEmpty { list = [prefix] }
        var fresh = generated
        // Preserve all five local choices. The verified worker can add three
        // first tokens and a single optional extension, never a second page
        // of model traffic. A list opened by the user is frozen above.
        for word in words where fresh.count < 4 && list.count < 9 && !list.contains(word) && word != prefix {
            list.append(word)
            fresh.insert(word)
        }
        guard fresh != generated else { return nil }
        var result = FormOffer(prefix: self == .withdrawn ? list[0] : prefix,
                               alternatives: list.count > 1 ? list : [], previewChoices: previewChoices)
        result.generated = fresh
        // Only the first answer may pick a shared word. A later completion
        // must not replace a word the user has already seen.
        if generated.isEmpty, !prefix.isEmpty, !fresh.contains(prefix) {
            result.agreement = words.first { $0 != prefix && alternatives.contains($0) }
            // A single shared alternative supplies a clear ordering signal.
            // With several matches keep the distinct model example first,
            // as in the compact badge. Never move an existing Tab target.
            if let agreed = result.agreement, words.first(where: { $0 != prefix }) == agreed {
                result.agreementLeads = !words.contains {
                    $0 != prefix && $0 != agreed && alternatives.contains($0)
                }
            }
        } else {
            result.agreement = agreement
            result.agreementLeads = agreementLeads
        }
        return result
    }


    // The exact collapsed text, either a single suggestion, shared part or ranked first choice.
    let prefix: String
    // Compare duplicate callbacks in wire order, even after a menu promotion.
    private var promotedFrom: Int?
    var sourceAlternatives: [String] {
        guard let promotedFrom else { return alternatives }
        var source = alternatives
        let item = source.removeFirst()
        source.insert(item, at: promotedFrom)
        return source
    }
    private(set) var alternatives: [String]
    private(set) var expanded = false
    private(set) var index: Int?
    let previewChoices: Bool
    init(prefix: String, alternatives: [String] = [], previewChoices: Bool = false) {
        self.prefix = prefix
        self.alternatives = alternatives
        self.previewChoices = previewChoices && prefix.isEmpty && alternatives.count > 1
    }

    func promoting(_ suffix: String) -> Self {
        guard !expanded, promotedFrom == nil, let i = alternatives.firstIndex(of: suffix), i > 0 else { return self }
        var result = self
        result.promotedFrom = i
        result.alternatives.remove(at: i)
        result.alternatives.insert(suffix, at: 0)
        return result
    }

    static let withdrawn = FormOffer(prefix: "")

    // All options are full suffixes; never prepend the common part twice.
    var insertion: String? {
        if expanded { return index.map { alternatives[$0] } }
        return prefix.isEmpty ? nil : prefix
    }

    func ignoresTabRepeat(_ event: NSEvent) -> Bool {
        insertion != nil && event.type == .keyDown && event.keyCode == 48 && event.isARepeat
    }

    func clickedSuffix(at row: Int) -> String? {
        guard expanded, alternatives.indices.contains(row) else { return nil }
        return alternatives[row]
    }

    // The compact list previews the first item before any explicit selection.
    func nextPage() -> FormOffer? {
        guard expanded, !alternatives.isEmpty else { return nil }
        var next = self
        next.index = ((index ?? 0) + 1) % alternatives.count
        return next
    }

    func moving(down: Bool, option: Bool) -> FormOffer? {
        guard !alternatives.isEmpty else { return nil }
        var next = self
        if !expanded {
            guard option && down else { return nil }
            next.expanded = true
        } else {
            guard !option else { return nil }
            let count = alternatives.count
            next.index = ((index ?? (down ? -1 : 0)) + (down ? 1 : -1) + count) % count
        }
        return next
    }

    var help: String { help(tabAdvances: true) }

    func help(tabAdvances: Bool) -> String {
        if expanded {
            guard let index else {
                let tab = tabAdvances ? "前往下一栏" : "收起候选"
                return "共\(alternatives.count)项。尚未选择。请先用上下键选择再按 Tab 采纳，或直接点击候选。直接按 Tab \(tab)，Esc 收起。"
            }
            let current = "第\(index + 1)项，\(alternatives[index])。"
            return "共\(alternatives.count)项。"+current+"上下键选择，Tab 采纳，或直接点击候选，Esc 收起。"
        }
        let hint = prefix.isEmpty ? "" : "建议补全“" + prefix + "”。按 Tab 采纳。"
        let more = alternatives.isEmpty ? "" : "有\(alternatives.count)个候选，点击标志或按 Option 加下方向键展开。"
        return hint + more + "按 Esc 收起。"
    }
}

// At a line break one Option-Down can produce moveForward: followed by
// moveToEndOfParagraph:. Let the input method dispatch commands first.
// Swallow the second command only if this very event opened a visible list.
@MainActor final class FormArrowSequence {
    private weak var openedBy: NSEvent?

    func consume(_ command: Selector, in editor: NSTextView, select: (NSEvent) -> Bool) -> Bool {
        guard let event = NSApp.currentEvent, event.type == .keyDown,
              let window = editor.window, event.window === window else { return false }
        let end = command == #selector(NSResponder.moveToEndOfParagraph(_:))
        if end, event === openedBy {
            openedBy = nil
            return true
        }
        let forward = command == #selector(NSResponder.moveForward(_:))
        if forward {
            guard event.keyCode == 125,
                  event.modifierFlags.intersection([.command,.shift,.control,.option]) == .option else { return false }
        } else if !end && command != #selector(NSResponder.moveDown(_:)) &&
                          command != #selector(NSResponder.moveUp(_:)) { return false }
        guard select(event) else { return false }
        if forward { openedBy = event }
        return true
    }
}

// A single physical Tab that accepted text must not turn into navigation
// between hints. Keep only the disposition of the last press, never its text.
struct FormTabSequence {
    private var accepted = false

    mutating func ignores(_ event: NSEvent, offer: FormOffer?) -> Bool {
        guard event.type == .keyDown, event.keyCode == 48 else { return false }
        if event.isARepeat { return accepted || offer?.ignoresTabRepeat(event) == true }
        accepted = offer?.insertion != nil
        return false
    }
}

// One focused field only. Votes contain a session-salted, process-local
// set fingerprint, chosen ordinal and offsets, never document or option text.
struct FormChoiceHistory {
    private struct Vote {
        let group: Int
        let ordinal: Int
        let anchor: Int
        let end: Int
        let opener: Int?
        let continuation: Int?
    }

    // Compare both occurrences in the live field. Never retain or hash
    // surrounding prose. The only standalone prompts are fixed public cues.
    private static let openers = ["请", "请您", "敬请", "烦请", "恳请", "建议"]
    private static let breaks = CharacterSet(charactersIn: "。！？!?\r\n")
    private static let separators = CharacterSet(charactersIn: "，；：,;:")
    private static func context(_ text: NSString, at end: Int, options: [String]) -> [String]? {
        guard end > 0, end <= text.length else { return nil }
        let start = max(0, end - 160)
        let window = text.substring(with: NSRange(location: start, length: end - start))
        var parts = window.components(separatedBy: breaks)
        if start > 0 { parts.removeFirst() } // do not match a truncated clause
        guard let last = parts.popLast() else { return nil }
        // Keep the whole request with its lead-in, so a shared transition
        // after a change of subject cannot hide the preceding sentence.
        let request = last.trimmingCharacters(in: .whitespaces)
        let tail = request.rangeOfCharacter(from: separators, options: .backwards)?.upperBound ?? request.startIndex
        let clause = request[tail...].trimmingCharacters(in: .whitespaces)
        guard clause.count >= 2 || openers.contains(clause) else { return nil }
        // A transition may also occupy its own line. Keep its subject,
        // stopping at a previous occurrence of this completed request.
        var scope = [request]
        for part in parts.reversed() {
            let topic = part.trimmingCharacters(in: .whitespaces)
            if topic.isEmpty { continue }
            if topic.hasPrefix(request), options.contains(String(topic.dropFirst(request.count))) {
                if scope.count > 1 { break }
                continue
            }
            scope.append(topic)
            if scope.count == 3 { break }
        }
        return scope.count > 1 || start == 0 ? scope.reversed() : nil
    }

    // Changes before the end of an accepted phrase invalidate its offsets.
    mutating func editing(from start: Int) {
        if let pending, start < pending.vote.end { self.pending = nil }
        if !votes.isEmpty { votes.removeAll { start < $0.end } }
    }

    private var session: UUID?
    private var pending: (seq: Int, vote: Vote)?
    private var votes: [Vote] = []

    mutating func reset() { self = Self() }

    mutating func track(_ id: String) {
        if let session, session != UUID(uuidString: id) { reset() }
    }

    // Only an explicit visible row can reach here. insertText synchronously
    // reports the new value; a vetoed edit does not arm a new request.
    mutating func stage(_ offer: FormOffer, row: Int, before: FormSuggestion, after: FormSuggestion) {
        guard offer.generated.isEmpty, let suffix = offer.clickedSuffix(at: row), let id = UUID(uuidString: before.session),
              before.session == after.session, after.seq > 0, after.seq - 1 == before.seq,
              before.start >= 0, before.start <= before.value.utf16.count,
              after.start == before.start + suffix.utf16.count,
              after.value.utf16.count == before.value.utf16.count + suffix.utf16.count,
              (after.value as NSString).substring(with: NSRange(location: before.start, length: suffix.utf16.count)) == suffix
        else { return }
        track(before.session)
        session = id
        let items = offer.alternatives.sorted()
        guard let ordinal = items.firstIndex(of: suffix) else { return }
        guard let scope = Self.context(before.value as NSString, at: before.start, options: items) else { return }
        let opener = scope.count == 1 ? Self.openers.firstIndex(of: scope[0]) : nil
        // A committed short head can leave an exact menu of continuations.
        // Hash only the admitted options, never any bytes from the draft.
        var continuation: Int?
        if ordinal > 0, items.count >= 3, items.allSatisfy({ $0.hasPrefix(items[0]) }) {
            let rest = items.dropFirst().map { String($0.dropFirst(items[0].count)) }
            continuation = fingerprint(rest, id)
        }
        pending = (after.seq, Vote(group: fingerprint(items, id), ordinal: ordinal,
                                   anchor: before.start, end: after.start, opener: opener, continuation: continuation))
    }

    private func fingerprint(_ items: [String], _ id: UUID) -> Int {
        var hash = Hasher()
        hash.combine(id)
        hash.combine(items)
        return hash.finalize()
    }

    // mac-form-fields.apply advances seq only after accepting the edit, never
    // skips a seq and queues hints afterwards. A validated, nonempty reply for
    // this or a later edit therefore confirms the write. No reply, no vote.
    mutating func order(_ offer: FormOffer, for edit: FormSuggestion) -> FormOffer {
        guard let session, UUID(uuidString: edit.session) == session, offer != .withdrawn,
              !offer.expanded else { return offer }
        if let pending {
            guard edit.seq >= pending.seq else { return offer }
            if votes.count == 16 { votes.removeFirst() }
            votes.append(pending.vote)
            self.pending = nil
        }
        guard offer.alternatives.count > 1, !votes.isEmpty else { return offer }
        let text = edit.value as NSString
        guard edit.start > 0, edit.start <= text.length else { return offer }
        let items = offer.alternatives.sorted()
        let group = fingerprint(items, session)
        guard votes.contains(where: { $0.group == group || $0.continuation == group }),
              let current = Self.context(text, at: edit.start, options: items), let clause = current.last else { return offer }
        var counts = [Int](repeating: 0, count: items.count)
        var best = 0
        for vote in votes {
            let continued = vote.continuation == group
            guard continued || vote.group == group else { continue }
            let index = continued ? vote.ordinal - 1 : vote.ordinal
            guard items.indices.contains(index) else { continue }
            let opening = vote.opener.map { index in
                let prompt = Self.openers[index]
                return !continued && current.count == 1 && (clause == prompt ||
                    items.contains(where: { clause == prompt + $0 }))
            } ?? false
            if !opening {
                // For a continuation, compare the shared head on both sides
                // as part of the live clause, not just the remaining suffix.
                let at = vote.end - items[index].utf16.count
                guard continued ? at > vote.anchor : at == vote.anchor,
                      vote.end <= edit.start,
                      text.substring(with: NSRange(location: at, length: vote.end - at)) == items[index],
                      Self.context(text, at: at, options: items) == current else { continue }
            }
            counts[index] += 1
            if counts[index] >= counts[best] { best = index }
        }
        return counts[best] > 0 ? offer.promoting(items[best]) : offer
    }
}

// A press belongs to one rendered tail and one screen position. Once
// the pointer leaves its target, returning to that target cannot re-arm it.
struct FormTailPointer {
    enum Target: Equatable { case expand, nextPage, row(Int) }
    private var pressed: Target?
    private var origin = NSRect.zero

    mutating func begin(_ target: Target?, screen: NSRect) {
        pressed = target
        origin = screen
    }

    mutating func drag(_ target: Target?, screen: NSRect) {
        if target != pressed || origin != screen { pressed = nil }
    }

    mutating func end(_ target: Target?, screen: NSRect) -> Target? {
        defer { pressed = nil }
        return origin == screen && target == pressed ? pressed : nil
    }
}

struct FormTailLayout {
    // Only the preview wraps. The editor always inserts the original suffix.
    static func fragments(_ text: NSAttributedString, maxWidth: CGFloat,
                          width: (NSAttributedString) -> CGFloat) -> [NSAttributedString] {
        guard maxWidth > 0, width(text) > maxWidth else { return [text] }
        let typesetter = CTTypesetterCreateWithAttributedString(text)
        var start = 0, rows: [NSAttributedString] = []
        while start < text.length {
            var count = CTTypesetterSuggestLineBreak(typesetter, start, maxWidth)
            if count == 0 { count = CTTypesetterSuggestClusterBreak(typesetter, start, maxWidth) }
            guard count > 0 else { return [text] }
            var run = text.attributedSubstring(from: NSRange(location: start, length: count))
            // Punctuation can hang past a suggested break. Measure again
            // with the same metrics used by draw before choosing the split.
            while width(run) > maxWidth {
                count = (run.string as NSString).rangeOfComposedCharacterSequence(at: count - 1).location
                guard count > 0 else { return [text] }
                run = text.attributedSubstring(from: NSRange(location: start, length: count))
            }
            rows.append(run)
            start += count
        }
        return rows
    }

    // A layered view may receive several paints for its first frame.
    // Subtract real coverage; a bounding union can hide unpainted gaps.
    private var remaining: [NSRect]?
    private(set) var painted = false
    mutating func draw(_ dirty: NSRect, _ bounds: NSRect) {
        guard !painted, !bounds.isEmpty, dirty.intersects(bounds) else { return }
        if dirty.contains(bounds) {
            painted = true
            remaining = nil
            return
        }
        var gaps: [NSRect] = []
        for box in remaining ?? [bounds] {
            let cut = box.intersection(dirty)
            guard !cut.isEmpty else { gaps.append(box); continue }
            func keep(_ x: CGFloat, _ y: CGFloat, _ right: CGFloat, _ bottom: CGFloat) {
                if right > x && bottom > y {
                    gaps.append(NSRect(x: x, y: y, width: right - x, height: bottom - y))
                }
            }
            keep(box.minX, box.minY, box.maxX, cut.minY)
            keep(box.minX, cut.maxY, box.maxX, box.maxY)
            keep(box.minX, cut.minY, cut.minX, cut.maxY)
            keep(cut.maxX, cut.minY, box.maxX, cut.maxY)
        }
        painted = gaps.isEmpty
        remaining = gaps
    }
}

// Optional, text-free receipts. One paint per source per input,
// at most one immediately following undo. Never use this in edit validation.
@available(macOS 14.0, *)
// Completion receipts contain only a local sequence, a fixed action and
// (for the two worker phases only) a reuse bit and a duration in microseconds.
@MainActor final class SuggestionEvidence {
    enum Action:Int {
        case painted=1, accepted, rejected, undo, notShown
        case modelPainted, modelAccepted, modelRejected, modelUndo, modelFirst, modelEnd
        case modelSent, modelCancelled, modelTimeout, modelUnavailable, modelFailed
    }
    typealias Report = (Int,Action,[Int])->Void
    var report:Report?
    private var current:Int?
    private var localSeen=false, modelSeen=false
    private var generation:UUID?
    private var pending=false,sent=false
    private var lastAcceptance:(seq:Int,prior:Int,model:Bool)?
    func start(_ message:[String:Any],seq:Int) {
        current=nil;localSeen=false;modelSeen=false;generation=nil;pending=false;sent=false
        guard report != nil,let flag=message["measure"] as? NSNumber,
              CFGetTypeID(flag)==CFBooleanGetTypeID(),flag.boolValue else{return}
        current=seq;generation=UUID()
    }
    func observer() -> (@MainActor (Action)->Void)? {
        guard let key=generation,let seq=current else{return nil}
        pending=true
        return { [weak self] action in
            guard let self,current==seq,generation==key,pending else{return}
            switch action {
            case .modelSent: guard !sent else{return};sent=true
            case .modelCancelled,.modelTimeout,.modelUnavailable,.modelFailed: pending=false
            default:return
            }
            report?(seq,action,[])
        }
    }
    func meter() -> (@MainActor (Bool,[Int])->Void)? {
        guard let seq=current,let key=generation else{return nil}
        return { [weak self] end, raw in
            guard let self,current==seq,generation==key,pending,sent,raw.count==6,
                  (1...256).contains(raw[0]),(0..<raw[0]).contains(raw[1]),
                  raw[2]>=0,raw[2]<=raw[3],raw[3]<=10_000_000 else{return}
            // Do not forward prefix length, retained token count, hardware or RSS.
            if end {pending=false}
            report?(seq,end ? .modelEnd:.modelFirst,[raw[1]>0 ? 1:0,raw[3]])
        }
    }
    func attach(_ tail:FormTail) {
        guard let seq=current,let key=generation else{return}
        tail.firstPaint={ [weak self,weak tail] in
            guard let self,let tail,current==seq,generation==key else{return}
            let visible=tail.drawnSources
            if visible.local && !localSeen {localSeen=true;report?(seq,.painted,[])}
            if visible.model && !modelSeen {modelSeen=true;report?(seq,.modelPainted,[])}
        }
    }
    func discard(){
        if let seq=current,pending {report?(seq,.modelCancelled,[])}
        if let seq=current,!localSeen && !modelSeen {report?(seq,.notShown,[])}
        current=nil;generation=nil;localSeen=false;modelSeen=false;pending=false;sent=false
    }
    func reject(_ tail:FormTail?) {
        guard let seq=current,let visible=tail?.drawnSources else{return}
        if localSeen && visible.local {report?(seq,.rejected,[])}
        if modelSeen && visible.model {report?(seq,.modelRejected,[])}
    }
    func ticket(for word:String,in offer:FormOffer?) -> (Int,Bool)? {
        guard let seq=current,let offer else{return nil}
        let model=offer.generated.contains(word)
        return (model ? modelSeen:localSeen) ? (seq,model):nil
    }
    func insert(_ text:String,into editor:NSTextView,ticket:(Int,Bool)?) {
        let prior=editor.textStorage?.length
        FormSuggestion.insertAsOneEdit(text,into:editor)
        guard let (seq,model)=ticket,let prior,editor.textStorage?.length==prior+text.utf16.count else{return}
        lastAcceptance=(seq,prior,model);report?(seq,model ? .modelAccepted:.accepted,[])
    }
    func edited(_ history:UndoManager){
        if !history.isUndoing {lastAcceptance=nil}
    }
    func replay(_ note:Notification,length:Int?){
        defer {lastAcceptance=nil}
        if note.name == .NSUndoManagerDidUndoChange,let lastAcceptance,lastAcceptance.prior==length {
            report?(lastAcceptance.seq,lastAcceptance.model ? .modelUndo:.undo,[])
        }
    }
}

// The same overlay can belong to an embedded field or a standalone body.
// Only the owner can verify the live edit and apply an explicit selection.
@available(macOS 14.0, *)
@MainActor protocol FormTailOwner: AnyObject {
    var tabAdvancesField: Bool { get }
    func isCurrent(_ candidate: FormTail) -> Bool
    func clicked(_ action: FormTailPointer.Target, in candidate: FormTail)
    func dismissOnScroll()
}

@available(macOS 14.0, *)
@MainActor final class FormTail: NSView {
    let offer: FormOffer
    let measured: NSSize
    let paged: Bool
    var help: String {
        let advances = editor?.tabAdvancesField ?? true
        let instructions = (offer.generated.isEmpty ? "" : "含本机 AI 续写。") + offer.help(tabAdvances: advances)
        if paged, offer.index == nil, let first = offer.alternatives.first {
            return "预览第一项，" + first + "。" + instructions
        }
        if !examples.isEmpty, !offer.prefix.isEmpty {
            return instructions + "其他备选：" + examples.joined(separator: "、") + "。"
        }
        if !examples.isEmpty {
            let tab = advances ? "Tab 前往下一栏。" : "Tab 收起候选。"
            return "备选：" + examples.joined(separator: "、") + "。尚未选择。" + tab + instructions
        }
        return instructions
    }
    let examples: [String]
    private let badgeHasPrediction: Bool
    var drawnSources: (local:Bool,model:Bool) {
        guard painted else{return (false,false)}
        if offer.expanded {
            var local=false,model=false
            for row in rows {
                guard let i=row.index,offer.alternatives.indices.contains(i) else{continue}
                if offer.generated.contains(offer.alternatives[i]) {model=true}
                else {local=true}
            }
            return (local,model)
        }
        let first=offer.generated.contains(offer.prefix)
        let local = !offer.prefix.isEmpty && !first || examples.contains{ !offer.generated.contains($0) }
        let model = first || badgeHasPrediction || examples.contains(where:offer.generated.contains)
        return (local,model)
    }
    private let rows: [(label: NSAttributedString, index: Int?)]
    var canDrawInline: Bool { !offer.expanded && rows.count == 1 }
    private let rowHeight: CGFloat
    private let targets: [(FormTailPointer.Target, NSRect)]
    private var pointer = FormTailPointer()
    weak var editor: (NSTextView & FormTailOwner)?
    var strip = false
    private var coverage = FormTailLayout()
    var firstPaint:(()->Void)?
    var painted: Bool { coverage.painted }
    // A generated alternative behind an unopened menu has not been shown.
    var showsGeneratedWord: Bool {
        painted && !offer.generated.isEmpty && rows.contains { $0.label.string.contains(" · AI") }
    }
    override var isFlipped: Bool { true }

    static func fitted(_ offer: FormOffer, font: NSFont, maxWidth: CGFloat, keepPage: Bool = false,
                       placement: (FormTail) -> NSRect?) -> (FormTail, NSRect)? {
        if !keepPage || !offer.expanded {
            var full = FormTail(offer, font: font, maxWidth: maxWidth)
            var position = placement(full)
            if position == nil, !full.examples.isEmpty, !offer.prefix.isEmpty {
                // An inline count may still fit next to the caret when a
                // longer badge cannot be placed above or below the field.
                full = FormTail(offer, font: font, maxWidth: maxWidth, showPredictions: false)
                position = placement(full)
            }
            if let box = position {
                guard !offer.expanded, let open = offer.moving(down: true, option: true) else { return (full, box) }
                if fitted(open, font: font, maxWidth: maxWidth, placement: placement) != nil { return (full, box) }
            }
        }
        if !offer.expanded {
            // A wrapped badge can be the one line that no longer fits.
            // Never infer a default for an ambiguous list.
            guard !offer.alternatives.isEmpty, !offer.prefix.isEmpty else { return nil }
            let gray = FormTail(offer.primaryOnly, font: font, maxWidth: maxWidth)
            guard let box = placement(gray) else { return nil }
            return (gray, box)
        }
        let page = FormTail(offer, font: font, maxWidth: maxWidth, paged: true)
        guard let box = placement(page) else { return nil }
        return (page, box)
    }

    init(_ offer: FormOffer, font: NSFont, maxWidth: CGFloat = .greatestFiniteMagnitude,
         paged: Bool = false, showPredictions: Bool = true) {
        self.offer = offer
        self.paged = paged
        func label(_ text: String, _ color: NSColor, small: Bool = false) -> NSAttributedString {
            NSAttributedString(string: text, attributes: [
                .font: small ? NSFont.systemFont(ofSize: 12, weight: .medium) : font, .foregroundColor: color])
        }
        func wrap(_ text: NSAttributedString) -> [NSAttributedString] {
            FormTailLayout.fragments(text, maxWidth: maxWidth) { ceil($0.size().width) }
        }
        var lines: [(label: NSAttributedString, index: Int?)] = []
        var preview: [String] = []
        var badgeModel=false
        var badgeWidth: CGFloat = 0
        var pageButton: NSSize?
        var pageRows = 0
        var pageWidth: CGFloat = 0
        var pageHeight: CGFloat = 0
        if offer.expanded {
            if paged {
                let button = label("下一项 ›", .controlAccentColor, small: true)
                pageButton = button.size()
                let counter = "    \((offer.index ?? 0) + 1)/\(offer.alternatives.count)"
                let header = NSMutableAttributedString(attributedString: button)
                header.append(NSAttributedString(string: counter, attributes: [
                    .font: NSFont.monospacedDigitSystemFont(ofSize: 12, weight: .medium),
                    .foregroundColor: NSColor.secondaryLabelColor]))
                let hint = label("    ↑↓ 选后按 Tab", .secondaryLabelColor, small: true)
                if ceil(header.size().width + hint.size().width) <= maxWidth { header.append(hint) }
                lines = [(header, nil)]
            } else {
                let instruction = label("↑↓ 选后按 Tab 采纳    Esc 收起", .secondaryLabelColor, small: true)
                lines = wrap(instruction).map { ($0, nil) }
            }
            for (i, value) in offer.alternatives.enumerated() {
                let text = label(offer.annotated(value), i == offer.index ? .alternateSelectedControlTextColor : .labelColor)
                let runs = wrap(text)
                if paged {
                    // Reserve the tallest complete choice, so cycling never shifts
                    // the panel or exposes only part of the next insertion.
                    pageRows = max(pageRows, 1 + runs.count)
                    for run in runs {
                        let size = run.size()
                        pageWidth = max(pageWidth, size.width)
                        pageHeight = max(pageHeight, size.height)
                    }
                    if i != (offer.index ?? 0) { continue }
                }
                lines += runs.map { ($0, i) }
            }
        } else {
            if !offer.prefix.isEmpty {
                lines = wrap(label(offer.annotated(offer.prefix), .secondaryLabelColor)).map { ($0, nil) }
            }
            if !offer.alternatives.isEmpty {
                var badge = label("展开 \(offer.alternatives.count) 项 ⌥↓", .controlAccentColor, small: true)
                let secondary = offer.generated.contains(offer.prefix) ? nil :
                    offer.alternatives.first(where: { offer.generated.contains($0) })
                if let word = secondary {
                    // A rule keeps its original Tab target. Show the first
                    // distinct model suggestion as part of the expand button
                    // even if a full local list was already visible.
                    let compact = offer.annotated(word)
                    let texts = ["另选  \(compact)   \(offer.alternatives.count) 项 ⌥↓",
                                 "另选  \(compact)  ⌥↓", "\(compact)  ⌥↓"]
                    for text in texts {
                        let item = label(text, .controlAccentColor, small: true)
                        if ceil(item.size().width) <= maxWidth {
                            badge = item
                            badgeModel=true
                            break
                        }
                    }
                } else if offer.previewChoices {
                    // Fit a single expand target to the column. No clipped
                    // fragments, fake highlights, or clickable silent defaults.
                    for count in (1...min(3, offer.alternatives.count)).reversed() {
                        let words = offer.alternatives.prefix(count).map(offer.annotated)
                        let more = count < offer.alternatives.count ? " …" : ""
                        let text = "可选  " + words.joined(separator: " · ") + more + "  ⌥↓"
                        let candidate = label(text, .controlAccentColor, small: true)
                        if ceil(candidate.size().width) <= maxWidth {
                            preview = words
                            badge = candidate
                            break
                        }
                    }
                }
                let last = NSMutableAttributedString(attributedString: lines.last?.label ?? NSAttributedString(string: ""))
                last.append(label("  ", .controlAccentColor, small: true))
                if showPredictions, let suggestion = offer.predictionPreview(fits: { text in
                    // Never wrap or clip an extra example. Measure the very
                    // same attributed line we will draw.
                    let trial = NSMutableAttributedString(attributedString: last)
                    trial.append(label(text, .controlAccentColor, small: true))
                    return ceil(trial.size().width) <= maxWidth
                }) {
                    preview = suggestion.examples
                    badgeModel=false
                    badge = label(suggestion.label, .controlAccentColor, small: true)
                }
                badgeWidth = badge.size().width
                last.append(badge)
                if !lines.isEmpty && ceil(last.size().width) <= maxWidth {
                    lines[lines.count - 1] = (last, nil)
                } else {
                    lines.append((badge, nil))
                }
            }
        }
        examples = preview
        badgeHasPrediction=badgeModel
        rows = lines
        let sizes = lines.map { $0.label.size() }
        let height = ceil(max(pageHeight, sizes.map(\.height).max() ?? 0)) + (offer.expanded ? 6 : 0)
        rowHeight = height
        // Use the same measurements as draw(_:). Exclude the common
        // prefix, header, row gaps and padding after shorter choices.
        if offer.expanded {
            targets = sizes.enumerated().compactMap { row, size in
                if row == 0, let button = pageButton {
                    return (.nextPage, NSRect(x: 0, y: floor((height - size.height) / 2),
                                              width: button.width, height: button.height))
                }
                guard let index = lines[row].index else { return nil }
                let y = CGFloat(row) * height + floor((height - size.height) / 2)
                return (.row(index), NSRect(x: 0, y: y, width: size.width, height: size.height))
            }
        } else if badgeWidth > 0 {
            let last = sizes.count - 1
            targets = [(.expand, NSRect(x: sizes[last].width - badgeWidth, y: CGFloat(last) * height,
                                        width: badgeWidth, height: height))]
        } else {
            targets = []
        }
        measured = NSSize(width: ceil(max(pageWidth, sizes.map(\.width).max() ?? 0)),
                          height: height * CGFloat(max(pageRows, lines.count)))
        super.init(frame: .zero)
        setAccessibilityElement(false)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }
    func optionForArrow(_ code: UInt16, flags: NSEvent.ModifierFlags) -> FormOffer? {
        guard painted, code == 125 || code == 126 else { return nil }
        let modifiers = flags.intersection([.command, .shift, .control, .option])
        guard modifiers.isEmpty || modifiers == .option else { return nil }
        return offer.moving(down: code == 125, option: modifiers == .option)
    }

    override var acceptsFirstResponder: Bool { false }
    override var mouseDownCanMoveWindow: Bool { false }

    func target(at point: NSPoint) -> FormTailPointer.Target? {
        guard painted, bounds.contains(point) else { return nil }
        let local = strip ? NSPoint(x: point.x - 6, y: point.y - 3) : point
        return targets.first { $0.1.contains(local) }?.0
    }

    override func hitTest(_ point: NSPoint) -> NSView? {
        guard let superview, !isHiddenOrHasHiddenAncestor else { return nil }
        let local = convert(point, from: superview)
        guard visibleRect.contains(local), target(at: local) != nil else { return nil }
        return self
    }

    override func resetCursorRects() {
        for (_, box) in targets {
            addCursorRect(strip ? box.offsetBy(dx: 6, dy: 3) : box, cursor: .pointingHand)
        }
    }

    override func viewWillMove(toWindow newWindow: NSWindow?) {
        cancelPress()
        if let window {
            NotificationCenter.default.removeObserver(self, name: NSWindow.didMoveNotification, object: window)
        }
        super.viewWillMove(toWindow: newWindow)
        if let newWindow {
            NotificationCenter.default.addObserver(self, selector: #selector(windowMoved(_:)),
                                                   name: NSWindow.didMoveNotification, object: newWindow)
        }
    }

    @objc private func windowMoved(_ note: Notification) { cancelPress() }
    private func cancelPress() { pointer = FormTailPointer() }

    private func hit(_ event: NSEvent) -> (FormTailPointer.Target, NSRect)? {
        guard let window, event.window === window, event.buttonNumber == 0,
              event.modifierFlags.intersection([.command, .option, .control, .shift]).isEmpty,
              let editor, window.firstResponder === editor, editor.isCurrent(self),
              let target = target(at: convert(event.locationInWindow, from: nil)) else { return nil }
        return (target, window.convertToScreen(convert(bounds, to: nil)))
    }

    override func mouseDown(with event: NSEvent) {
        cancelPress()
        guard event.clickCount == 1, let (target, box) = hit(event) else { return }
        pointer.begin(target, screen: box)
    }

    override func mouseDragged(with event: NSEvent) {
        guard let (target, box) = hit(event) else { cancelPress(); return }
        pointer.drag(target, screen: box)
    }

    override func mouseUp(with event: NSEvent) {
        guard let (target, box) = hit(event) else { cancelPress(); return }
        guard let action = pointer.end(target, screen: box) else { return }
        editor?.clicked(action, in: self)
    }

    // The overlay is a sibling of the editor, outside its scroll view.
    override func scrollWheel(with event: NSEvent) {
        guard let editor, editor.isCurrent(self) else { super.scrollWheel(with: event); return }
        let receiver = editor.enclosingScrollView ?? superview
        if event.scrollingDeltaX != 0 || event.scrollingDeltaY != 0 {
            cancelPress()
            editor.dismissOnScroll()
        }
        receiver?.scrollWheel(with: event)
    }

    override func draw(_ dirtyRect: NSRect) {
        if strip {
            let path = NSBezierPath(roundedRect: bounds.insetBy(dx: 0.5, dy: 0.5), xRadius: 5, yRadius: 5)
            NSColor.textBackgroundColor.setFill()
            path.fill()
            NSColor.separatorColor.setStroke()
            path.stroke()
        }
        for (row, (label, index)) in rows.enumerated() {
            let y = (strip ? 3 : 0) + CGFloat(row) * rowHeight
            if let index, offer.index == index {
                NSColor.selectedContentBackgroundColor.setFill()
                NSBezierPath(roundedRect: NSRect(x: 2, y: y, width: bounds.width - 4, height: rowHeight),
                             xRadius: 4, yRadius: 4).fill()
            }
            label.draw(at: NSPoint(x: strip ? 6 : 0, y: y + floor((rowHeight - label.size().height) / 2)))
        }
        if !painted {
            var rects: UnsafePointer<NSRect>?
            var count = 0
            if window != nil { getRectsBeingDrawn(&rects, count: &count) }
            if let rects, count > 0 {
                for i in 0..<count { coverage.draw(rects[i].intersection(dirtyRect), bounds) }
            } else {
                coverage.draw(dirtyRect, bounds)
            }
            if painted,let firstPaint {
                if !isHiddenOrHasHiddenAncestor,visibleRect.contains(bounds),editor?.isCurrent(self)==true {
                    self.firstPaint=nil
                    firstPaint()
                }
            }
        }
    }
}

@available(macOS 14.0, *)
@MainActor private final class FormTextView: NSTextView, FormTailOwner {
    var tabAdvancesField: Bool { true }
    func dismissOnScroll() { discardSuggestion() }
    private var request: FormSuggestion?
    private let prediction = FormPrediction()
    let evidence=SuggestionEvidence()
    var cancelHint: ((String, Int) -> Void)?
    private var tail: FormTail?
    private var replaying = false
    private var choices = FormChoiceHistory()
    private var tabSequence = FormTabSequence()
    private let arrows = FormArrowSequence()

    // A replay still synchronizes its value. Keep its initial bridge message
    // ineligible for suggestions, before any asynchronous cancellation.
    var canRequestSuggestion: Bool {
        !replaying && !composing && selectedRanges.count == 1 && !history.isUndoing && !history.isRedoing
    }

    func track(session: String, seq: Int, value: String, selection: NSRange) {
        choices.track(session)
        // The next apply already withdraws its predecessor in the page.
        discardSuggestion(notify: false)
        guard selection.length == 0, selection.location > 0, selection.location <= value.utf16.count else { return }
        guard canRequestSuggestion else {
            // Undo/redo can publish a changed value without arming a native hint.
            cancelHint?(session, seq)
            return
        }
        request = FormSuggestion(session: session, seq: seq, value: value, start: selection.location)
    }

    private func hideTail() {
        guard let tail else { return }
        self.tail = nil
        tail.removeFromSuperview()
        setAccessibilityHelp(nil)
    }

    override func viewWillMove(toWindow newWindow: NSWindow?) {
        if newWindow !== window { choices.reset() }
        discardSuggestion()
        super.viewWillMove(toWindow: newWindow)
    }

    @objc private func viewportChanged(_ note: Notification) {
        if tail != nil || note.name == NSView.boundsDidChangeNotification { discardSuggestion() }
    }

    func discardSuggestion(notify: Bool = true) {
        let old = request
        evidence.discard()
        request = nil
        prediction.invalidate()
        hideTail()
        if notify, let old { cancelHint?(old.session, old.seq) }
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
        let atBreak = caret.location < text.length && text.character(at: caret.location) == 10
        let end = caret.location == text.length || atBreak
        let size = candidate.measured
        guard let result = FormSuggestion.placement(caret: rect, size: size, inline: end && candidate.canDrawInline,
            viewport: visibleRect, host: convert(host.visibleRect, from: host),
            preferAbove: atBreak && caret.location + 1 < text.length) else { return nil }
        candidate.strip = result.strip
        return convert(result.box, to: host)
    }

    func suggest(_ message: [String: Any]) {
        guard let request, let offer = request.offer(message, limit: cap) else { return }
        if offer == .withdrawn && (message["prediction"] == nil ||
            message["suffix"] as? String != "" || message["alternatives"] != nil || message["ranked"] != nil) {
            discardSuggestion(notify: false)
            return
        }
        // A repeated callback must not reset a user's selection or change
        // the meaning of Tab while they are looking at the list.
        if let tail {
            if tail.offer.prefix != offer.prefix || tail.offer.sourceAlternatives != offer.alternatives {
                discardSuggestion()
            }
            return
        }
        guard !composing, !history.isUndoing, !history.isRedoing else { return }
        evidence.start(message,seq:request.seq)
        if offer != .withdrawn { _ = present(choices.order(offer, for: request)) }
        if message["prediction"] != nil, let storage = textStorage,
           request.matches(string, selection: selectedRange(), focused: window?.firstResponder === self,
                           composing: composing) {
            let field = (message["prediction"] as? [String:String])?["field"] ?? ""
            prediction.start(message, request: request, field: field, text: storage.mutableString,
                             room: cap - storage.length, editor: self, evidence: evidence, replay: { [weak self] words in
                guard let self, self.request?.session == request.session, self.request?.seq == request.seq,
                      self.canRequestSuggestion, request.matches(self.string, selection: self.selectedRange(),
                        focused: self.window?.firstResponder === self, composing: self.composing),
                      let next = (self.tail?.offer ?? .withdrawn).appendingPrediction(words) else { return false }
                return self.present(next) && self.tail?.offer.generated.isEmpty == false
            }, remove: { [weak self] in self?.discardSuggestion(notify: false) })
        }
        if !prediction.armed && tail == nil { discardSuggestion(notify: false) }
    }

    private func present(_ offer: FormOffer) -> Bool {
        guard let host, let font else { return false }
        let area = convert(host.visibleRect, from: host)
        let width = floor(area.width) - 12
        let column = floor(visibleRect.intersection(area).width) - 12
        guard width > 0 else { return false }
        func fit(_ limit: CGFloat) -> (FormTail, NSRect)? {
            FormTail.fitted(offer, font: font, maxWidth: limit,
                            keepPage: tail?.paged == true, placement: placement)
        }
        var fitted = column > 0 ? fit(column) : nil
        if column < width && (fitted == nil || fitted?.0.offer.alternatives.count != offer.alternatives.count) {
            fitted = fit(width) ?? fitted
        }
        guard let (candidate, box) = fitted else { return false }
        hideTail()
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

    private func visibleOffer() -> FormOffer? {
        guard let tail, tail.painted, tail.superview === host, !tail.isHiddenOrHasHiddenAncestor,
              tail.visibleRect.contains(tail.bounds),
              placement(tail) == tail.frame else { return nil }
        return tail.offer
    }

    fileprivate func isCurrent(_ candidate: FormTail) -> Bool {
        tail === candidate && !composing && !history.isUndoing && !history.isRedoing &&
            visibleOffer() != nil
    }

    fileprivate func clicked(_ action: FormTailPointer.Target, in candidate: FormTail) {
        guard isCurrent(candidate) else { return }
        let offer = candidate.offer
        switch action {
        case .expand:
            guard !offer.expanded, let expanded = offer.moving(down: true, option: true) else { return }
            _ = present(expanded)
        case .nextPage:
            if let next = offer.nextPage() { _ = present(next) }
        case .row(let index):
            guard let suffix = offer.clickedSuffix(at: index) else { return }
            accept(suffix, from: offer, row: index)
        }
    }

    private func accept(_ suffix: String, from offer: FormOffer, row: Int?) {
        let before = request, trace = evidence.ticket(for:suffix,in:offer)
        discardSuggestion()
        evidence.insert(suffix,into:self,ticket:trace)
        guard let row, let before, let after = request, !composing,
              !history.isUndoing, !history.isRedoing else { return }
        choices.stage(offer, row: row, before: before, after: after)
    }

    // Let the input context handle the physical keystroke first. Only
    // intercept arrow commands that AppKit actually forwards to the editor.
    override func doCommand(by selector: Selector) {
        if arrows.consume(selector, in: self, select: { event in
            guard !composing, let tail,
                  let next = tail.optionForArrow(event.keyCode, flags: event.modifierFlags),
                  visibleOffer() != nil else { return false }
            return present(next)
        }) { return }
        super.doCommand(by: selector)
    }

    @objc private func lostKey(_ note: Notification) {
        if note.object as? NSWindow === window { discardSuggestion() }
    }

    var multiline = false
    var cap = Int.max
    var report: ((String) -> Void)?
    private let history = SuggestionUndoManager()
    override var undoManager: UndoManager? { history }
    // The Edit menu sends undo:/redo: along the responder chain. Without a
    // local target those actions reach NSWindow and its unrelated document
    // history, even when the field has a valid TextKit undo group.
    private var canReplayField: Bool {
        guard let window, window.isKeyWindow, window.firstResponder === self,
              window.attachedSheet == nil, isEditable, !isHiddenOrHasHiddenAncestor,
              report != nil else { return false }
        return !replaying && !composing && !history.isUndoing && !history.isRedoing
    }

    @objc(undo:) private func undoField(_ sender: Any?) {
        guard canReplayField, history.canUndo else { return }
        history.undo()
    }

    @objc(redo:) private func redoField(_ sender: Any?) {
        guard canReplayField, history.canRedo else { return }
        history.redo()
    }

    override func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        switch menuItem.action {
        case #selector(undoField(_:)): return canReplayField && history.canUndo
        case #selector(redoField(_:)): return canReplayField && history.canRedo
        default: return super.validateMenuItem(menuItem)
        }
    }

    private var changing = false
    private(set) var reportingShortCommit = false
    var rejectedInput: ((String) -> Void)?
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
            clip.postsBoundsChangedNotifications = true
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
        choices.reset()
        evidence.report=nil
        cancelHint = nil
        rejectedInput = nil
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
            evidence.replay(notification,length:textStorage?.length)
            choices.reset()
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
        evidence.edited(history)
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
        history.beforeEdit()
        guard super.shouldChangeText(in: range, replacementString: text) else { return false }
        if !changing { choices.editing(from: range.location) }
        return true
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

    private func finishInput(reportChange: Bool) {
        changing = false
        guard !composing else { return }
        if let capture = rejectedInput {
            rejectedInput = nil
            capture(string)
        } else if reportChange { report?("change") }
    }

    override func unmarkText() {
        guard pending != nil, !changing else { super.unmarkText(); return }
        changing = true
        defer { finishInput(reportChange: false) }
        _ = restore()
    }

    override func insertText(_ value: Any, replacementRange range: NSRange) {
        discardSuggestion()
        guard !changing, let raw = (value as? NSAttributedString)?.string ?? value as? String else { return }
        changing = true
        // A marked insertion loses its inputType when crossing into WKWebView.
        // Scope the scheduling hint to the synchronous, confirmed report only.
        let marked = pending != nil
        var shortTail = false
        defer {
            reportingShortCommit = shortTail
            finishInput(reportChange: true)
            reportingShortCommit = false
        }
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
        choices.editing(from: target.location)
        shortTail = marked && target.length == 0 && target.location == old.length &&
            (1...2).contains(text.utf16.count) && !text.contains("\n")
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
            let visible = visibleOffer() != nil || prediction.armed
            if visible {evidence.reject(tail)}
            discardSuggestion()
            if !visible { report?("cancel") }
        }
    }
    override func insertTab(_ sender: Any?) {
        guard !composing else { return }
        let offer = visibleOffer()
        if let event = NSApp.currentEvent, event.window === window,
           tabSequence.ignores(event, offer: offer) { return }
        guard let offer, let suffix = offer.insertion else {
            discardSuggestion()
            report?("next")
            return
        }
        accept(suffix, from: offer, row: offer.index)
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
