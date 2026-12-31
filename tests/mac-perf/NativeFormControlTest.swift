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
        checkSuggestionRules()
        checkMenuPlacement()
        checkMultipleOffers()
        checkRankedOffers()
        checkHintCancellation()
        checkFields()
        checkRejectedComposition()
        checkPointer()
        checkPartialPaint()
        checkChoiceControls()
    }

    static func checkSuggestionRules() {
        let value = "甲𠮷请", caret = NSRange(location: 4, length: 0)
        let edit = FormSuggestion(session: "same", seq: 1, value: value, start: caret.location)
        func reply(_ suffix: Any, _ session: String = "same", seq: Any = 1, start: Any = 4, limit: Int = 80) -> String? {
            edit.reply(["op":"suggest", "session":session, "seq":seq, "start":start, "suffix":suffix], limit: limit)
        }
        precondition(reply("核实。", seq: NSNumber(value: 1.0), limit: 7) == "核实。")
        precondition(reply("核实。", limit: 6) == "" && reply("") == "")
        precondition(reply("核实", "other") == nil && reply("", seq: 0) == nil)
        precondition(reply("核实", seq: true) == nil && reply("核实", seq: 1.5) == nil)
        precondition(reply("核实", start: 3) == nil && reply("核实", start: 5) == nil)
        precondition(reply(123) == nil)
        for bad in ["甲\n乙", "甲\r乙", "甲\u{2029}乙", "\0", "\t", "\u{200b}", "<b>甲</b>", String(repeating: "甲", count: 65)] {
            precondition(reply(bad) == "")
        }
        precondition(reply(String(repeating: "甲", count: 64))?.count == 64)
        precondition(edit.matches(value, selection: caret, focused: true, composing: false))
        precondition(!edit.matches("乙𠮷请", selection: caret, focused: true, composing: false))
        precondition(!edit.matches(value, selection: caret, focused: false, composing: false))
        precondition(!edit.matches(value, selection: caret, focused: true, composing: true))
        for r in [NSRange(location: 3, length: 0), NSRange(location: 4, length: 1)] {
            precondition(!edit.matches(value, selection: r, focused: true, composing: false))
        }
        let rect = NSRect(x: 60, y: 10, width: 0, height: 20)
        let viewport = NSRect(x: 0, y: 0, width: 180, height: 40)
        let size = NSSize(width: 80, height: 18)
        func place(_ inline: Bool, _ host: NSRect, _ caret: NSRect = rect) -> (box: NSRect, strip: Bool)? {
            FormSuggestion.placement(caret: caret, size: size, inline: inline, viewport: viewport, host: host)
        }
        let inline = place(true, viewport)!
        precondition(!inline.strip && inline.box.minX > rect.maxX && viewport.contains(inline.box))
        let host = viewport.insetBy(dx: 0, dy: -30)
        let middle = place(false, host)!
        precondition(middle.strip && middle.box.minY > rect.maxY)
        let edge = place(true, host, rect.offsetBy(dx: 105, dy: 0))!
        precondition(edge.strip && host.contains(edge.box))
        precondition(place(false, viewport) == nil && place(true, host, rect.offsetBy(dx: 0, dy: 60)) == nil)
        print("PASS UTF16 suggestion identity, rejection, focus, IME, caret and geometry")
    }

    static func checkMenuPlacement() {
        // A scrolled editor, with a separate preview to its right.
        let host = NSRect(x: -40, y: -200, width: 960, height: 800)
        let field = NSRect(x: 130, y: 50, width: 380, height: 150)
        let caret = NSRect(x: 490, y: 55, width: 0, height: 18)
        let menu = NSSize(width: 174, height: 130)
        func placed(_ beforeBreak: Bool, in area: NSRect, size: NSSize) -> NSRect {
            FormSuggestion.placement(caret: caret, size: size, inline: false,
                viewport: field, host: area, preferAbove: beforeBreak)!.box
        }
        let before = placed(true, in: host, size: menu)
        precondition(before.maxY < caret.minY && before.maxX == field.maxX && host.contains(before))
        let last = placed(false, in: host, size: menu)
        precondition(last.minY > caret.maxY && last.maxX == field.maxX)
        let top = NSRect(x: 0, y: 45, width: 900, height: 410)
        precondition(placed(true, in: top, size: menu) == last)
        let wide = placed(true, in: host, size: NSSize(width: field.width + 1, height: 50))
        precondition(host.contains(wide) && wide.maxY < caret.minY)
        let inline = FormSuggestion.placement(caret: caret, size: NSSize(width: 16, height: 15),
                                             inline: true, viewport: field, host: host, preferAbove: true)!
        precondition(!inline.strip && field.contains(inline.box))
        print("PASS menu before existing text, scrolled column edges, top fallback and inline priority")
    }

    static func checkMultipleOffers() {
        let edit = FormSuggestion(session: "A", seq: 7, value: "𠮷请", start: 3)
        func parse(_ suffix: String, _ alternatives: Any? = nil, limit: Int = 80, seq: Int = 7) -> FormOffer? {
            var m: [String: Any] = ["op":"suggest", "session":"A", "seq":seq, "start":3, "suffix":suffix]
            if let alternatives { m["alternatives"] = alternatives }
            return edit.offer(m, limit: limit)
        }
        let words = ["核对。", "核实。"]
        let unique = parse("核实。")!
        precondition(unique.insertion == "核实。" && unique.moving(down: true, option: true) == nil)
        precondition(parse("") == .withdrawn && parse("", words, seq: 6) == nil)
        for bad: Any in [[], ["核实。"], ["核实。","核实。"], ["核",""], ["核","核\n实"],
                         ["核", "核\u{202e}"], ["核",1], NSNull(), ["甲","乙","丙","丁","戊","己"],
                         ["核",String(repeating:"甲",count:65)]] {
            precondition(parse("", bad) == .withdrawn)
        }
        precondition(parse("核", ["核实","处理"]) == .withdrawn)
        precondition(parse("\n", words) == .withdrawn)
        precondition(parse("", words, limit: 5) == .withdrawn)
        let shared = parse("核", words, limit: 6)!
        precondition(shared.insertion == "核" && shared.alternatives == words)
        precondition(shared.moving(down: true, option: false) == nil)
        let open = shared.moving(down: true, option: true)!
        precondition(open.expanded && open.insertion == nil)
        precondition(open.help.contains("尚未选择") && open.help.contains("下一栏"))
        let first = open.moving(down: true, option: false)!
        precondition(first.help.contains("Tab 采纳") && !first.help.contains("下一栏"))
        let last = first.moving(down: false, option: false)!
        precondition(first.insertion == "核对。" && last.insertion == "核实。")
        precondition(last.moving(down: true, option: false) == first)
        let ambiguous = parse("", ["甲","乙","丙","丁","戊"])!
        precondition(ambiguous != .withdrawn && ambiguous.insertion == nil)
        let choices = ambiguous.moving(down: true, option: true)!
        precondition(choices.insertion == nil && choices.moving(down: false, option: false)?.insertion == "戊")
        print("PASS legacy, shared, ambiguous, malformed, withdrawal, explicit choice and wrap")
    }

    static func checkRankedOffers() {
        let edit = FormSuggestion(session: "A", seq: 7, value: "𠮷请", start: 3)
        let first = "核实。", other = "及时反馈结果。"
        let packet: [String: Any] = ["session":"A", "seq":7, "start":3, "op":"suggest",
                                     "ranked":true, "suffix":first, "alternatives":[first, other]]
        func parse(_ changes: [String: Any] = [:], limit: Int = 80) -> FormOffer? {
            edit.offer(packet.merging(changes) { _, new in new }, limit: limit)
        }
        let data = try! JSONSerialization.data(withJSONObject: packet)
        let decoded = try! JSONSerialization.jsonObject(with: data) as! [String: Any]
        let ranked = edit.offer(decoded, limit: 3 + other.utf16.count)!
        precondition(ranked.insertion == first && ranked.help.contains(first))
        let list = ranked.moving(down: true, option: true)!
        precondition(list.insertion == nil && list.clickedSuffix(at: 1) == other)
        precondition(list.moving(down: true, option: false)?.insertion == first)
        precondition(list.moving(down: false, option: false)?.insertion == other)
        precondition(parse(["session":"B"]) == nil && parse(["seq":6]) == nil && parse(["start":2]) == nil)
        precondition(parse(limit: 3 + other.utf16.count - 1) == .withdrawn)
        precondition(parse(["suffix":""]) == .withdrawn)
        precondition(parse(["alternatives":[first + "谢谢。", first]]) == .withdrawn)
        var missing = packet
        missing.removeValue(forKey: "ranked")
        precondition(edit.offer(missing, limit: 80) == .withdrawn)
        missing = packet
        missing.removeValue(forKey: "alternatives")
        precondition(edit.offer(missing, limit: 80) == .withdrawn)
        // A malformed flag must fail even when the list would pass legacy validation.
        for bad: Any in [false, 1, 1.0, 0, "true", NSNull()] {
            precondition(parse(["ranked":bad, "alternatives":[first, first + "谢谢。"]]) == .withdrawn)
        }
        let full = String(repeating: "甲", count: 64)
        let five = [full, first, other, "复查", "安排。"]
        precondition(parse(["suffix":full, "alternatives":five])?.insertion == full)
        precondition(parse(["suffix":full, "alternatives":five + ["乙"]]) == .withdrawn)
        precondition(parse(["suffix":full + "乙", "alternatives":[full + "乙", other]]) == .withdrawn)
        precondition(parse(["suffix":"甲\n乙", "alternatives":["甲\n乙", other]]) == .withdrawn)
        for bad: Any in [[], [first], [first, other, other], [first, ""], [first, 1],
                         [first, full + "乙"], [first, "a"], [first, "甲\n乙"], [first, "甲\u{202e}"]] {
            precondition(parse(["alternatives":bad]) == .withdrawn)
        }
        print("PASS ranked JSON, full first, navigation, identity, limits and legacy isolation")
    }

    static func checkPointer() {
        var press = FormTailPointer()
        let box = NSRect(x: 100, y: 60, width: 170, height: 68)
        let moved = box.offsetBy(dx: 1, dy: 0)
        let offer = FormOffer(prefix: "核", alternatives: ["核对。","核实。"])
        precondition(offer.clickedSuffix(at: 0) == nil)
        press.begin(.expand, screen: box)
        precondition(press.end(.expand, screen: box) == .expand)
        precondition(press.end(.expand, screen: box) == nil)
        press.begin(.expand, screen: box)
        press.drag(nil, screen: box)
        precondition(press.end(.expand, screen: box) == nil)
        let list = offer.moving(down: true, option: true)!.moving(down: false, option: false)!
        precondition(list.insertion == "核实。" && list.clickedSuffix(at: 0) == "核对。")
        precondition(list.clickedSuffix(at: -1) == nil && list.clickedSuffix(at: 2) == nil)
        press.begin(.row(0), screen: box)
        press.drag(.row(0), screen: box)
        precondition(press.end(.row(0), screen: box) == .row(0))
        precondition(press.end(.row(0), screen: box) == nil)
        press.begin(.row(0), screen: box)
        precondition(press.end(.row(1), screen: box) == nil)
        press.begin(.row(0), screen: box)
        press.drag(.row(1), screen: box)
        press.drag(.row(0), screen: box)
        precondition(press.end(.row(0), screen: box) == nil)
        press.begin(.row(0), screen: box)
        precondition(press.end(.row(0), screen: moved) == nil)
        press.begin(.row(0), screen: box)
        press.drag(.row(0), screen: moved)
        precondition(press.end(.row(0), screen: box) == nil)
        press.begin(.nextPage, screen: box)
        press.drag(.row(0), screen: box)
        precondition(press.end(.nextPage, screen: box) == nil)
        print("PASS pointer: expand, clicked row vs keyboard selection, single release, drag out/back, adjacent row, moved window")
    }

    static func checkPartialPaint() {
        var view = FormTailLayout()
        let bounds = NSRect(x: 0, y: 0, width: 200, height: 90)
        view.draw(NSRect(x: 0, y: 0, width: 200, height: 40), bounds)
        view.draw(NSRect(x: 0, y: 50, width: 200, height: 40), bounds)
        precondition(!view.painted)
        view.draw(NSRect(x: 0, y: 39, width: 30, height: 13), bounds)
        view.draw(NSRect(x: 31, y: 40, width: 169, height: 10), bounds)
        precondition(!view.painted)
        view.draw(NSRect(x: 30, y: 40, width: 1, height: 10), bounds)
        precondition(view.painted)
        print("PASS partial drawing requires complete coverage")
    }

    // Approved guest only. Paint the real NSView offscreen and use the actual
    // text system and UndoManager, without activating a window or an IME.
    @available(macOS 14.0, *)
    static func checkChoiceControls() {
        func drawView(_ view: FormTail) -> FormTail {
            view.strip = true
            view.setFrameSize(NSSize(width: view.measured.width + 12, height: view.measured.height + 6))
            precondition(!view.painted && view.optionForArrow(125, flags: .option) == nil)
            let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(view.bounds.width),
                pixelsHigh: Int(view.bounds.height), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true,
                isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
            NSGraphicsContext.saveGraphicsState()
            defer { NSGraphicsContext.restoreGraphicsState() }
            NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)!
            view.draw(view.bounds)
            precondition(view.painted && view.hitTest(.zero) == nil)
            return view
        }
        func paint(_ offer: FormOffer, width: CGFloat = .greatestFiniteMagnitude) -> FormTail {
            drawView(FormTail(offer, font: .systemFont(ofSize: 15), maxWidth: width))
        }
        // Generated options may extend the five existing local actions.
        // They never change a visible Tab target or reorder an open list.
        let existing = ["核查范围","核查情况","核查明细","核查过程","核查措施"]
        let local = FormOffer(prefix: "核查范围", alternatives: existing)
        let direct = FormOffer.withdrawn.appendingPrediction(["整理","联系"])!
        precondition(direct.insertion == "整理" && paint(direct).showsGeneratedWord)
        do {
            // The collapsed model badge can preview alternatives, never insert them.
            let draft = FormOffer.withdrawn.appendingPrediction(["验收", "设施", "设备", "验收资料"])!
            let model = paint(draft, width: 460)
            precondition(model.examples == ["设施", "设备"] && model.showsGeneratedWord)
            precondition(model.help.contains("按 Tab 采纳") && !model.help.contains("Tab 前往下一栏"))
            precondition(model.offer.insertion == "验收" && model.offer.clickedSuffix(at: 1) == nil)
            let mark = NSPoint(x: model.measured.width - 3, y: model.measured.height / 2)
            precondition(model.target(at: mark) == .expand && model.target(at: NSPoint(x: 3, y: mark.y)) == nil)
            let menu = model.optionForArrow(125, flags: .option)!
            precondition(menu.insertion == nil && menu.clickedSuffix(at: 2) == "设备")
            precondition(paint(menu).examples.isEmpty && menu.appendingPrediction(["其他"]) == nil)
            precondition(paint(direct).examples == ["联系"])
            precondition(paint(draft, width: 108).examples.isEmpty)
            let compact = FormTail.fitted(draft, font: .systemFont(ofSize: 15), maxWidth: 460) { candidate in
                candidate.examples.isEmpty ? NSRect(origin: .zero, size: candidate.measured) : nil
            }
            precondition(compact?.0.offer == draft && compact?.0.examples.isEmpty == true)
        }
        let mixed = local.appendingPrediction(["核查范围","后续安排","登记表","情况说明"])!
        let more = mixed.appendingPrediction(["后续安排","登记表","情况说明","后续安排如下"])!
        precondition(more.alternatives.count == 9 && more.alternatives.starts(with: existing))
        precondition(more.insertion == local.insertion && !more.generated.contains("核查范围"))
        precondition(!paint(local).showsGeneratedWord && paint(more, width: 290).showsGeneratedWord)
        do {
            // A locally listed word can also be the model's top prediction.
            // It should not be lost when the model's duplicate is removed.
            let names = ["箱", "室", "系统", "设备", "专业人员"]
            let base = FormOffer(prefix: "箱", alternatives: names)
            let first = base.appendingPrediction(["系统", "设备", "中心"])!
            let result = first.appendingPrediction(["系统", "设备", "中心", "系统中"])!
            let full = paint(result, width: 460)
            precondition(full.examples == ["中心", "系统"] && full.help.contains("系统"))
            precondition(paint(first, width: 460).examples == full.examples)
            precondition(result.insertion == "箱" && result.alternatives == names + ["中心", "系统中"])
            precondition(result.generated == ["中心", "系统中"] && result.annotated("系统") == "系统")
            precondition(paint(result, width: 116).examples.isEmpty)
            let compact = first.predictionPreview { $0 == "中心 · AI、系统 ⌥↓" }
            precondition(compact?.examples == ["中心", "系统"])
            precondition(result.predictionPreview { $0 == compact?.label }?.examples == compact?.examples)
            precondition(first.predictionPreview { _ in false } == nil)
            precondition(first.insertion == "箱" && first.annotated("系统") == "系统")
            // A sole agreement follows the model order in the collapsed
            // preview only. The local choice is still local, even on a late update.
            let shared = base.appendingPrediction(["系统","中心"])!
            precondition(shared.predictionPreview { _ in true }?.examples == ["系统","中心"])
            precondition(shared.insertion == "箱" && shared.alternatives == names + ["中心"])
            precondition(shared.generated == ["中心"] && shared.annotated("系统") == "系统")
            let received = shared.appendingPrediction(["系统","中心","系统中"])!
            precondition(received.predictionPreview { _ in true }?.examples == ["系统","中心"])
            let reversedOrder = base.appendingPrediction(["中心","系统"])!
            precondition(reversedOrder.predictionPreview { _ in true }?.examples == ["中心","系统"])
            precondition(reversedOrder.insertion == shared.insertion)
            let disagree = base.appendingPrediction(["单位", "主管"])!
            precondition(disagree.predictionPreview { !$0.hasPrefix("另选") } == nil)
            let open = result.moving(down: true, option: true)!
            precondition(open.insertion == nil && open.clickedSuffix(at: 2) == "系统")
            precondition(open.appendingPrediction(["迟到"]) == nil)
            let late = base.appendingPrediction(["治理", "情况"])!
            let done = late.appendingPrediction(["治理", "情况", "系统", "登记"])!
            precondition(paint(done, width: 460).examples == ["治理", "情况"])
            let none = FormOffer(prefix: "", alternatives: ["登记","核实"], previewChoices: true)
            let neutral = none.appendingPrediction(["核实","转交","分发"])!
            precondition(neutral.insertion == nil && paint(neutral, width: 460).examples.isEmpty)
        }
        let browsing = mixed.moving(down:true, option:true)!
        precondition(browsing.appendingPrediction(["后续安排如下"]) == nil)
        precondition(browsing.insertion == nil && browsing.clickedSuffix(at:5) == "后续安排")
        checkPagedOffers(drawView)
        let long = "请于约定时间前完成现场复核，并将问题清单和后续处理安排一并反馈。"
        let width: CGFloat = 236
        let one = paint(FormOffer(prefix: long), width: width)
        precondition(!one.canDrawInline && one.measured.width <= width && one.offer.insertion == long)
        let prefix = paint(FormOffer(prefix: long, alternatives: [long + "甲", long + "乙"]), width: width)
        precondition(!prefix.canDrawInline && prefix.measured.width <= width)
        precondition(prefix.target(at: NSPoint(x: 9, y: 10)) == nil)
        let prompt = paint(FormOffer(prefix: "", alternatives: [long, "另行处理。"]), width: width)
        let wrapped = paint(prompt.optionForArrow(125, flags: .option)!, width: width)
        precondition(wrapped.measured.width <= width && wrapped.offer.insertion == nil)
        let frame = NSRect(x: 0, y: 0, width: width + 12, height: 440)
        let caret = NSRect(x: 215, y: 66, width: 0, height: 20)
        for tail in [one, prefix, wrapped] {
            let placement = FormSuggestion.placement(caret: caret, size: tail.measured,
                inline: tail.canDrawInline, viewport: frame, host: frame)
            precondition(placement?.strip == true && frame.contains(placement!.box))
        }
        // A continuation line must point to its original option, with no
        // artificial line break in the inserted suffix or selection help.
        var parts: [FormTailPointer.Target] = []
        var previous: FormTailPointer.Target?
        for y in 0..<Int(wrapped.bounds.height) {
            let hit = wrapped.target(at: NSPoint(x: 9, y: CGFloat(y)))
            if let hit, hit != previous { parts.append(hit) }
            previous = hit
        }
        precondition(parts.count >= 3 && parts.dropLast().allSatisfy { $0 == .row(0) } && parts.last == .row(1))
        guard case .row(let secondLine) = parts[1] else { preconditionFailure("missing wrapped target") }
        precondition(wrapped.offer.clickedSuffix(at: secondLine) == long)
        let highlight = paint(wrapped.optionForArrow(125, flags: [])!, width: width)
        precondition(highlight.offer.insertion == long && highlight.offer.help.contains(long))
        precondition(highlight.measured == wrapped.measured)

        let suggestion = FormSuggestion(session: "A", seq: 1, value: "请", start: 1)
        let message: [String:Any] = ["op":"suggest","session":"A","seq":1,"start":1,
                                    "suffix":"","alternatives":["核对。","核实。"]]
        let compact = paint(suggestion.offer(message, limit: 4)!)
        precondition(compact.examples.isEmpty)
        let trial = suggestion.offer(message.merging(["previewChoices":true]) { _, new in new }, limit: 4)!
        let peek = paint(trial, width: 260)
        precondition(peek.measured.width <= 260 && peek.examples == ["核对。","核实。"])
        precondition(peek.help.contains("核对。") && peek.help.contains("尚未选择"))
        precondition(peek.offer.insertion == nil && peek.offer.clickedSuffix(at: 0) == nil)
        precondition(peek.target(at: NSPoint(x: 12, y: peek.bounds.midY)) == .expand)
        let expanded = paint(peek.optionForArrow(125, flags: .option)!, width: 260)
        precondition(expanded.examples.isEmpty && expanded.offer.insertion == nil)
        precondition(expanded.optionForArrow(125, flags: [])?.insertion == "核对。")
        let narrow = paint(FormOffer(prefix: "", alternatives: [long,"核实。"], previewChoices: true), width: 112)
        precondition(narrow.examples.isEmpty && narrow.measured.width <= 112 && narrow.offer.insertion == nil)
        let fake = message.merging(["previewChoices":1]) { _, new in new }
        precondition(suggestion.offer(fake, limit: 4)?.previewChoices == false)
        let rankedTrial = message.merging(["previewChoices":true, "ranked":true, "suffix":"核对。"]) { _, new in new }
        precondition(suggestion.offer(rankedTrial, limit: 4)?.previewChoices == false)
        precondition(compact.optionForArrow(125, flags: []) == nil)
        precondition(compact.optionForArrow(125, flags: [.option,.control]) == nil)
        let list = paint(compact.optionForArrow(125, flags: [.option,.function,.numericPad])!)
        precondition(list.offer.insertion == nil && list.measured.height > compact.measured.height)
        for key: UInt16 in [36, 49, 76] { precondition(list.optionForArrow(key, flags: []) == nil) }
        precondition(list.optionForArrow(126, flags: .shift) == nil)
        let chosen = paint(list.optionForArrow(126, flags: [])!)
        precondition(chosen.offer.insertion == "核实。" && chosen.offer.help.contains("核实。"))
        let ranked = paint(suggestion.offer(message.merging(["ranked":true, "suffix":"核实。",
            "alternatives":["核实。","反馈"]]) { _, new in new }, limit: 4)!)
        let menu = paint(ranked.optionForArrow(125, flags: .option)!)
        precondition(ranked.offer.insertion == "核实。" && menu.offer.insertion == nil)
        precondition(menu.optionForArrow(126, flags: [])?.insertion == "反馈")
        // Construct events only. No event posting, keyboard monitor or window.
        func tab(repeating: Bool) -> NSEvent {
            NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [], timestamp: 0,
                windowNumber: 0, context: nil, characters: "\t", charactersIgnoringModifiers: "\t",
                isARepeat: repeating, keyCode: 48)!
        }
        let held = tab(repeating: true), fresh = tab(repeating: false)
        for offer in [ranked.offer, chosen.offer] {
            precondition(offer.ignoresTabRepeat(held) && !offer.ignoresTabRepeat(fresh))
        }
        precondition(!menu.offer.ignoresTabRepeat(held) && !compact.offer.ignoresTabRepeat(held))
        let single = paint(FormOffer(prefix: "核对。"))
        precondition(single.target(at: NSPoint(x: 9, y: single.bounds.midY)) == nil)
        let shared = paint(FormOffer(prefix: "核", alternatives: ["核对。","核实。"]))
        precondition(!shared.acceptsFirstResponder && !shared.mouseDownCanMoveWindow)
        precondition(shared.target(at: NSPoint(x: 9, y: shared.bounds.midY)) == nil)
        precondition(shared.target(at: NSPoint(x: shared.bounds.maxX - 12, y: shared.bounds.midY)) == .expand)
        let height = chosen.measured.height / 3
        let first = NSPoint(x: 10, y: 3 + 1.5 * height)
        let second = NSPoint(x: 10, y: 3 + 2.5 * height)
        precondition(menu.target(at: second) == .row(1) && menu.offer.clickedSuffix(at: 1) == "反馈")
        precondition(chosen.target(at: first) == .row(0) && chosen.target(at: second) == .row(1))
        precondition(chosen.target(at: NSPoint(x: 10, y: 3 + height / 2)) == nil)
        precondition(chosen.target(at: NSPoint(x: 10, y: 3 + 2 * height)) == nil)
        precondition(chosen.target(at: NSPoint(x: chosen.bounds.maxX - 10, y: first.y)) == nil)
        let host = NSView(frame: NSRect(x: 0, y: 0, width: 550, height: 420))
        chosen.setFrameOrigin(NSPoint(x: 15, y: 40))
        host.addSubview(chosen)
        precondition(chosen.hitTest(chosen.convert(first, to: host)) === chosen)
        precondition(chosen.hitTest(chosen.convert(.zero as NSPoint, to: host)) == nil)
        for kind in ["text","multiline"] {
            var values: [String] = []
            let control = NativeFormControl(kind: kind, label: "示例", value: "请", limit: 4,
                start: 1, length: 0) { action, value, _ in
                    if action == "change" { values.append(value) }
                }!
            let field = (control.subviews.first as! NSScrollView).documentView as! NSTextView
            control.trackSuggestion(session: "A", seq: 1)
            control.suggest(message)
            precondition(field.string == "请" && values.isEmpty && !field.undoManager!.canUndo)
            FormSuggestion.insertAsOneEdit(chosen.offer.insertion!, into: field)
            precondition(field.string == "请核实。" && values == ["请核实。"])
            field.undoManager!.undo()
            precondition(field.string == "请" && !field.undoManager!.canUndo && values.last == "请")
            field.undoManager!.redo()
            precondition(field.string == "请核实。" && values.last == "请核实。")
            control.retire()

            let click = NativeFormControl(kind: kind, label: "示例", value: "请", limit: 4,
                start: 1, length: 0) { _,_,_ in }!
            let target = (click.subviews.first as! NSScrollView).documentView as! NSTextView
            guard case .row(let row) = chosen.target(at: first) else { preconditionFailure("missing first choice") }
            FormSuggestion.insertAsOneEdit(chosen.offer.clickedSuffix(at: row)!, into: target)
            precondition(click.currentValue == "请核对。")
            target.undoManager!.undo()
            precondition(click.currentValue == "请" && !target.undoManager!.canUndo)
            for text in [ranked.offer.insertion!, menu.offer.clickedSuffix(at: 1)!] {
                FormSuggestion.insertAsOneEdit(text, into: target)
                precondition(click.currentValue == "请" + text)
                target.undoManager!.undo()
                precondition(click.currentValue == "请" && !target.undoManager!.canUndo)
            }
            click.retire()
        }
        print("PASS AppKit candidate drawing, keyboard boundaries, single and multiline one-step undo")
    }

    @available(macOS 14.0, *)
    static func checkPagedOffers(_ paint: (FormTail) -> FormTail) {
        let lead = "，请核对上述情况。另请安排专人到场检查并说明进展，确认后请及时书面回复。"
        let words = ["甲","乙","丙","丁"].map { lead + "经办人" + $0 + "将另行联系。" } + ["。请反馈。"]
        let request = FormSuggestion(session: "B", seq: 3, value: "请示", start: 2)
        let offer = request.offer(["session":"B", "seq":3, "start":2, "ranked":true,
                                   "suffix":words[0], "alternatives":words], limit: 100)!
        let area = NSRect(x: 0, y: 0, width: 248, height: 440)
        let caret = NSRect(x: 211, y: 210, width: 0, height: 20)
        let font = NSFont.systemFont(ofSize: 15)
        func place(_ view: FormTail) -> NSRect? {
            FormSuggestion.placement(caret: caret, size: view.measured, inline: view.canDrawInline,
                                     viewport: area, host: area)?.box
        }
        func fitted(_ value: FormOffer) -> FormTail {
            let (view, box) = FormTail.fitted(value, font: font, maxWidth: 236, placement: place)!
            precondition(area.contains(box))
            return paint(view)
        }
        let gray = fitted(offer)
        precondition(!gray.paged && gray.offer.insertion == words[0])
        precondition((0..<Int(gray.bounds.height)).contains { y in
            (0..<Int(gray.bounds.width)).contains { x in
                gray.target(at: NSPoint(x: x, y: y)) == .expand
            }
        })
        // A badge or menu that cannot fit must not erase a visible default
        // or silently turn the first ambiguous option into one.
        func grayOnly(_ view: FormTail) -> NSRect? {
            view.offer.alternatives.isEmpty ? place(view) : nil
        }
        let bare = FormTail.fitted(offer, font: font, maxWidth: 236, placement: grayOnly)!
        precondition(bare.0.offer.insertion == words[0] && bare.0.offer.alternatives.isEmpty)
        let ambiguous = FormOffer(prefix: "", alternatives: words)
        precondition(FormTail.fitted(ambiguous, font: font, maxWidth: 236, placement: grayOnly) == nil)
        let open = gray.optionForArrow(125, flags: .option)!
        precondition(place(FormTail(open, font: font, maxWidth: 236)) == nil)
        let first = fitted(open)
        precondition(first.paged && first.offer.insertion == nil && first.help.contains(words[0]))
        precondition(first.optionForArrow(125, flags: [])?.insertion == words[0])
        precondition(first.optionForArrow(126, flags: [])?.insertion == words.last)
        let button = NSPoint(x: 12, y: 15)
        precondition(first.target(at: button) == .nextPage)
        var page = first
        for n in 1...words.count {
            page = fitted(page.offer.nextPage()!)
            let i = n % words.count
            precondition(page.paged && page.measured == first.measured)
            precondition(page.offer.insertion == words[i] && page.help.contains(words[i]))
            precondition(page.target(at: button) == .nextPage)
            let hits = (0..<Int(page.bounds.height)).compactMap {
                page.target(at: NSPoint(x: 12, y: CGFloat($0)))
            }
            precondition(hits.contains(.row(i)) && hits.allSatisfy { $0 == .nextPage || $0 == .row(i) })
            precondition(page.offer.clickedSuffix(at: i) == words[i])
        }
        precondition(FormTail.fitted(open, font: font, maxWidth: 236, placement: { _ in nil }) == nil)
        let short = FormOffer(prefix: "", alternatives: ["甲","乙"]).moving(down: true, option: true)!
        precondition(!fitted(short).paged)
        print("PASS narrow paged choices, punctuation, complete preview, pointer and keyboard")
    }

    @available(macOS 14.0, *)
    static func checkHintCancellation() {
        var cancelled: [Int] = [], actions: [String] = []
        func make() -> (NativeFormControl, NSTextView) {
            let control = NativeFormControl(kind: "multiline", label: "正文", value: "请核对", limit: 80,
                                            start: 3, length: 0) { action, _, _ in actions.append(action) }!
            control.setHintCancellation { session, seq in
                precondition(session == "A")
                cancelled.append(seq)
            }
            return (control, (control.subviews.first as! NSScrollView).documentView as! NSTextView)
        }
        let (body, text) = make()
        let late: [String: Any] = ["session":"A", "seq":1, "start":3, "suffix":"现场情况。"]
        body.trackSuggestion(session: "A", seq: 1)
        text.setMarkedText("he", selectedRange: NSRange(location: 2, length: 0),
                           replacementRange: NSRange(location: NSNotFound, length: 0))
        body.suggest(late)
        text.cancelOperation(nil)
        body.suggest(late)
        body.clearSuggestion()
        precondition(cancelled == [1] && actions.isEmpty && text.string == "请核对")
        body.trackSuggestion(session: "A", seq: 2)
        body.suggest(late.merging(["suffix":""]) { _, new in new })
        text.setSelectedRange(NSRange(location: 1, length: 0))
        text.setSelectedRange(NSRange(location: 3, length: 0))
        precondition(cancelled == [1, 2])
        body.trackSuggestion(session: "A", seq: 3)
        body.suggest(["session":"A", "seq":3, "start":3, "suffix":""])
        body.clearSuggestion()
        precondition(cancelled == [1, 2]) // No echo of a page withdrawal.
        body.trackSuggestion(session: "A", seq: 4)
        text.cancelOperation(nil)
        body.retire()
        precondition(cancelled == [1, 2, 4] && actions == ["cancel"])
        let (next, _) = make()
        next.trackSuggestion(session: "A", seq: 5)
        next.retire()
        next.clearSuggestion()
        precondition(cancelled == [1, 2, 4, 5] && actions == ["cancel"])
        print("PASS marked text, late and repeated withdrawal, caret, Escape and retirement")
    }

    @available(macOS 14.0, *)
    static func checkRejectedComposition() {
        let implicit = NSRange(location: NSNotFound, length: 0)
        for kind in ["text", "multiline"] {
            for path in ["commit", "escape", "same", "limit", "pageLost"] {
                var sent: [String] = [], recovered: [String] = []
                let field = NativeFormControl(kind: kind, label: "合成字段", value: "𠮷旧稿", limit: 5,
                                              start: 4, length: 0) { _, value, _ in sent.append(value) }!
                let text = (field.subviews.first as! NSScrollView).documentView as! NSTextView
                text.insertText("甲", replacementRange: implicit)
                text.setSelectedRange(NSRange(location: 2, length: 2))
                text.setMarkedText("zhong", selectedRange: NSRange(location: 5, length: 0), replacementRange: implicit)
                precondition(field.isComposing && sent == ["𠮷旧稿甲"])
                // Reject the first write while the second is still marked.
                field.finishRejectedInput { value in
                    precondition(!field.isComposing)
                    recovered.append(value)
                    field.retire()
                }
                text.insertTab(nil)
                precondition(recovered.isEmpty && field.isComposing)
                switch path {
                case "escape": text.cancelOperation(nil)
                case "same": text.insertText("旧稿", replacementRange: implicit)
                case "limit": text.insertText("超上限", replacementRange: implicit)
                case "pageLost": field.retire(); text.cancelOperation(nil)
                default: text.insertText("中国", replacementRange: implicit)
                }
                RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.01))
                precondition(sent == ["𠮷旧稿甲"] && !field.isComposing)
                let expected = path == "commit" ? "𠮷中国甲" : "𠮷旧稿甲"
                precondition(recovered == (path == "pageLost" ? [] : [expected]))
            }
        }
        print("PASS rejected edit during IME: local recovery once, cancel, length guard and page loss")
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
        // A translucent AppKit menu must not expose text or selection in the
        // live web field underneath. Check the backing before subviews draw.
        func checkBacking(_ view: NativeFormControl) {
            let width = Int(view.bounds.width), height = Int(view.bounds.height)
            let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: height,
                bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
            NSGraphicsContext.saveGraphicsState()
            defer { NSGraphicsContext.restoreGraphicsState() }
            let graphics = NSGraphicsContext(bitmapImageRep: bitmap)!
            NSGraphicsContext.current = graphics
            for name in [NSAppearance.Name.aqua, .darkAqua] {
                graphics.cgContext.clear(view.bounds)
                NSAppearance(named: name)!.performAsCurrentDrawingAppearance { view.draw(view.bounds) }
                for x in [0, width / 2, width - 1] {
                    precondition(bitmap.colorAt(x: x, y: height / 2)?.alphaComponent == 1)
                }
            }
        }
        checkBacking(level)
        checkBacking(make("date", "2024-02-29")!)
        checkBacking(make("date", "")!)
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
        var reports: [Bool] = []
        weak var observed: NativeFormControl?
        let tail = NativeFormControl(kind: "multiline", label: "正文", value: "测试", limit: 40,
                                     start: 2, length: 0) { action, _, _ in
            if action == "change" { reports.append(observed?.reportingShortCommit == true) }
        }!
        observed = tail
        let area = input(tail)
        func commit(_ result: String) {
            area.setMarkedText("test", selectedRange: NSRange(location: 4, length: 0), replacementRange: implicit)
            precondition(tail.isComposing && !tail.reportingShortCommit)
            area.insertText(result, replacementRange: implicit)
            precondition(!tail.reportingShortCommit)
        }
        commit("设备")
        precondition(reports == [true] && area.string == "测试设备")
        area.insertText("台", replacementRange: implicit)
        precondition(reports.last == false)
        commit("账目表")
        precondition(reports.last == false)
        area.setSelectedRange(NSRange(location: 0, length: 2))
        commit("实际")
        precondition(reports.last == false && area.string == "实际设备台账目表")
        precondition(reports.filter { $0 }.count == 1)
        tail.retire()
        let single = make("text", "收文单位")!
        input(single).insertNewline(nil)
        precondition(events.last?.0 == "done")
        single.retire()
        let lines = make("multiline", "")!
        input(lines).insertText(NSAttributedString(string: "甲\r\n乙"), replacementRange: implicit)
        input(lines).cancelOperation(nil)
        precondition(events.last?.0 == "cancel" && events.last?.1 == "甲\n乙")
        lines.retire()
        events.removeAll()
        // Do not yield to a new event or force a coalescing break here. In a
        // busy editor these inputs can share the same automatic undo group.
        for following in ["", "。"] {
            let rapid = make("multiline", "请调取", 40, 3)!
            let editor = input(rapid)
            let undo = editor.undoManager!
            editor.insertText("消防水泵", replacementRange: implicit)
            FormSuggestion.insertAsOneEdit("运行记录", into: editor)
            if !following.isEmpty { editor.insertText(following, replacementRange: implicit) }
            precondition(rapid.currentValue == "请调取消防水泵运行记录" + following)
            if !following.isEmpty {
                undo.undo()
                precondition(rapid.currentValue == "请调取消防水泵运行记录")
            }
            undo.undo()
            precondition(rapid.currentValue == "请调取消防水泵" && events.last?.1 == rapid.currentValue)
            precondition(undo.canUndo && undo.canRedo)
            undo.redo()
            precondition(rapid.currentValue == "请调取消防水泵运行记录" && events.last?.1 == rapid.currentValue)
            rapid.retire()
            events.removeAll()
        }
        let letter = make("multiline", "请", 20, 1)!
        let field = input(letter)
        let message: [String:Any] = ["op":"suggest","session":"A","seq":1,"start":1,"suffix":"核实。"]
        letter.trackSuggestion(session: "A", seq: 1)
        letter.suggest(message)
        precondition(events.isEmpty && field.string == "请" && !field.undoManager!.canUndo)
        field.setMarkedText("he", selectedRange: NSRange(location: 2, length: 0), replacementRange: implicit)
        letter.suggest(message)
        field.insertTab(nil)
        FormSuggestion.insertAsOneEdit("误写", into: field)
        precondition(letter.isComposing && events.isEmpty)
        field.cancelOperation(nil)
        precondition(!letter.isComposing && letter.currentValue == "请" && events.isEmpty)
        // No window means no visible suggestion. Exercise the same native
        // insertion transaction directly, then verify fallback navigation.
        FormSuggestion.insertAsOneEdit("核实。", into: field)
        precondition(events.count == 1 && events.last?.1 == "请核实。")
        field.undoManager!.undo()
        precondition(field.string == "请" && events.last?.1 == "请")
        field.undoManager!.redo()
        precondition(field.string == "请核实。" && events.last?.1 == field.string)
        field.setSelectedRange(NSRange(location: 0, length: 1))
        FormSuggestion.insertAsOneEdit("误写", into: field)
        precondition(field.string == "请核实。")
        letter.suggest(message)
        field.insertTab(nil)
        precondition(events.last?.0 == "next" && events.last?.1 == "请核实。")
        letter.retire()
        let count = events.count
        letter.suggest(message)
        precondition(events.count == count)
        print("PASS native form controls: selection, IME, undo, navigation, date and level")
    }
}
