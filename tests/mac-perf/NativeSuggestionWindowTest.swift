#if LETTER_TEST_FIXTURES && LETTER_SUGGESTION_WINDOW_TEST && arch(arm64)
import AppKit

// Standalone companion to NativeFormControlTest. Build only in the isolated
// window job, after tests/mac-ci-runtime.sh. Never fall back to a physical Mac.
@main @MainActor
private enum NativeSuggestionWindowTest {
    private static func inVirtualMac() -> Bool {
        let process = Process()
        let output = Pipe()
        process.executableURL = URL(fileURLWithPath: "/usr/sbin/sysctl")
        process.arguments = ["-n", "hw.model"]
        process.standardOutput = output
        do { try process.run() } catch { return false }
        process.waitUntilExit()
        return process.terminationStatus == 0 &&
            output.fileHandleForReading.readDataToEndOfFile().starts(with: "VirtualMac".utf8)
    }

    static func main() {
        let env = ProcessInfo.processInfo.environment
        let name = env["RUNNER_NAME"] ?? ""
        guard #available(macOS 26, *),
              CommandLine.arguments.dropFirst().elementsEqual(["--isolated-suggestion-window"]),
              env["GITHUB_ACTIONS"] == "true", env["GITHUB_REPOSITORY_ID"] == "1494600358",
              env["RUNNER_OS"] == "macOS", env["RUNNER_ARCH"] == "ARM64",
              env["RUNNER_ENVIRONMENT"] == "self-hosted", env["LETTER_MAC_ISOLATED"] == "1",
              env["GITHUB_EVENT_NAME"] == "pull_request", env["GITHUB_RUN_ATTEMPT"] == "1",
              ["letter-mac-arm64-isolated-pr-1","letter-mac-arm64-isolated-pr-2"].contains(name),
              let login = CGSessionCopyCurrentDictionary() as? [String:Any],
              login["kCGSSessionOnConsoleKey"] as? Bool == true,
              login["CGSSessionScreenIsLocked"] as? Bool != true,
              inVirtualMac() else {
            fputs("Requires explicit opt-in on the isolated test VM.\n", stderr)
            exit(64)
        }

        let app = NSApplication.shared
        // Launch Services may already have established a regular app. Check
        // the resulting policy rather than asking for a redundant transition.
        if app.activationPolicy() != .regular { app.setActivationPolicy(.regular) }
        check(app.activationPolicy() == .regular, "activation policy")
        let main = NSMenu()
        let appEntry = main.addItem(withTitle: "App", action: nil, keyEquivalent: "")
        appEntry.submenu = NSMenu(title: "App")
        let edit = NSMenu(title: "编辑")
        main.addItem(withTitle: "编辑", action: nil, keyEquivalent: "").submenu = edit
        edit.addItem(withTitle: "撤销", action: NSSelectorFromString("undo:"), keyEquivalent: "z")
        edit.addItem(withTitle: "重做", action: NSSelectorFromString("redo:"), keyEquivalent: "Z")
        app.mainMenu = main
        app.finishLaunching()
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 340, height: 144),
                              styleMask: [.titled], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.center()
        app.activate()
        window.makeKeyAndOrderFront(nil)
        wait("key window") { app.isActive && window.isKeyWindow && window.isVisible }
        let count = NSPasteboard.general.changeCount // Never read or set system clipboard data.
        for scenario in Scenario.allCases {
            exercise(scenario, in: window)
            check(NSPasteboard.general.changeCount == count, "system clipboard changed")
            print("PASS native suggestion window \(scenario)")
        }
        window.close()
        print("PASS native suggestion window finished")
    }

    enum Scenario: CaseIterable { case accept, repeatTab, withdraw, escape, previewTab, predictionTab, mixedTab }

    static func check(_ ok: Bool, _ label: String, line: Int = #line) {
        if !ok {
            fputs("NativeSuggestionWindowTest failed at \(line): \(label)\n", stderr)
            exit(1)
        }
    }

    static func wait(_ label: String, until ready: () -> Bool) {
        let deadline = ProcessInfo.processInfo.systemUptime + 3
        repeat {
            if let event = NSApp.nextEvent(matching: .any, until: Date(timeIntervalSinceNow: 0.01),
                                           inMode: .default, dequeue: true) {
                NSApp.sendEvent(event)
            }
            NSApp.updateWindows()
            if ready() { return }
        } while ProcessInfo.processInfo.systemUptime < deadline
        check(false, label)
    }

    static func exercise(_ scenario: Scenario, in window: NSWindow) {
        let root = NSView(frame: window.contentLayoutRect)
        window.contentView = root
        let seed = "合成稿𠮷\n"
        let prefix = seed + "请"
        let withModel = scenario == .predictionTab || scenario == .mixedTab
        let suffix = withModel ? "核实" : "核实。"
        let accepted = prefix + suffix
        let session = UUID().uuidString
        let implicit = NSRange(location: NSNotFound, length: 0)
        var edits: [String] = []
        var exits: [String] = []
        var last = seed
        var seq = 0
        weak var target: NativeFormControl?
        // Mirror NativeFormBridge.send's sequence and change/selection split.
        guard let field = NativeFormControl(kind: "multiline", label: "合成正文", value: seed,
                                           limit: 128, start: seed.utf16.count, length: 0,
                                           send: { action, value, _ in
            seq += 1
            if action != "change" {
                check(value == last, "navigation changed body")
                exits.append(action)
            } else if value != last {
                edits.append(value)
                last = value
                target?.trackSuggestion(session: session, seq: seq)
            } else {
                target?.clearSuggestion()
            }
        }) else { fatalError("synthetic field rejected") }
        target = field
        field.frame = root.bounds.insetBy(dx: 12, dy: 12)
        root.addSubview(field)
        defer { field.retire(); field.removeFromSuperview() }
        field.activate()
        guard let editor = window.firstResponder as? NSTextView, editor.isDescendant(of: field),
              let history = editor.undoManager else { fatalError("missing real form editor") }
        let board = NSPasteboard.withUniqueName()
        defer { board.releaseGlobally() }

        func key(_ code: UInt16, _ characters: String, flags: NSEvent.ModifierFlags = []) {
            check(window.isKeyWindow && window.firstResponder === editor, "wrong key target")
            guard let event = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags,
                timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                context: nil, characters: characters, charactersIgnoringModifiers: characters,
                isARepeat: false, keyCode: code) else { fatalError("missing key event") }
            if flags.contains(.command) { NSApp.sendEvent(event) }
            else { window.sendEvent(event) }
        }
        func body(_ text: String) {
            check(field.currentValue == text && editor.string == text && last == text &&
                  editor.textStorage?.string == text, "uncommitted content escaped into body")
        }
        func noOffer() {
            check(root.subviews.count == 1 && root.subviews.first === field &&
                  editor.accessibilityHelp()?.contains(suffix) != true, "offer still visible")
        }

        wait("editor layout") { !editor.visibleRect.isEmpty && window.firstResponder === editor }
        editor.setMarkedText("qing", selectedRange: NSRange(location: 4, length: 0), replacementRange: implicit)
        check(field.isComposing && field.currentValue == seed && edits.isEmpty, "preedit published")
        let undoItem = NSMenuItem(title: "撤销", action: NSSelectorFromString("undo:"), keyEquivalent: "z")
        let redoItem = NSMenuItem(title: "重做", action: NSSelectorFromString("redo:"), keyEquivalent: "Z")
        check(!editor.validateMenuItem(undoItem) && !editor.validateMenuItem(redoItem), "history during IME")
        editor.insertText("请", replacementRange: implicit)
        wait("committed text") { !field.isComposing && history.groupingLevel == 0 && field.currentValue == prefix }
        body(prefix)
        check(edits == [prefix] && exits.isEmpty && field.currentSelection == NSRange(location: prefix.utf16.count, length: 0),
              "commit count or UTF-16 caret")
        let request = seq
        func reply(_ proposed: String, _ number: Int) {
            field.suggest(["op": "suggest", "session": session, "seq": number,
                           "start": prefix.utf16.count, "suffix": proposed])
        }
        reply(suffix, request - 1)
        noOffer()
        var predictionReply: FormPrediction.Reply?
        defer {
            if withModel {
                FormPrediction.revoke()
                FormPrediction.send = nil
            }
        }
        if withModel {
            // A synthetic two-stage model reply, using the real AppKit field,
            // drawing, keyboard handling and undo stack. No model or network.
            let options = ["field":"body", "kind":"工作联系函", "prefix":"请", "grant":"fixture"]
            FormPrediction.send = { owner, info, receive in
                check(owner == session && info == options, "unexpected prediction source")
                predictionReply = receive
                return {}
            }
            var message: [String:Any] = ["op":"suggest", "session":session, "seq":request,
                                         "start":prefix.utf16.count, "suffix":"", "prediction":options]
            if scenario == .mixedTab {
                message["suffix"] = suffix
                message["ranked"] = true
                message["alternatives"] = [suffix, "留意"]
            }
            field.suggest(message)
            check(predictionReply != nil, "missing prediction request")
            predictionReply?([suffix, "检查", "留意"], false)
        } else if scenario == .previewTab {
            field.suggest(["op":"suggest", "session":session, "seq":request, "start":prefix.utf16.count,
                           "suffix":"", "alternatives":[suffix,"检查。","留意。"], "previewChoices":true])
        } else {
            reply(suffix, request)
        }
        wait("visible native overlay") {
            window.displayIfNeeded()
            guard root.subviews.count == 2, let tail = root.subviews.last, tail !== field else { return false }
            return !tail.isHiddenOrHasHiddenAncestor && !tail.bounds.isEmpty && tail.visibleRect.contains(tail.bounds)
                && editor.accessibilityHelp()?.contains(suffix) == true
        }
        if let predictionReply {
            func showsChoices(_ count: Int) -> Bool {
                window.displayIfNeeded()
                guard let tail = root.subviews.last as? FormTail else { return false }
                if scenario == .mixedTab {
                    guard tail.offer.alternatives.starts(with: [suffix, "留意", "检查"]),
                          tail.offer.generated.isDisjoint(with: [suffix, "留意"]) else { return false }
                }
                return tail.showsGeneratedWord && tail.examples == ["检查", "留意"] &&
                    tail.offer.alternatives.count == count && tail.offer.insertion == suffix &&
                    editor.accessibilityHelp()?.contains("按 Tab 采纳") == true
            }
            wait("first two model alternatives") { showsChoices(3) }
            predictionReply([suffix, "检查", "留意", "核实情况"], true)
            wait("stable model alternatives") { showsChoices(4) }
        }
        body(prefix)
        check(edits == [prefix] && exits.isEmpty, "suggestion reported as edit")
        for type in [NSPasteboard.PasteboardType.string, .init(rawValue: "NSStringPboardType")] {
            board.declareTypes([type], owner: nil)
            _ = editor.writeSelection(to: board, type: type)
            check(board.string(forType: .string)?.contains(suffix) != true, "ghost copied")
        }

        switch scenario {
        case .previewTab:
            guard let tail = root.subviews.last as? FormTail else {
                check(false, "missing alternatives view"); return
            }
            check(tail.painted && tail.examples == [suffix,"检查。","留意。"], "examples not drawn")
            check(tail.offer.insertion == nil && editor.accessibilityHelp()?.contains("尚未选择") == true,
                  "preview must not silently choose a row")
            key(48, "\t")
            noOffer()
            check(exits == ["next"] && edits == [prefix], "unselected preview took Tab")
            body(prefix)
        case .accept, .repeatTab, .predictionTab, .mixedTab:
            // The control itself rejects Tab until the overlay has been drawn.
            key(48, "\t")
            wait("Tab accepted") { field.currentValue == accepted && history.groupingLevel == 0 }
            noOffer()
            reply(suffix, request)
            noOffer()
            body(accepted)
            check(edits == [prefix, accepted] && exits.isEmpty && history.canUndo, "duplicate Tab edit or navigation")
            if scenario == .repeatTab {
                key(48, "\t")
                body(accepted)
                check(exits == ["next"] && edits == [prefix, accepted], "second Tab repeated the suffix")
                return
            }
            check(NSApp.target(forAction: undoItem.action!, to: nil, from: undoItem) as? NSTextView === editor &&
                  editor.validateMenuItem(undoItem) && !editor.validateMenuItem(redoItem), "undo routing")
            key(6, "z", flags: .command)
            body(prefix)
            check(history.canRedo && edits == [prefix, accepted, prefix], "one undo must keep the commit")
            check(NSApp.target(forAction: redoItem.action!, to: nil, from: redoItem) as? NSTextView === editor &&
                  editor.validateMenuItem(redoItem), "redo routing")
            key(6, "Z", flags: [.command, .shift])
            body(accepted)
            history.undo()
            body(prefix)
            reply(suffix, request)
            noOffer()
            check(edits == [prefix, accepted, prefix, accepted, prefix] && exits.isEmpty, "replay created another edit")
        case .withdraw:
            reply("", request)
            noOffer()
            reply(suffix, request)
            noOffer()
            key(48, "\t")
            check(exits == ["next"] && edits == [prefix], "withdrawn reply captured Tab")
            body(prefix)
        case .escape:
            key(53, "\u{1b}")
            noOffer()
            reply(suffix, request)
            noOffer()
            check(exits.isEmpty && window.firstResponder === editor, "first Escape left editor")
            editor.selectAll(nil)
            check(editor.selectedRange() == NSRange(location: 0, length: prefix.utf16.count), "copy selection")
            // AppKit reports no writable types at a caret. With a selection,
            // TextKit can advertise the older NSStringPboardType spelling.
            guard let plain = editor.writablePasteboardTypes.first(where: {
                $0 == .string || $0.rawValue == "NSStringPboardType"
            }) else { check(false, "plain text unavailable"); return }
            board.declareTypes([plain], owner: nil)
            check(editor.writeSelection(to: board, type: plain) && board.string(forType: .string) == prefix,
                  "plain copy must equal original body")
            key(53, "\u{1b}")
            check(exits == ["cancel"] && edits == [prefix], "second Escape did not cancel")
            body(prefix)
        }
    }
}
#endif
