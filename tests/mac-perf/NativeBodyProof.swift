#if LETTER_BODY_PROOF && LETTER_TEST_FIXTURES && PREVIEW_TEXTKIT
import AppKit
import WebKit

/// Strictly synthetic UI driver. No pasteboard, HID, accessibility or system events.
@MainActor final class NativeBodyProof: NSObject, WKScriptMessageHandlerWithReply {
    let menu = NSMenu(title: "编辑")
    let bridge: NativeBodyBridge
    init(_ bridge: NativeBodyBridge) { self.bridge = bridge }

    private func snapshot(_ view: NSView, _ name: String) -> Bool {
        view.layoutSubtreeIfNeeded()
        view.displayIfNeeded()
        guard let rep = view.bitmapImageRepForCachingDisplay(in: view.bounds) else { return false }
        view.cacheDisplay(in: view.bounds, to: rep)
        guard let png = rep.representation(using: .png, properties: [:]), png.count > 1400 else { return false }
        let dest = URL(fileURLWithPath: CommandLine.arguments[3]).deletingLastPathComponent()
        do { try png.write(to: dest.appendingPathComponent(name + ".png"), options: .atomic); return true }
        catch { return false }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, let web = message.webView, let parent = web.window, parent.isVisible,
              let operation = message.body as? String else { replyHandler(nil, "test source"); return }
        if operation == "menu" {
            guard menu.items.count == 1, let entry = menu.items.first,
                  entry.title == "原生编辑正文（试用）…", entry.target === bridge,
                  entry.keyEquivalent == "e", entry.keyEquivalentModifierMask == [.command, .option],
                  bridge.validateMenuItem(entry) else { replyHandler(false, nil); return }
            menu.performActionForItem(at: 0)
            replyHandler(true, nil)
            return
        }
        if operation == "closed" {
            replyHandler(!bridge.presented && parent.attachedSheet == nil, nil)
            return
        }
        guard let input = bridge.fixtureView, let panel = bridge.fixtureSheet, panel.sheetParent === parent,
              let history = input.undoManager, input.textLayoutManager != nil else {
            replyHandler(nil, "missing TextKit sheet")
            return
        }
        let current = NSRange(location: NSNotFound, length: 0)
        let selected = NSRange(location: 3, length: 2)
        let original = "甲𠮷旧稿乙"
        let committed = "甲𠮷新乙"
        func mark() {
            input.setMarkedText("xin", selectedRange: NSRange(location: 3, length: 0), replacementRange: current)
        }
        func insert(_ text: String) {
            input.breakUndoCoalescing()
            input.insertText(text, replacementRange: current)
            input.breakUndoCoalescing()
        }
        let ok: Bool
        switch operation {
        #if LETTER_BODY_PROFILE
        case "focused":
            replyHandler(panel.isVisible && panel.firstResponder === input && input.canLeave, nil)
            return
        case "compose-bench":
            input.setMarkedText("jia", selectedRange: NSRange(location: 3, length: 0), replacementRange: current)
            ok = input.hasMarkedText() && !input.canLeave
        case "plain-bench", "commit-bench":
            let confirm = operation == "commit-bench"
            guard input.hasMarkedText() == confirm else { replyHandler(nil, "wrong marked state"); return }
            let start = ProcessInfo.processInfo.systemUptime
            input.insertText(confirm ? "家" : "甲", replacementRange: current)
            let duration = (ProcessInfo.processInfo.systemUptime - start) * 1000
            replyHandler(["ms": duration, "exact": input.failure == nil && !input.hasMarkedText()], nil)
            return
        #endif
        case "ready":
            ok = !bridge.validateMenuItem(menu.items[0]) && panel.isVisible && panel.firstResponder === input && input.string == original &&
                 input.selectedRange() == selected && input.canLeave && !history.canUndo
        case "mark":
            mark()
            ok = input.hasMarkedText() && input.markedRange() == NSRange(location: 3, length: 3) &&
                 !input.canLeave && bridge.fixtureRevision == 0
        case "cancel":
            input.cancelOperation(nil)
            ok = input.canLeave && input.string == original && input.selectedRange() == selected &&
                 !history.canUndo && bridge.fixtureRevision == 0
        case "commit":
            guard input.hasMarkedText() else { replyHandler(false, nil); return }
            insert("新")
            ok = input.string == committed && input.selectedRange() == NSRange(location: 4, length: 0)
        case "snap":
            guard let content = panel.contentView, input.string == committed, input.canLeave else {
                replyHandler(false, nil); return
            }
            ok = snapshot(content, "committed")
        case "undo":
            guard history.canUndo else { replyHandler(false, nil); return }
            history.undo()
            ok = input.string == original
        case "redo":
            guard history.canRedo else { replyHandler(false, nil); return }
            history.redo()
            ok = input.string == committed
        case "double":
            insert("一")
            insert("二")
            ok = input.string == "甲𠮷新一二乙" && !input.canLeave
        case "done":
            bridge.fixtureDone()
            ok = true
        case "stale":
            insert("错")
            ok = !input.canLeave
        case "blocked":
            ok = bridge.fixtureBlocked && !input.isEditable && input.string.contains("错")
        case "navigation":
            let old = input.string
            bridge.pageLost()
            ok = !input.isEditable && bridge.fixtureBlocked && input.string == old && bridge.presented
        case "discard":
            bridge.fixtureRelease()
            ok = true
        case "sync":
            replyHandler(["settled": input.canLeave, "n": bridge.fixtureRevision,
                          "blocked": bridge.fixtureBlocked], nil)
            return
        default: replyHandler(nil, "unsupported fixture"); return
        }
        if !ok { print("NativeBodyProof", operation, input.bindState, "seq", bridge.fixtureRevision,
                       "focused", panel.firstResponder === input, "undo", history.canUndo, "visible", panel.isVisible) }
        replyHandler(ok, nil)
    }
}
#endif
