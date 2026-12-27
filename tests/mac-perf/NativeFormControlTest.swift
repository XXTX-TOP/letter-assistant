import AppKit

// Run only in an approved macOS test session. No window, user pasteboard,
// files, input-source switching or document contents are needed.
@main @MainActor struct NativeFormControlTest {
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
        guard #available(macOS 14.0, *) else { exit(64) }
        NSApplication.shared.setActivationPolicy(.prohibited)
        checkFields()
    }

    @available(macOS 14.0, *)
    static func checkFields() {
        var events: [(String, String, NSRange)] = []
        func make(_ kind: String, _ value: String, _ cap: Int = 0,
                  _ start: Int = 0, _ length: Int = 0) -> NativeFormControl? {
            NativeFormControl(kind: kind, label: "示例", value: value, limit: cap,
                              start: start, length: length) { events.append(($0, $1, $2)) }
        }
        func input(_ control: NativeFormControl) -> NSTextView {
            (control.subviews.first as! NSScrollView).documentView as! NSTextView
        }
        let original = "甲𠮷旧稿乙"
        precondition(make("text", original, 5) == nil)
        precondition(make("multiline", original, 5) == nil)
        precondition(make("text", "", -1) == nil)
        precondition(make("date", "2000-01-01", 9) == nil)
        precondition(events.isEmpty)
        precondition(make("text", original, 6, 2) == nil)
        precondition(make("text", original, 6, 0, Int.max) == nil)
        precondition(make("text", "换\n行") == nil)
        precondition(make("text", "稿\0件") == nil)
        precondition(make("date", "1899-12-31") == nil)
        precondition(make("date", "1900-01-01")?.currentValue == "1900-01-01")
        precondition(make("date", "2023-02-29") == nil)
        precondition(make("date", "2024-02-29")?.currentValue == "2024-02-29")
        precondition(make("date", "")?.currentValue == "")
        precondition(make("level", "未知") == nil)
        let level = make("level", "普通")!
        let popup = level.subviews.first as! NSPopUpButton
        precondition(popup.itemTitles == ["加急", "紧急", "普通"])
        popup.selectItem(withTitle: "加急")
        popup.sendAction(popup.action, to: popup.target)
        precondition(level.currentValue == "加急")
        level.undoManager!.undo()
        precondition(level.currentValue == "普通")
        level.undoManager!.redo()
        precondition(level.currentValue == "加急")
        level.retire()
        events.removeAll()
        let body = make("multiline", original, 6, 3, 2)!
        let text = input(body)
        let implicit = NSRange(location: NSNotFound, length: 0)
        func phonetic() {
            text.setMarkedText("zhong", selectedRange: NSRange(location: 5, length: 0), replacementRange: implicit)
            precondition(body.isComposing && body.currentValue == original)
            precondition(body.currentSelection == NSRange(location: 3, length: 2))
            precondition(events.isEmpty)
        }
        phonetic()
        text.cancelOperation(nil)
        precondition(text.string == original && !body.isComposing && events.isEmpty)
        phonetic()
        text.insertText("中国", replacementRange: implicit)
        precondition(events.count == 1 && events.first?.1 == "甲𠮷中国乙")
        text.breakUndoCoalescing()
        text.undoManager!.undo()
        precondition(text.string == original && events.last?.1 == original)
        text.undoManager!.redo()
        precondition(text.string == "甲𠮷中国乙" && events.last?.1 == text.string)
        text.insertText("超限", replacementRange: implicit)
        precondition(text.string == "甲𠮷中国乙")
        text.setSelectedRange(NSRange(location: 0, length: 3))
        RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.02))
        precondition(events.last?.2 == NSRange(location: 0, length: 3))
        text.insertBacktab(nil)
        text.insertTab(nil)
        precondition(events.last?.0 == "previous")
        body.retire()
        events.removeAll()
        let single = make("text", "收文单位")!
        input(single).insertNewline(nil)
        precondition(events.last?.0 == "done")
        single.retire()
        let lines = make("multiline", "")!
        input(lines).insertText(NSAttributedString(string: "甲\r\n乙"), replacementRange: implicit)
        input(lines).cancelOperation(nil)
        precondition(events.last?.0 == "cancel" && events.last?.1 == "甲\n乙")
        lines.retire()
        print("PASS native form controls: selection, IME, undo, navigation, date and level")
    }
}
