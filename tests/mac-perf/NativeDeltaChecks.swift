// No app, windows, input source changes, fixtures from disk, or clipboard.
import AppKit

@main @MainActor struct NativeDeltaChecks {
    static func failure(_ reason: String, line: Int = #line) -> Never {
        print("FAIL storage test on line", line, reason)
        exit(1)
    }
    static func check(_ condition: Bool, line: Int = #line) {
        if !condition { failure("mismatch", line: line) }
    }

    private static func delayedRecipient() throws {
        let store = NSTextStorage(string: "甲乙")
        let tracker = NativeBodyDelta(store)
        let box = NativeBodyMailbox(session: 19, source: tracker)
        func read(marked: Bool = false) throws -> NativeBodyDelta.Change? {
            try box.next(from: store, selection: NSRange(location: store.length, length: 0), marked: marked)
        }
        func append(_ text: String) {
            store.replaceCharacters(in: NSRange(location: store.length, length: 0), with: text)
        }
        check(box.canFinish(marked: false))
        append("𠮷")
        check(!box.canFinish(marked: false))
        let first = try read()
        check(first?.inserted == "𠮷" && first?.range.location == 2)
        for _ in 0..<24 {
            append("字")
            let pending = try read()
            check(pending == nil && tracker.revision == 1)
        }
        append("he")
        check(!box.acknowledge(session: 18, revision: 1))
        check(!box.acknowledge(session: 19, revision: 2))
        check(!box.canFinish(marked: false))
        check(box.acknowledge(session: 19, revision: 1))
        check(!box.canFinish(marked: false))
        let preedit = try read(marked: true)
        check(preedit == nil)
        store.replaceCharacters(in: NSRange(location: store.length - 2, length: 2), with: "核")
        let second = try read()
        check(second?.inserted == String(repeating: "字", count: 24) + "核")
        check(second?.before == 4 && second?.base == 1 && second?.range.location == 4)
        check(!box.acknowledge(session: 19, revision: 1))
        check(!box.canFinish(marked: false))
        check(box.acknowledge(session: 19, revision: 2))
        check(box.canFinish(marked: false) && !box.canFinish(marked: true))
        tracker.close()
        check(!box.canFinish(marked: false))
    }
    private static func distantEdits() throws {
        let store = NSTextStorage(string: String(repeating: "核查", count: 19000))
        let tracker = NativeBodyDelta(store)
        defer { tracker.close() }
        let mailbox = NativeBodyMailbox(session: 10, source: tracker)
        let caret = NSRange(location: 401, length: 0)
        func read(marked: Bool = false) throws -> NativeBodyDelta.Batch? {
            try mailbox.sparse(from: store, selection: caret, marked: marked)
        }
        store.replaceCharacters(in: NSRange(location: 0, length: 0), with: "案")
        _ = try mailbox.next(from: store, selection: NSRange(location: 1, length: 0), marked: false)
        let mirror = NSMutableString(string: store.string)
        store.replaceCharacters(in: NSRange(location: 30000, length: 1), with: "𠮷")
        store.replaceCharacters(in: NSRange(location: 400, length: 0), with: "核")
        let pending = try read()
        check(pending == nil && mailbox.acknowledge(session: 10, revision: 1))
        do {
            _ = try mailbox.next(from: store, selection: caret, marked: false)
            failure("unbounded contiguous transmission")
        } catch NativeBodyDelta.Fault.oversized {}
        let marked = try read(marked: true)
        check(marked == nil && !mailbox.canFinish(marked: false))
        do {
            _ = try mailbox.sparse(from: store, selection: NSRange(location: 30002, length: 0), marked: false)
            failure("accepted split surrogate")
        } catch NativeBodyDelta.Fault.invalidRange {}
        func apply(_ locations: [Int], _ seq: Int) throws {
            guard let patch = try read() else { failure("missing sparse update") }
            check(patch.base == seq - 1 && patch.before == mirror.length)
            check(patch.edits.map { $0.range.location } == locations && patch.selection == caret)
            for change in patch.edits.reversed() {
                check(mirror.substring(with: change.range).utf16.elementsEqual(change.removed.utf16))
                mirror.replaceCharacters(in: change.range, with: change.inserted)
            }
            check(mirror.isEqual(to: store.string))
            check(!mailbox.canFinish(marked: false))
            check(mailbox.acknowledge(session: 10, revision: seq))
            check(mailbox.canFinish(marked: false))
        }
        try apply([400, 30000], 2)

        // A deletion can join two formerly separate regions. A cancelled
        // marked edit between the two remaining edits must not cross the bridge.
        store.replaceCharacters(in: NSRange(location: 600, length: 1), with: "一")
        store.replaceCharacters(in: NSRange(location: 603, length: 1), with: "二")
        store.replaceCharacters(in: NSRange(location: 30001, length: 2), with: "𠮸")
        store.deleteCharacters(in: NSRange(location: 601, length: 2))
        store.replaceCharacters(in: NSRange(location: 1600, length: 0), with: "he")
        store.deleteCharacters(in: NSRange(location: 1600, length: 2))
        try apply([600, 30001], 3)

        // Preserve size limits and pending state even for multiple regions.
        store.replaceCharacters(in: NSRange(location: 30003, length: 0), with: "字")
        store.replaceCharacters(in: NSRange(location: 4, length: 0), with: String(repeating: "甲", count: 4096))
        do { _ = try read(); failure("oversized aggregate") }
        catch NativeBodyDelta.Fault.oversized {}
        check(tracker.revision == 3 && !mailbox.canFinish(marked: false))
        // Undo the paste before retrying. The second change must still be there.
        store.deleteCharacters(in: NSRange(location: 4, length: 4096))
        try apply([30003], 4)

        // Simulate AppKit reporting unchanged context on both sides of
        // the actual edit, with two different UTF-16 length deltas.
        for (at, value) in [(29000, "𠮷"), (500, "■")] {
            let before = (store.string as NSString).substring(with: NSRange(location: at-6, length: 12))
            let replacement = (before as NSString).replacingCharacters(in: NSRange(location: 6, length: 0), with: value)
            store.replaceCharacters(in: NSRange(location: at-6, length: 12), with: replacement)
        }
        try apply([500, 29000], 5)
    }
    // Same storage, two 1-unit replacements. Measure JSON at the same
    // boundary in each mode. The user never needs to supply a draft.
    static func transport(plain: Bool) throws -> Int {
        let original = String(repeating: "核查", count: 19000)
        let storage = NSTextStorage(string: original)
        let source = NativeBodyDelta(storage)
        defer { source.close() }
        let box = NativeBodyMailbox(session: 12, source: source)
        for (i, text) in [(400, "甲"), (3400, "乙")] {
            storage.replaceCharacters(in: NSRange(location: i, length: 1), with: text)
        }
        let caret = NSRange(location: 3401, length: 0)
        let marked = try box.delivery(from: storage, selection: caret, marked: true, plainText: plain)
        check(marked == nil && !box.canFinish(marked: true))
        guard let change = try box.delivery(from: storage, selection: caret, marked: false, plainText: plain)
        else { failure("missing delivery") }
        let bytes = try JSONSerialization.data(withJSONObject: change.fields, options: .sortedKeys).count
        let mirror = NSMutableString(string: original)
        switch change {
        case .single(let edit):
            check(!plain && edit.range.length == 3001 && edit.removed.utf16.count == 3001)
            check(edit.removed == mirror.substring(with: edit.range))
            mirror.replaceCharacters(in: edit.range, with: edit.inserted)
        case .batch(let batch):
            check(plain && batch.edits.count == 2)
            for part in batch.edits.reversed() {
                check(part.range.length == 1 && part.inserted.utf16.count == 1)
                check(part.removed == mirror.substring(with: part.range))
                mirror.replaceCharacters(in: part.range, with: part.inserted)
            }
        }
        check(mirror.isEqual(to: storage.string) && !box.canFinish(marked: false))
        storage.replaceCharacters(in: NSRange(location: 3, length: 1), with: "𠮷")
        let envelope = change.message(session: box.session)
        check(envelope["length"] as? Int == 38000 && envelope["revision"] as? Int == 1)
        let pending = try box.delivery(from: storage, selection: caret, marked: false, plainText: plain)
        check(pending == nil && !box.acknowledge(session: 13, revision: 1))
        check(box.acknowledge(session: 12, revision: 1))
        guard case .single(let next)? = try box.delivery(from: storage, selection: caret, marked: false, plainText: plain)
        else { failure("queued edit not delivered") }
        check(next.base == 1 && next.inserted == "𠮷" && next.range.location == 3)
        check(!box.acknowledge(session: 12, revision: 1))
        check(box.acknowledge(session: 12, revision: 2) && box.canFinish(marked: false))
        return bytes
    }

    private static func longSelection() throws {
        let original = String(repeating: "甲乙", count: 5800)
        let source = NSTextStorage(string: original)
        let recorder = NativeBodyDelta(source)
        defer { recorder.close() }
        let box = NativeBodyMailbox(session: 89, source: recorder)
        func message(_ marked: Bool = false) throws -> [String: Any]? {
            try box.inputMessage(from: source, selection: NSRange(location: source.length, length: 0), marked: marked)
        }
        source.replaceCharacters(in: NSRange(location: 0, length: source.length), with: "he")
        let preedit = try message(true)
        check(preedit == nil)
        source.replaceCharacters(in: NSRange(location: 0, length: 2), with: original)
        let cancel = try message()
        check(cancel == nil && box.canFinish(marked: false) && recorder.revision == 0)
        source.replaceCharacters(in: NSRange(location: 0, length: source.length), with: "核")
        let first = try message()
        check(first?["text"] as? String == "核" && first?["beforeLength"] as? Int == 11600)
        source.replaceCharacters(in: NSRange(location: 1, length: 0), with: String(repeating:"乙",count:49999))
        let pending = try message()
        check(pending == nil && !box.acknowledge(session: 89, revision: 2))
        check(box.acknowledge(session: 89, revision: 1))
        let second = try message()
        check(second?["key"] as? String == "bulk" && second?["length"] as? Int == 50000)
        check(box.acknowledge(session: 89, revision: 2))
        source.replaceCharacters(in: NSRange(location: 0, length: 0), with: "余")
        do { _ = try message(); failure("accepted oversized input") }
        catch NativeBodyDelta.Fault.oversized { check(recorder.revision == 2) }
        source.deleteCharacters(in: NSRange(location: 0, length: 1))
        let resumed = try message()
        check(resumed == nil && box.canFinish(marked: false))
        print("PASS 11600-unit cancellation, bulk replace, delayed acknowledgement, 50000 bound and recovery")
    }

    static func main() throws {
        try longSelection()
        let contiguous = try transport(plain: false), adaptive = try transport(plain: true)
        check(adaptive < contiguous)
        print("JSON edit fields, UTF-16 source length 38000, edits 400/3400, contiguous bytes \(contiguous), adaptive bytes \(adaptive)")
        do { try distantEdits() } catch { failure("distant edits: \(error)") }
        try delayedRecipient()
        let fixture = "甲乙𠮷丙"
        let storage = NSTextStorage(string: fixture)
        let edits = NativeBodyDelta(storage)
        defer { edits.close() }
        let at = NSRange(location: 1, length: 0)
        // NSTextStorage.string may bridge to a live NSString view.
        var model = fixture as NSString
        var version = 0
        func read(_ selection: NSRange, marked: Bool = false) throws -> NativeBodyDelta.Change? {
            try edits.take(from: storage, selection: selection, marked: marked, base: version)
        }
        func expect(_ selection: NSRange, _ old: String, _ new: String) throws {
            guard let delta = try read(selection) else { failure("missing delta") }
            if delta.base != version || delta.before != model.length || delta.selection != selection {
                failure("index \(version), base \(delta.base), sizes \(delta.before) and \(model.length), ranges \(delta.selection) and \(selection)")
            }
            check(delta.removed == old && delta.inserted == new)
            check(model.substring(with: delta.range) == old)
            model = model.replacingCharacters(in: delta.range, with: new) as NSString
            version += 1
            check(model.isEqual(to: storage.string) && edits.revision == version)
            let second = try read(selection)
            check(second == nil)
        }
        func reject(_ expected: NativeBodyDelta.Fault, _ body: () throws -> Void) {
            do { try body(); failure("accepted invalid edit") }
            catch let fault as NativeBodyDelta.Fault { check(fault == expected) }
            catch { failure("unexpected error") }
            check(edits.revision == version)
        }

        // Cancel preedit, then confirm an independent marked range exactly once.
        storage.replaceCharacters(in: at, with: "p")
        storage.replaceCharacters(in: NSRange(location: 1, length: 1), with: "pin")
        let preedit = try read(at, marked: true)
        check(preedit == nil)
        storage.replaceCharacters(in: NSRange(location: 1, length: 3), with: "")
        let cancel = try read(at)
        check(cancel == nil && edits.revision == 0)
        storage.replaceCharacters(in: at, with: "pin")
        storage.replaceCharacters(in: NSRange(location: 1, length: 3), with: "拼")
        try expect(NSRange(location: 2, length: 0), "", "拼")

        // Both scalars share their high surrogate. Trimming must preserve it.
        let ideograph = NSRange(location: 3, length: 2)
        storage.replaceCharacters(in: ideograph, with: "𠮸")
        reject(.invalidRange) { _ = try read(NSRange(location: 4, length: 0)) }
        reject(.outOfSync) { _ = try edits.take(from: storage, selection: at, marked: false, base: 0) }
        reject(.outOfSync) { _ = try edits.take(from: NSTextStorage(), selection: at, marked: false, base: 1) }
        try expect(ideograph, "𠮷", "𠮸")
        storage.deleteCharacters(in: ideograph)
        try expect(NSRange(location: 3, length: 0), "𠮸", "")

        // A delayed acknowledgement can leave multiple edits in one batch.
        storage.replaceCharacters(in: NSRange(location: 3, length: 1), with: "终")
        storage.replaceCharacters(in: NSRange(location: 0, length: 1), with: "一二")
        try expect(at, "甲拼乙丙", "一二拼乙终")
        storage.beginEditing()
        storage.replaceCharacters(in: NSRange(location: 2, length: 2), with: "三")
        storage.replaceCharacters(in: NSRange(location: 3, length: 0), with: "\n")
        storage.endEditing()
        try expect(at, "拼乙", "三\n")
        storage.replaceCharacters(in: at, with: String(repeating: "长", count: 4097))
        reject(.oversized) { _ = try read(at) }
        edits.close()
        reject(.outOfSync) { _ = try read(at) }
        print("PASS headless NSTextStorage, \(version) deltas, cancellation, caret, surrogate, stale, batch, bounds, delayed receipts, distant edits and detached source")
    }
}
