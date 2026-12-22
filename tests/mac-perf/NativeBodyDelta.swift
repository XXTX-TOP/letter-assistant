// Hosted text input experiment only. The desktop target does not compile this file.
#if PREVIEW_TEXTKIT
import Cocoa

/// Observe only the editor we own. The shadow is initialized once per session.
/// Ranges are UTF-16 offsets in the current storage. A marked input can replace
/// its own range repeatedly before the first committed delta is delivered.
@MainActor final class NativeBodyDelta: NSObject {
    enum Fault: Error { case outOfSync, invalidRange, oversized }
    struct Change {
        let base: Int, before: Int, range: NSRange, removed: String, inserted: String, selection: NSRange
        var fields: [String: Any] {
            ["baseRevision": base, "beforeLength": before, "location": range.location,
             "removed": removed, "inserted": inserted, "start": selection.location, "count": selection.length]
        }
    }
    private weak var storage: NSTextStorage?
    private let shadow: NSMutableString
    private var size: Int
    private var dirty: NSRange?
    private var broken = false
    var isSettled: Bool { !broken && dirty == nil && storage?.length == shadow.length }
    private(set) var revision = 0
    private(set) var events = 0

    init(_ storage: NSTextStorage) {
        self.storage = storage
        size = storage.length
        shadow = NSMutableString(string: storage.string)
        super.init()
        NotificationCenter.default.addObserver(self, selector: #selector(processed(_:)),
                                              name: NSTextStorage.didProcessEditingNotification, object: storage)
    }

    func close() {
        NotificationCenter.default.removeObserver(self)
        storage = nil
    }

    private func valid(_ range: NSRange, _ limit: Int) -> Bool {
        range.location >= 0 && range.location <= limit && range.length >= 0 && range.length <= limit - range.location
    }

    @objc private func processed(_ note: Notification) {
        guard let storage, storage.editedMask.contains(.editedCharacters) else { return }
        let change = storage.editedRange
        let delta = storage.changeInLength
        guard delta == storage.length - size && valid(change, storage.length) && change.length >= delta else {
            broken = true
            return
        }
        events += 1
        size = storage.length
        if let d = dirty {
            let lo = min(d.location, change.location)
            let hi = max(NSMaxRange(d) + delta, NSMaxRange(change))
            dirty = NSRange(location: lo, length: hi - lo)
        } else {
            dirty = change
        }
    }

    private func boundary(_ s: NSString, _ at: Int) -> Bool {
        at == s.length || !(0xdc00...0xdfff).contains(s.character(at: at))
    }

    /// Only one native request is in flight. A mismatch requires the caller
    /// to stop the session, never guess an insertion point or overwrite a draft.
    func take(_ view: NSTextView, base: Int) throws -> Change? {
        try take(from: view.textStorage, selection: view.selectedRange(), marked: view.hasMarkedText(), base: base)
    }

    func take(from observed: NSTextStorage?, selection caret: NSRange, marked: Bool, base: Int) throws -> Change? {
        guard !broken, let storage, storage === observed,
              revision == base, size == storage.length else { throw Fault.outOfSync }
        guard !marked else { return nil }
        guard let span = dirty else {
            if size != shadow.length { throw Fault.outOfSync }
            return nil
        }
        let text = storage.mutableString
        let before = shadow.length
        var lo = span.location, hi = NSMaxRange(span), end = hi - (size - before)
        guard valid(span, size), lo <= end, end <= before,
              valid(caret, size), boundary(text, caret.location), boundary(text, NSMaxRange(caret)) else {
            throw Fault.invalidRange
        }
        // Attribute coalescing may widen the reported range. Trim only that
        // interval, without doing a full-string diff or splitting a scalar.
        guard max(hi, end) - lo <= 8192 else { throw Fault.oversized }
        while lo < min(hi, end) && shadow.character(at: lo) == text.character(at: lo) { lo += 1 }
        while lo < min(hi, end) && shadow.character(at: end-1) == text.character(at: hi-1) {
            hi -= 1
            end -= 1
        }
        if lo == hi && lo == end {
            dirty = nil
            return nil
        }
        if lo > 0 && (!boundary(shadow, lo) || !boundary(text, lo)) { lo -= 1 }
        if !boundary(shadow, end) || !boundary(text, hi) { end += 1; hi += 1 }
        let old = NSRange(location: lo, length: end - lo)
        let new = NSRange(location: lo, length: hi - lo)
        guard valid(old, before), valid(new, size), boundary(shadow, end), boundary(text, hi),
              boundary(shadow, lo), boundary(text, lo) else { throw Fault.invalidRange }
        guard max(old.length, new.length) <= 4096 else { throw Fault.oversized }
        let patch = Change(base: base, before: before, range: old, removed: shadow.substring(with: old),
                           inserted: text.substring(with: new), selection: caret)
        shadow.replaceCharacters(in: old, with: patch.inserted)
        dirty = nil
        revision += 1
        return patch
    }
}

/// Only one immutable delta crosses the bridge at once. NSTextStorage keeps
/// accepting edits while the receiver is busy. On its exact acknowledgement,
/// the next read covers just the contiguous dirty span. A rejected receipt
/// never advances the base or authorizes a document switch.
@MainActor final class NativeBodyMailbox {
    let session: Int
    private let source: NativeBodyDelta
    private(set) var confirmed = 0

    init(session: Int, source: NativeBodyDelta) {
        self.session = session
        self.source = source
    }

    func next(from storage: NSTextStorage?, selection: NSRange, marked: Bool) throws -> NativeBodyDelta.Change? {
        guard confirmed == source.revision else { return nil }
        return try source.take(from: storage, selection: selection, marked: marked, base: confirmed)
    }

    func acknowledge(session id: Int, revision sequence: Int) -> Bool {
        guard session == id, sequence == confirmed + 1, sequence == source.revision else { return false }
        confirmed = sequence
        return true
    }

    func canFinish(marked: Bool) -> Bool {
        !marked && confirmed == source.revision && source.isSettled
    }
}
#endif
