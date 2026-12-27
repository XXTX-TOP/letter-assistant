// Native body input candidate. Reuses f790ae76's storage and revision contract.
// Only the explicitly enabled editor connects this to a WebKit instance.
import AppKit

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
    // Track disjoint edits only while the reader is behind. Coordinates
    // here refer to the latest storage. Subtract earlier growth to map
    // them back to the immutable base of the next delivery.
    private struct Region {
        var start: Int
        var end: Int
        var growth: Int
    }
    private var regions: [Region] = []
    private func separate(_ previous: NSRange, _ change: NSRange, _ delta: Int) {
        let oldEnd = NSMaxRange(change) - delta
        if regions.isEmpty {
            if NSMaxRange(previous) >= change.location && previous.location <= oldEnd { return }
            regions.append(Region(start: previous.location, end: NSMaxRange(previous),
                                  growth: size - shadow.length))
        }
        var merged = Region(start: change.location, end: NSMaxRange(change), growth: delta)
        var next: [Region] = []
        var added = false
        for var old in regions {
            if old.end < change.location {
                next.append(old)
            } else if old.start > oldEnd {
                if !added { next.append(merged); added = true }
                old.start += delta
                old.end += delta
                next.append(old)
            } else {
                // A subsequent edit may partially overlap one or bridge
                // several already modified regions in current coordinates.
                merged.start = min(merged.start, old.start)
                merged.end = max(merged.end, old.end + delta)
                merged.growth += old.growth
            }
        }
        if !added { next.append(merged) }
        // Fall back to the bounded contiguous path on fragmentation. An
        // oversized change remains pending; never silently drop a region.
        regions = (2...16).contains(next.count) ? next : []
    }

    struct Batch {
        struct Part {
            let range: NSRange, removed: String, inserted: String
        }
        let base: Int, before: Int, edits: [Part], selection: NSRange
        var fields: [String: Any] {
            let changes: [[String: Any]] = edits.map {
                ["location": $0.range.location, "removed": $0.removed, "inserted": $0.inserted]
            }
            return ["baseRevision": base, "beforeLength": before, "changes": changes,
                    "start": selection.location, "count": selection.length]
        }
    }

    // One constant-time decision for an ordinary keystroke. Only compare
    // disjoint region sizes after coalescing. Small gaps cost less than a
    // second range descriptor. Never serialize an unbounded dirty span.
    fileprivate var prefersBatch: Bool {
        guard regions.count > 1, let span = dirty else { return false }
        if span.length > 4096 || span.length - (size - shadow.length) > 4096 { return true }
        let covered = regions.reduce(0) { $0 + ($1.end - $1.start) }
        return span.length - covered >= 64 * (regions.count - 1)
    }

    // Explicit alternate encoding for small edits separated by long unchanged
    // content. The single-edit API and its size limit stay unchanged.
    fileprivate func sparse(from observed: NSTextStorage?, selection: NSRange,
                            marked: Bool, base: Int) throws -> Batch? {
        guard !broken, let storage, observed === storage,
              revision == base, size == storage.length else { throw Fault.outOfSync }
        guard !marked else { return nil }
        guard regions.count >= 2 else { throw Fault.oversized }
        let text = storage.mutableString, before = shadow.length
        guard valid(selection, size), boundary(text, selection.location),
              boundary(text, NSMaxRange(selection)) else { throw Fault.invalidRange }
        var parts: [Batch.Part] = [], shift = 0, sent = 0, priorEnd = -1
        for r in regions {
            let now = NSRange(location: r.start, length: r.end - r.start)
            let old = NSRange(location: r.start - shift, length: now.length - r.growth)
            guard valid(now, size), valid(old, before), old.location > priorEnd,
                  boundary(text, r.start), boundary(text, r.end),
                  boundary(shadow, old.location), boundary(shadow, NSMaxRange(old)) else {
                throw Fault.invalidRange
            }
            shift += r.growth
            priorEnd = NSMaxRange(old)
            guard let (cut, put) = try trimmed(old, now, in: text) else { continue }
            sent += max(put.length, cut.length)
            guard sent <= 4096 else { throw Fault.oversized }
            parts.append(Batch.Part(range: cut, removed: shadow.substring(with: cut),
                                    inserted: text.substring(with: put)))
        }
        guard before + shift == size else { throw Fault.outOfSync }
        dirty = nil
        regions.removeAll(keepingCapacity: true)
        guard !parts.isEmpty else { return nil }
        let change = Batch(base: base, before: before, edits: parts, selection: selection)
        for part in parts.reversed() { shadow.replaceCharacters(in: part.range, with: part.inserted) }
        revision += 1
        return change
    }

    // Called only when the compact delta exceeded its transport limit.
    // A long cancelled composition must not create a synthetic revision.
    fileprivate func bulk(from observed: NSTextStorage?, selection caret: NSRange,
                          base: Int, session: Int) throws -> [String: Any]? {
        guard !broken, let storage, storage === observed, size == storage.length,
              base == revision, dirty != nil else { throw Fault.outOfSync }
        let before = shadow.length
        guard size <= Self.bodyLimit, before <= Self.bodyLimit else { throw Fault.oversized }
        let current = storage.mutableString
        guard valid(caret, size), boundary(current, caret.location), boundary(current, NSMaxRange(caret))
        else { throw Fault.invalidRange }
        let text = current.substring(with: NSRange(location: 0, length: size))
        if before == size && (shadow as String).utf16.elementsEqual(text.utf16) {
            dirty = nil
            regions.removeAll(keepingCapacity: true)
            return nil
        }
        guard max(size, before) > 4096 else { throw Fault.oversized }
        shadow.setString(text)
        dirty = nil
        regions.removeAll(keepingCapacity: true)
        revision += 1
        return ["key": "bulk", "id": session, "baseRevision": base, "revision": revision,
                "beforeLength": before, "length": size, "text": text,
                "start": caret.location, "count": caret.length]
    }
    static let bodyLimit = 50_000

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
        if let prior = dirty { separate(prior, change, delta) }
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

    // TextKit coalesces attribute and character edits. Strip unchanged
    // UTF-16 at both ends even when previous edits shifted this region.
    private func trimmed(_ old: NSRange, _ now: NSRange, in text: NSString) throws -> (NSRange, NSRange)? {
        guard valid(old, shadow.length), valid(now, text.length) else { throw Fault.invalidRange }
        let span = max(old.length, now.length)
        guard span <= 8192 else { throw Fault.oversized }
        var a = old.location, b = now.location, end = NSMaxRange(old), hi = NSMaxRange(now)
        while a < end && b < hi && shadow.character(at: a) == text.character(at: b) { a += 1; b += 1 }
        while a < end && b < hi && shadow.character(at: end-1) == text.character(at: hi-1) {
            hi -= 1
            end -= 1
        }
        if a == end && b == hi { return nil }
        if a > 0 && b > 0 && (!boundary(shadow, a) || !boundary(text, b)) { a -= 1; b -= 1 }
        if !boundary(shadow, end) || !boundary(text, hi) { end += 1; hi += 1 }
        guard end <= shadow.length, hi <= text.length, boundary(shadow, end), boundary(text, hi),
              boundary(shadow, a), boundary(text, b) else { throw Fault.invalidRange }
        return (NSRange(location: a, length: end-a), NSRange(location: b, length: hi-b))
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
        guard valid(span, size), valid(caret, size), boundary(text, caret.location),
              boundary(text, NSMaxRange(caret)) else { throw Fault.invalidRange }
        let previous = NSRange(location: span.location, length: span.length - (size - before))
        guard let (old, new) = try trimmed(previous, span, in: text) else {
            regions.removeAll(keepingCapacity: true)
            dirty = nil
            return nil
        }
        guard max(old.length, new.length) <= 4096 else { throw Fault.oversized }
        let patch = Change(base: base, before: before, range: old, removed: shadow.substring(with: old),
                           inserted: text.substring(with: new), selection: caret)
        regions.removeAll(keepingCapacity: true)
        shadow.replaceCharacters(in: old, with: patch.inserted)
        dirty = nil
        revision += 1
        return patch
    }
}

/// Only one immutable delta crosses the bridge at once. NSTextStorage keeps
/// accepting edits while the receiver is busy. On its exact acknowledgement,
/// the next read covers the coalesced dirty regions. A rejected receipt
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

    func sparse(from storage: NSTextStorage?, selection: NSRange, marked: Bool) throws -> NativeBodyDelta.Batch? {
        guard confirmed == source.revision else { return nil }
        return try source.sparse(from: storage, selection: selection, marked: marked, base: confirmed)
    }

    enum Delivery {
        case single(NativeBodyDelta.Change)
        case batch(NativeBodyDelta.Batch)

        // Widths are UTF-16, including for astral characters. Send lengths
        // for the immutable delivery, never a later state of the text view.
        var fields: [String: Any] {
            switch self {
            case .single(let edit): return edit.fields
            case .batch(let batch): return batch.fields
            }
        }

        func message(session: Int) -> [String: Any] {
            var message = fields
            let base: Int
            let length: Int
            switch self {
            case .single(let e):
                base = e.base
                length = e.before - e.range.length + e.inserted.utf16.count
            case .batch(let batch):
                base = batch.base
                length = batch.edits.reduce(batch.before) { $0 - $1.range.length + $1.inserted.utf16.count }
            }
            message["id"] = session
            message["key"] = "edit"
            message["revision"] = base + 1
            message["length"] = length
            return message
        }
    }

    /// No eager contiguous copy or fallback on malformed ranges. A formatted
    /// receiver has to opt out of batch transport to preserve mark inheritance.
    func delivery(from storage: NSTextStorage?, selection: NSRange, marked: Bool,
                  plainText: Bool) throws -> Delivery? {
        guard confirmed == source.revision else { return nil }
        if plainText && source.prefersBatch {
            return try sparse(from: storage, selection: selection, marked: marked).map(Delivery.batch)
        }
        return try next(from: storage, selection: selection, marked: marked).map(Delivery.single)
    }

    func inputMessage(from storage: NSTextStorage?, selection: NSRange,
                      marked: Bool) throws -> [String: Any]? {
        guard !marked, confirmed == source.revision else { return nil }
        guard let storage else { throw NativeBodyDelta.Fault.outOfSync }
        guard storage.length <= NativeBodyDelta.bodyLimit else { throw NativeBodyDelta.Fault.oversized }
        do {
            return try delivery(from: storage, selection: selection, marked: false,
                                plainText: true)?.message(session: session)
        } catch NativeBodyDelta.Fault.oversized {
            return try source.bulk(from: storage, selection: selection, base: confirmed, session: session)
        }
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
