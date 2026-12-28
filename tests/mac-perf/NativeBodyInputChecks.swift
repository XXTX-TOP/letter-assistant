#if PREVIEW_TEXTKIT
import AppKit

// No window, real input source, file data, pasteboard or accessibility access.
@main @MainActor struct NativeBodyInputChecks {
    static func main() {
        let env = ProcessInfo.processInfo.environment
        guard env["GITHUB_ACTIONS"] == "true", env["GITHUB_REPOSITORY_ID"] == "1494600358",
              env["RUNNER_OS"] == "macOS" else { exit(64) }
        #if arch(arm64)
        guard env["RUNNER_ENVIRONMENT"] == "self-hosted", env["RUNNER_ARCH"] == "ARM64",
              env["LETTER_MAC_ISOLATED"] == "1" else { exit(64) }
        #else
        exit(64)
        #endif
        NSApplication.shared.setActivationPolicy(.prohibited)
        let view = NativeBodyInput(usingTextLayoutManager: true)
        let current = NSRange(location: NSNotFound, length: 0)
        let original = "甲𠮷旧稿乙"
        let selected = NSRange(location: 3, length: 2)
        var sent = [[String: Any]]()
        func check(_ condition: Bool, line: Int = #line) {
            if !condition { print("FAIL NativeBodyInput", line, view.bindState, "sent", sent.count); exit(1) }
        }
        // UTF-16 range coordinates are shared by WebKit and TextKit. Reject
        // partial graphemes, wrap both ways and cover a caret inside a match.
        let sample: NSString = "𠮷正文🥇正文"
        let left = NSRange(location: 2, length: 2), right = NSRange(location: 6, length: 2)
        check(NativeBodyFind.match("正文", in: sample, from: left) == right)
        check(NativeBodyFind.match("正文", in: sample, from: right) == left)
        check(NativeBodyFind.match("正文", in: sample, from: left, backwards: true) == right)
        check(NativeBodyFind.match("正文", in: sample, from: right, backwards: true) == left)
        check(NativeBodyFind.match("正文", in: "正文", from: NSRange(location: 1, length: 0)) == NSRange(location: 0, length: 2))
        check(NativeBodyFind.match("𠮷", in: sample, from: right) == NSRange(location: 0, length: 2))
        check(NativeBodyFind.match("正文", in: sample, from: current) == nil)
        check(NativeBodyFind.match("", in: sample, from: left) == nil)
        check(NativeBodyFind.match("丙", in: sample, from: left) == nil)
        let start = NSRange(location: 0, length: 0)
        check(NativeBodyFind.match("e", in: "e\u{301}e", from: start) == NSRange(location: 2, length: 1))
        check(NativeBodyFind.match("👨", in: "👨‍👩‍👧", from: start) == nil)
        check(NativeBodyFind.match("e", in: "ee\u{301}", from: start, backwards: true) == NSRange(location: 0, length: 1))
        let longSample = (String(repeating: "甲", count: 49_998) + "𠮷") as NSString
        check(NativeBodyFind.match("𠮷", in: longSample, from: start) == NSRange(location: 49_998, length: 2))
        print("PASS literal native find, UTF-16, composed boundaries, bidirectional wrap and 50k")
        func open(_ id: Int, _ text: String, _ range: NSRange) -> Bool {
            view.load(session: id, text: text, selection: range) { sent.append($0) }
        }
        func mark(_ word: String) {
            view.setMarkedText(word, selectedRange: NSRange(location: word.utf16.count, length: 0),
                               replacementRange: current)
            check(view.hasMarkedText() && !view.canLeave && view.failure == nil)
        }
        func insert(_ text: String) { view.insertText(text, replacementRange: current) }

        check(open(7, original, selected) && view.canLeave && view.textLayoutManager != nil)
        guard let history = view.undoManager else { exit(2) }
        history.groupsByEvent = false
        func edit(_ action: () -> Void) {
            view.breakUndoCoalescing()
            history.beginUndoGrouping()
            action()
            view.breakUndoCoalescing()
            history.endUndoGrouping()
        }
        // An explicitly opened empty NSUndoManager group itself makes
        // canUndo true. Only open a group for real, committed edits.
        for cancel in 0..<4 {
            mark("x")
            mark("xin")
            check(!view.resignFirstResponder() && !open(8, "别稿", NSRange()))
            let marked = view.markedRange()
            check(view.confirmedBodyForRecovery() == original)
            check(view.hasMarkedText() && view.markedRange() == marked && sent.isEmpty)
            print("composition", cancel, view.bindState)
            switch cancel {
            case 0: insert("")
            case 1: view.cancelOperation(nil)
            case 2: view.unmarkText()
            default: view.setMarkedText("", selectedRange: NSRange(), replacementRange: current)
            }
            print("cancel", cancel, view.bindState, "restored", view.string == original, "undo", history.canUndo)
            check(view.canLeave && view.string == original && view.selectedRange() == selected)
            check(sent.isEmpty && !history.canUndo)
        }
        edit { mark("xin"); insert("新") }
        check(view.string == "甲𠮷新乙" && !view.hasMarkedText() && sent.count == 1)
        check(view.hintToken != nil)
        check(sent[0]["id"] as? Int == 7 && sent[0]["revision"] as? Int == 1 &&
              sent[0]["location"] as? Int == 3 && sent[0]["removed"] as? String == "旧稿" &&
              sent[0]["inserted"] as? String == "新" && sent[0]["start"] as? Int == 4)
        check(!view.resignFirstResponder() && !open(8, "别稿", NSRange()))
        check(!view.acknowledge(session: 6, revision: 1) && !view.acknowledge(session: 7, revision: 2))
        // No undo group for the second cancellation either. Undo must
        // reach the single commit immediately before this composition.
        // The previous edit has not been acknowledged. Keep it, but do
        // not expose the phonetic replacement or change the editing session.
        check(view.confirmedBodyForRecovery() == "甲𠮷新乙")
        mark("gao")
        check(view.confirmedBodyForRecovery() == "甲𠮷新乙" && view.hasMarkedText() && sent.count == 1)
        check(view.acknowledge(session: 7, revision: 1))
        check(!view.canLeave && sent.count == 1)
        check(view.hintToken == nil && view.fixtureHint == nil)
        insert("")
        check(history.canUndo && !history.canRedo)
        check(view.canLeave && view.string == "甲𠮷新乙" && sent.count == 1)
        // Stale actions sent specifically to an inactive editor must not
        // consume a valid group, even when its history can still be replayed.
        func inactive(_ selector: String) {
            let action = NSSelectorFromString(selector)
            let entry = NSMenuItem(title: "", action: action, keyEquivalent: "")
            check(view.window == nil && view.responds(to: action) && !view.validateMenuItem(entry))
            check(view.tryToPerform(action, with: entry))
        }
        inactive("undo:")
        check(view.string == "甲𠮷新乙" && sent.count == 1 && history.canUndo && !history.canRedo)
        history.undo()
        check(view.string == original && sent.count == 2 && sent[1]["inserted"] as? String == "旧稿")
        // Provisional composition between undo and redo cannot consume redo.
        mark("shi")
        view.cancelOperation(nil)
        check(view.string == original && history.canRedo && sent.count == 2)
        inactive("redo:")
        check(view.string == original && history.canRedo && sent.count == 2)
        history.redo()
        check(!view.canLeave && view.string == "甲𠮷新乙" && sent.count == 2)
        check(view.acknowledge(session: 7, revision: 2) && sent.count == 3)
        check(!view.acknowledge(session: 7, revision: 2) && !view.canLeave)
        check(view.acknowledge(session: 7, revision: 3) && view.canLeave)
        check(view.hintToken == nil && view.fixtureHint == nil)
        check(!open(7, "别稿", NSRange()) && !open(8, original, NSRange(location: 2, length: 0)))
        check(open(8, "别稿", NSRange()) && !history.canUndo && !history.canRedo)
        edit { insert("文") }
        check(!view.acknowledge(session: 7, revision: 1) && !view.canLeave)
        check(view.acknowledge(session: 8, revision: 1) && view.canLeave && sent.count == 4)
        check(view.window == nil && view.failure == nil)
        check(view.hintToken != nil)
        view.setSelectedRange(NSRange(location: 0, length: 0))
        check(view.hintToken == nil)
        // Two distant edits while awaiting the same acknowledgement. The
        // original controller sent 3,001 characters for this case.
        check(open(9, String(repeating: "核查", count: 19000), NSRange()))
        check(view.hintToken == nil)
        edit { insert("始") }
        let outdated = view.hintToken
        edit {
            view.setSelectedRange(NSRange(location: 400, length: 1))
            insert("改")
            check(outdated != nil && view.hintToken != nil && outdated != view.hintToken)
            view.setSelectedRange(NSRange(location: 3400, length: 1))
            insert("终")
        }
        check(sent.count == 5 && !view.canLeave)
        check(view.acknowledge(session: 9, revision: 1) && sent.count == 6)
        let parts = sent[5]["changes"] as? [[String: Any]]
        check(parts?.compactMap { $0["location"] as? Int } == [400, 3400])
        check(parts?.compactMap { $0["inserted"] as? String } == ["改", "终"])
        check(sent[5]["length"] as? Int == 38001 && sent[5]["baseRevision"] as? Int == 1)
        check(view.acknowledge(session: 9, revision: 2) && view.canLeave)
        // Long selection cancellation is a zero-change operation, even if
        // it exceeds the size of the compact delivery channel.
        let long = String(repeating: "甲乙", count: 5800)
        let whole = NSRange(location: 0, length: long.utf16.count)
        check(open(10, long, whole))
        mark("he")
        check(view.confirmedBodyForRecovery() == long && view.hasMarkedText())
        view.unmarkText()
        check(view.canLeave && !history.canUndo && view.string == long && view.selectedRange() == whole)
        check(sent.count == 6)
        var notices = 0
        view.onProblem = { _ in notices += 1 }
        insert(String(repeating: "超", count: 50001))
        check(view.canLeave && view.string == long && notices == 1 && sent.count == 6)
        edit { insert("单\r\n行") }
        check(view.string == "单\n行" && sent.count == 7 && sent[6]["key"] as? String == "bulk")
        check(view.acknowledge(session: 10, revision: 1) && view.canLeave)
        // A second writer changed the storage. Do not guess where the old
        // selection belongs, even if the replacement kept the same length.
        check(open(11, original, selected))
        mark("xin")
        view.textStorage?.replaceCharacters(in: NSRange(location: 0, length: 1), with: "丙")
        let altered = view.string
        check(view.confirmedBodyForRecovery() == nil && view.string == altered)
        view.cancelOperation(nil)
        check(view.confirmedBodyForRecovery() == nil)
        check(view.string == altered && sent.count == 7 && !view.canLeave && view.failure == .outOfSync)
        check(!open(12, "新稿", NSRange()))
        print("OK NativeBodyInput: cancel x4, UTF-16 selection, commit, undo/redo, stale ack, switch, sparse replay, stale mark")
    }
}
#endif
