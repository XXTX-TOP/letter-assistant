// No app, windows, input source changes, fixtures from disk, or clipboard.
#if PREVIEW_TEXTKIT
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
    static func main() throws {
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
        print("PASS headless NSTextStorage, \(version) deltas, cancellation, caret, surrogate, stale, batch, bounds, delayed receipts and detached source")
    }
}
#endif
