#if LETTER_BODY_PROOF && LETTER_TEST_FIXTURES && PREVIEW_TEXTKIT
import AppKit
import WebKit

/// Strictly synthetic UI driver. No pasteboard, HID, accessibility or system events.
@MainActor final class NativeBodyProof: NSObject, WKScriptMessageHandlerWithReply {
    let menu = NSMenu(title: "编辑")
    private let review = NativeReviewProof()
    let bridge: NativeBodyBridge
    private let edit = NSMenu(title: "编辑")
    init(_ bridge: NativeBodyBridge) {
        self.bridge = bridge
        super.init()
        #if !LETTER_BODY_PROFILE
        // Match main.swift. Neither menu command gets a hard-coded target.
        let main = NSMenu(), first = NSMenuItem(), entry = NSMenuItem()
        main.addItem(first)
        first.submenu = NSMenu(title: "Probe")
        main.addItem(entry)
        entry.submenu = edit
        edit.addItem(withTitle: "撤销", action: NSSelectorFromString("undo:"), keyEquivalent: "z")
        edit.addItem(withTitle: "重做", action: NSSelectorFromString("redo:"), keyEquivalent: "Z")
        NSApp.mainMenu = main
        #endif
    }

    // Local AppKit events only. Never post to the system or call the
    // history object as a fallback when the responder chain is broken.
    private func replay(_ input: NativeBodyInput, redo: Bool, keyboard: Bool) -> Bool {
        let index = redo ? 1 : 0
        guard let panel = input.window, panel.isKeyWindow, panel.firstResponder === input,
              let item = edit.item(at: index), let action = item.action, item.target == nil,
              NSApp.target(forAction: action, to: nil, from: item) as? NativeBodyInput === input,
              input.validateMenuItem(item) else { return false }
        if keyboard {
            let key = redo ? "Z" : "z"
            for type in [NSEvent.EventType.keyDown, .keyUp] {
                guard panel.isKeyWindow, panel.firstResponder === input,
                      let event = NSEvent.keyEvent(with: type, location: .zero,
                          modifierFlags: redo ? [.command, .shift] : .command,
                          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: panel.windowNumber,
                          context: nil, characters: key, charactersIgnoringModifiers: key,
                          isARepeat: false, keyCode: 6) else { return false }
                NSApp.sendEvent(event)
            }
        } else {
            edit.update()
            guard item.isEnabled else { return false }
            edit.performActionForItem(at: index)
        }
        return panel.isKeyWindow && panel.firstResponder === input
    }

    // The active key event matters to NSTextView.doCommand. Nested
    // sendEvent from a WebKit callback doesn't advance NSApp.currentEvent.
    // Use only this application's queue and verify the pair at dispatch.
    private func key(_ input: NativeBodyInput, _ code: UInt16, _ text: String,
                     _ flags: NSEvent.ModifierFlags = []) async -> Bool {
        guard let panel = input.window, panel.isKeyWindow, panel.firstResponder === input,
              !input.hasMarkedText() else { return false }
        var pair = [NSEvent]()
        for type in [NSEvent.EventType.keyDown, .keyUp] {
            guard let event = NSEvent.keyEvent(with: type, location: .zero, modifierFlags: flags,
                    timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: panel.windowNumber,
                    context: nil, characters: text, charactersIgnoringModifiers: text,
                    isARepeat: false, keyCode: code) else { return false }
            pair.append(event)
        }
        var received = 0, refused = false
        guard let monitor = NSEvent.addLocalMonitorForEvents(matching: [.keyDown,.keyUp], handler: { event in
            guard !refused, received < 2, event.type == pair[received].type, event.keyCode == code,
                  event.window === panel, panel.isKeyWindow, panel.firstResponder === input,
                  !input.hasMarkedText(), event.type != .keyDown || !event.isARepeat else {
                refused = true
                return nil
            }
            received += 1
            return event
        }) else { return false }
        defer { NSEvent.removeMonitor(monitor) }
        for event in pair { NSApp.postEvent(event, atStart: false) }
        let end = ProcessInfo.processInfo.systemUptime + 2
        while !refused, received < 2, ProcessInfo.processInfo.systemUptime < end {
            do { try await Task.sleep(nanoseconds: 5_000_000) } catch { return false }
        }
        return !refused && received == 2 && panel.isKeyWindow && panel.firstResponder === input
    }

    // Hit the painted overlay inside this window, without posting HID events.
    private func click(_ tail: FormTail, _ target: FormTailPointer.Target) -> Bool {
        guard let panel=tail.window, let root=panel.contentView, panel.isKeyWindow else { return false }
        for y in stride(from: CGFloat(1), to: tail.bounds.height, by: 3) {
            for x in stride(from: CGFloat(1), to: tail.bounds.width, by: 3) {
                let point=NSPoint(x:x,y:y)
                guard tail.target(at:point)==target else { continue }
                let location=tail.convert(point,to:nil)
                guard root.hitTest(root.superview?.convert(location,from:nil) ?? location) === tail else { return false }
                for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
                    guard let event=NSEvent.mouseEvent(with:type,location:location,modifierFlags:[],
                         timestamp:ProcessInfo.processInfo.systemUptime,windowNumber:panel.windowNumber,
                         context:nil,eventNumber:1,clickCount:1,pressure:1) else { return false }
                    panel.sendEvent(event)
                }
                return true
            }
        }
        return false
    }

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
        if operation.hasPrefix("review-") {
            if operation == "review-snapshot", let root = parent.attachedSheet?.contentView {
                replyHandler(snapshot(root,"review-center"),nil)
            } else {
                replyHandler(review.exercise(operation, web:web, owner:parent),nil)
            }
            return
        }
        if operation == "menu" || operation == "menu-side" {
            guard menu.items.count == 2, let entry = menu.items.first, let split = menu.items.last,
                  entry.title == "原生编辑正文（试用）…", entry.target === bridge,
                  entry.keyEquivalent == "e", entry.keyEquivalentModifierMask == [.command, .option],
                  split.title == "分栏编辑正文…", split.target === bridge,
                  split.keyEquivalent == "e", split.keyEquivalentModifierMask == [.command, .option, .shift],
                  bridge.validateMenuItem(entry), bridge.validateMenuItem(split) else { replyHandler(false, nil); return }
            menu.performActionForItem(at: operation == "menu" ? 0 : 1)
            replyHandler(true, nil)
            return
        }
        if operation == "side-size" {
            guard !bridge.presented else { replyHandler(false, nil); return }
            parent.setContentSize(NSSize(width: 840, height: 630))
            replyHandler(true, nil)
            return
        }
        if operation == "closed" {
            replyHandler(!bridge.presented && parent.attachedSheet == nil, nil)
            return
        }
        if (operation == "hint-ready" || operation == "choices-ready"), !bridge.presented { replyHandler(false, nil); return }
        guard let input = bridge.fixtureView, let panel = bridge.fixtureSheet, panel.sheetParent === parent,
              let find = bridge.fixtureFinder,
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
        func liveChoices() -> FormTail? {
            panel.contentView?.subviews.compactMap { $0 as? FormTail }.first { input.isCurrent($0) }
        }
        func choiceText(_ left: String) -> Bool {
            let right=bridge.fixtureSplit ? "\n下一段原文保留。" : ""
            return input.string == left+right &&
                input.selectedRange() == NSRange(location:left.utf16.count,length:0)
        }
        // Measure the real controls, not a fixed raster crop. Status length
        // must not move the primary button, even at the minimum sheet width.
        func trailing(_ button: NSButton) -> Bool {
            guard let content = panel.contentView else { return false }
            content.layoutSubtreeIfNeeded()
            let rect = button.convert(button.bounds, to: content)
            let gap = content.bounds.maxX - rect.maxX
            return button.window === panel && !button.isHiddenOrHasHiddenAncestor &&
                (8...25).contains(gap) && rect.width > 30 && rect.width < 130 && content.bounds.contains(rect)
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
        case "side-frame":
            let viewport = parent.convertToScreen(web.convert(web.bounds, to: nil))
            let left = panel.frame.minX - viewport.minX
            let right = panel.frame.maxX - viewport.minX
            replyHandler(["left": left, "right": right, "width": viewport.width,
                          "height": panel.frame.height, "bottom": panel.frame.minY - viewport.minY,
                          "input": panel.firstResponder === input,
                          "controls": trailing(find.show) && trailing(bridge.fixtureDoneButton)], nil)
            return
        case "choices-ready":
            replyHandler(panel.isKeyWindow && panel.firstResponder === input && input.canLeave &&
                         choiceText("维保人员计划更换") && !history.canUndo, nil)
            return
        case "choices-commit":
            input.setMarkedText("leng",selectedRange:NSRange(location:4,length:0),replacementRange:current)
            guard input.hasMarkedText(), input.hintToken == nil, liveChoices() == nil else { replyHandler(false,nil); return }
            input.insertText("冷",replacementRange:current)
            ok = choiceText("维保人员计划更换冷") && !input.hasMarkedText()
        case "choices-visible":
            guard let tail=liveChoices() else { replyHandler(false,nil); return }
            replyHandler(tail.examples == ["却塔","冻水"] && tail.offer.insertion == nil &&
                tail.help.contains("尚未选择") && !tail.help.contains("下一栏"), nil)
            return
        case "choices-arrow-before-break", "choices-expand":
            guard let tail=liveChoices(), !tail.offer.expanded, let token=input.hintToken,
                  operation != "choices-arrow-before-break" || bridge.fixtureSplit else { replyHandler(false,nil); return }
            let pointer = bridge.fixtureSplit && operation == "choices-expand"
            Task { @MainActor in
                let opened: Bool
                if pointer { opened = self.click(tail, .expand) }
                else { opened = await self.key(input,125,"\u{f701}",[.option,.numericPad,.function]) }
                // A mouse-up can replace the badge before AppKit paints the
                // menu. Check this transition once, then observe the new view
                // without sending a second click or accepting an unpainted row.
                replyHandler(opened && input.hintToken == token && tail.superview == nil &&
                             choiceText("维保人员计划更换冷"), nil)
            }
            return
        case "choices-expanded":
            guard let tail=liveChoices() else { replyHandler(false,nil); return }
            replyHandler(tail.offer.expanded && tail.offer.insertion == nil &&
                         tail.offer.alternatives == ["却塔","冻水"] && choiceText("维保人员计划更换冷"), nil)
            return
        case "choices-dismiss":
            guard let tail=liveChoices(), tail.offer.insertion == nil else { replyHandler(false,nil); return }
            if bridge.fixtureSplit { input.cancelOperation(nil) } else { input.insertTab(nil) }
            input.clicked(.expand,in:tail)
            ok = choiceText("维保人员计划更换冷") && input.hintToken == nil && liveChoices() == nil
        case "choices-erase":
            input.deleteBackward(nil)
            ok = choiceText("维保人员计划更换") && input.hintToken == nil
        case "choices-accept":
            guard let tail=liveChoices(), tail.offer.expanded, let root=panel.contentView else { replyHandler(false,nil); return }
            if bridge.fixtureSplit {
                ok = snapshot(root,"choices-split") && click(tail,.row(1)) &&
                    choiceText("维保人员计划更换冷冻水") && input.hintToken == nil
            } else {
                Task { @MainActor in
                    guard await self.key(input,125,"\u{f701}",[.numericPad,.function]), input.fixtureHint == "却塔",
                          choiceText("维保人员计划更换冷"),
                          await self.key(input,125,"\u{f701}",[.numericPad,.function]), input.fixtureHint == "冻水",
                          choiceText("维保人员计划更换冷"), self.snapshot(root,"choices-sheet"),
                          await self.key(input,48,"\t") else { replyHandler(false,nil); return }
                    replyHandler(choiceText("维保人员计划更换冷冻水") && input.hintToken == nil, nil)
                }
                return
            }
        case "choices-undo":
            ok = history.canUndo && replay(input,redo:false,keyboard:true) && history.canRedo &&
                choiceText("维保人员计划更换冷") && input.hintToken == nil
        case "hint-ready":
            let parser = NativeBodyBridge.receipt
            let damaged: [Any] = [true, "malformed offer"]
            replyHandler(panel.isKeyWindow && panel.firstResponder === input && input.canLeave &&
                         parser(true, true).ok && parser(true, false).ok &&
                         parser(damaged, true).ok && parser(damaged, true).hint == nil &&
                         !parser(damaged, false).ok && !parser([false, [:]], true).ok &&
                         !parser([1, [:]], true).ok && !parser(1, true).ok &&
                         input.string.hasSuffix("请先调取") && !history.canUndo, nil)
            return
        case "hint-late":
            insert("消")
            input.setMarkedText("fang", selectedRange: NSRange(location: 4, length: 0), replacementRange: current)
            ok = input.hasMarkedText() && input.hintToken == nil && input.fixtureHint == nil
        case "hint-cancel-late":
            guard input.hasMarkedText(), bridge.fixtureRevision == 1 else { replyHandler(false, nil); return }
            // A stale enabled item must not consume an undo group during composition.
            let before = input.string, marked = input.markedRange()
            guard history.canUndo, let undo = edit.items.first, let action = undo.action,
                  !input.validateMenuItem(undo), NSApp.sendAction(action, to: input, from: undo)
            else { replyHandler(false, nil); return }
            guard input.hasMarkedText(), input.string == before, input.markedRange() == marked,
                  history.canUndo, !history.canRedo else { replyHandler(false, nil); return }
            input.cancelOperation(nil)
            ok = input.canLeave && input.string.hasSuffix("请先调取消") && input.fixtureHint == nil && input.hintToken == nil
        case "hint-start":
            guard history.canUndo else { replyHandler(false, nil); return }
            history.undo()
            ok = input.string.hasSuffix("请先调取") && input.hintToken == nil
        case "hint-commit":
            input.setMarkedText("xiao", selectedRange: NSRange(location: 4, length: 0), replacementRange: current)
            guard input.hasMarkedText(), input.fixtureHint == nil else { replyHandler(false, nil); return }
            input.insertText("消", replacementRange: current)
            ok = !input.hasMarkedText() && input.string.hasSuffix("请先调取消")
        case "hint-visible":
            replyHandler(input.fixtureHint ?? "", nil)
            return
        case "hint-sheet-picture", "hint-split-picture":
            let split = operation == "hint-split-picture"
            guard let content = panel.contentView, split == bridge.fixtureSplit,
                  input.fixtureHint == "运行记录", input.string.hasSuffix("请先调取消防水泵")
            else { replyHandler(false, nil); return }
            ok = snapshot(content, split ? "suggestion-split" : "suggestion-sheet")
        case "hint-escape":
            guard input.fixtureHint == "防水泵运行记录" else { replyHandler(false, nil); return }
            input.cancelOperation(nil)
            ok = input.fixtureHint == nil && input.string.hasSuffix("请先调取消") && bridge.fixtureRevision == 3
        case "hint-next":
            input.insertText("防", replacementRange: current)
            ok = input.string.hasSuffix("请先调取消防")
        case "hint-scroll":
            guard input.fixtureHint == "水泵运行记录", let scroll = input.enclosingScrollView,
                  input.visibleRect.minY > 0 else { replyHandler(false, nil); return }
            let oldY = input.visibleRect.minY
            scroll.contentView.scroll(to: .zero)
            scroll.reflectScrolledClipView(scroll.contentView)
            let cleared = input.visibleRect.minY < oldY && input.hintToken == nil && input.fixtureHint == nil
            input.scrollRangeToVisible(input.selectedRange())
            ok = cleared && input.fixtureHint == nil && input.string.hasSuffix("请先调取消防")
        case "hint-final":
            // Intentionally no breakUndoCoalescing helper here. Acceptance
            // must separate itself from the preceding confirmed text.
            input.insertText("水泵", replacementRange: current)
            ok = input.string.hasSuffix("请先调取消防水泵")
        case "hint-tab":
            guard input.fixtureHint == "运行记录" else { replyHandler(false, nil); return }
            input.insertTab(nil)
            ok = input.string.hasSuffix("请先调取消防水泵运行记录") && input.fixtureHint == nil
        case "hint-undo", "hint-menu-undo":
            ok = history.canUndo && replay(input, redo: false, keyboard: operation == "hint-undo") &&
                 history.canRedo && input.string.hasSuffix("请先调取消防水泵") &&
                 input.hintToken == nil && input.fixtureHint == nil
        case "hint-inactive":
            // A queued action from a previously active text view must be
            // revalidated even if the view is still mounted with a redo group.
            let before = input.string
            find.show.performClick(nil)
            guard let field = find.query.currentEditor() as? NSTextView,
                  panel.firstResponder === field, history.canRedo,
                  let redo = edit.items.last, let action = redo.action,
                  NSApp.target(forAction: action, to: nil, from: redo) as? NativeBodyInput !== input,
                  !input.validateMenuItem(redo), NSApp.sendAction(action, to: input, from: redo),
                  input.string == before, history.canRedo, input.canLeave
            else { replyHandler(false, nil); return }
            field.doCommand(by: #selector(NSResponder.cancelOperation(_:)))
            ok = find.query.isHidden && panel.firstResponder === input && history.canRedo
        case "hint-redo":
            ok = history.canRedo && replay(input, redo: true, keyboard: true) &&
                 history.canUndo && !history.canRedo && input.string.hasSuffix("请先调取消防水泵运行记录") &&
                 input.hintToken == nil && input.fixtureHint == nil
        case "ready":
            ok = !bridge.validateMenuItem(menu.items[0]) && panel.isVisible && panel.firstResponder === input && input.string == original &&
                 input.selectedRange() == selected && input.canLeave && !history.canUndo &&
                 find.query.isHidden && find.query.stringValue.isEmpty && trailing(find.show) && trailing(bridge.fixtureDoneButton)
        case "narrow":
            panel.setContentSize(NSSize(width: panel.contentMinSize.width, height: 325))
            ok = trailing(find.show) && trailing(bridge.fixtureDoneButton) &&
                input.selectedRange() == selected && history.canUndo == false
        case "find-marked":
            let marked = input.markedRange()
            find.show.performClick(nil)
            ok = input.hasMarkedText() && marked == input.markedRange() && panel.firstResponder === input &&
                 find.query.isHidden && bridge.fixtureRevision == 0
        case "find":
            let initial = bridge.fixtureDoneButton.convert(bridge.fixtureDoneButton.bounds, to: panel.contentView)
            guard find.show.keyEquivalent == "f", find.show.keyEquivalentModifierMask == .command,
                  find.previous.keyEquivalent == "g", find.previous.keyEquivalentModifierMask == [.command, .shift],
                  find.next.keyEquivalent == "g", find.next.keyEquivalentModifierMask == .command else {
                replyHandler(nil, "find keys"); return
            }
            find.show.performClick(nil)
            guard let field = find.query.currentEditor() as? NSTextView, panel.firstResponder === field,
                  find.query.stringValue.isEmpty, find.query.bounds.width > 40, !find.query.isHidden else {
                replyHandler(nil, "find focus"); return
            }
            field.setMarkedText("jiu", selectedRange: NSRange(location: 3, length: 0), replacementRange: current)
            guard find.composing else { replyHandler(nil, "query composition"); return }
            find.next.performClick(nil)
            bridge.fixtureDone()
            guard bridge.presented, find.composing, input.selectedRange() == selected, input.isEditable else {
                replyHandler(nil, "query preedit escaped"); return
            }
            field.insertText("𠮷", replacementRange: current)
            find.previous.performClick(nil)
            let found = NSRange(location: 1, length: 2)
            guard input.selectedRange() == found, let content = panel.contentView,
                  trailing(find.done), trailing(bridge.fixtureDoneButton),
                  initial == bridge.fixtureDoneButton.convert(bridge.fixtureDoneButton.bounds, to: content),
                  snapshot(content, content.bounds.width < 390 ? "finding-narrow" : "finding") else {
                replyHandler(nil, "previous scalar or shifted controls"); return
            }
            func setQuery(_ text: String) {
                field.insertText(text, replacementRange: NSRange(location: 0, length: field.string.utf16.count))
            }
            setQuery("无此词")
            find.next.performClick(nil)
            guard input.selectedRange() == found else { replyHandler(nil, "missing changed caret"); return }
            setQuery("旧稿")
            field.doCommand(by: #selector(NSResponder.insertNewline(_:)))
            guard input.selectedRange() == selected else { replyHandler(nil, "return to match"); return }
            field.doCommand(by: #selector(NSResponder.cancelOperation(_:)))
            ok = trailing(find.show) && trailing(bridge.fixtureDoneButton) &&
                 initial == bridge.fixtureDoneButton.convert(bridge.fixtureDoneButton.bounds, to: content) &&
                 input.canLeave && panel.firstResponder === input && find.query.isHidden && input.string == original &&
                 input.selectedRange() == selected && !history.canUndo && bridge.fixtureRevision == 0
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
            ok = trailing(bridge.fixtureDoneButton) && snapshot(content, "committed")
        case "undo":
            guard history.canUndo else { replyHandler(false, nil); return }
            history.undo()
            ok = input.string == original
        case "redo":
            ok = history.canRedo && replay(input, redo: true, keyboard: false) && input.string == committed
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
            ok = !input.isEditable && !find.show.isEnabled && !find.query.isEnabled &&
                 bridge.fixtureBlocked && input.string == old && bridge.presented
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
