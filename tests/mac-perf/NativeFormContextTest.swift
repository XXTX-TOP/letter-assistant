import Foundation

// Pure Swift regression. No windows, live documents, model, or preferences.
@main struct NativeFormContextTest {
    static func main() {
        let id = UUID().uuidString
        let first = ["位", "位资质", "位进场手续", "位负责人", "位名单"]
        let next = ["位", "位负责人", "位资质", "位进场手续", "位名单"]
        let rest = ["资质", "进场手续", "负责人", "名单"]
        var failures = 0
        func check(_ name: String, _ ok: Bool) {
            if !ok { failures += 1 }
            print(ok ? "PASS" : "FAIL", name)
        }
        func edit(_ s: String, _ n: Int, _ token: String = id) -> FormSuggestion {
            FormSuggestion(session: token, seq: n, value: s, start: s.utf16.count)
        }
        func select(_ left: String, _ options: [String] = first, _ row: Int = 3) -> FormChoiceHistory {
            var h = FormChoiceHistory()
            let raw = FormOffer(prefix: options[0], alternatives: options)
            let menu = raw.moving(down: true, option: true)!
            h.stage(menu, row: row, before: edit(left, 1), after: edit(left + options[row], 2))
            return h
        }
        let left = "照明改造。请协调施工单", previous = left + "位负责人。"
        let raw = FormOffer(prefix: "位", alternatives: next)
        let continuation = FormOffer(prefix: rest[0], alternatives: rest)
        var h = select(left)
        let same = h.order(raw, for: edit(previous + left, 3))
        check("same context, reordered set", same.alternatives.first == "位负责人" && same.sourceAlternatives == next)
        check("no implicit choice", same.insertion == "位" && same.moving(down:true,option:true)?.insertion == nil)
        check("topic switch", h.order(raw, for: edit(previous + "管网检修。请协调施工单", 4)) == raw)
        check("verb switch", h.order(raw, for: edit(previous + "照明改造。请联系施工单", 5)) == raw)
        check("replacement", h.order(raw, for: edit("照明改造。请联系施工单", 6)) == raw)
        check("single character", h.order(raw, for: edit("单", 7)) == raw)
        let longer = h.order(continuation, for: edit(previous + left + "位", 8))
        check("continued selection", longer.alternatives.first == "负责人" && longer.insertion == "资质")
        check("continued topic switch", h.order(continuation, for: edit(previous + "管网检修。请协调施工单位", 9)) == continuation)
        let changed = FormOffer(prefix: "资质", alternatives: ["资质","负责人","名单"])
        check("different list", h.order(changed, for: edit(previous + left + "位", 10)) == changed)
        check("other field", h.order(raw, for: edit(previous + left, 11, UUID().uuidString)) == raw)
        h.reset()
        check("undo", h.order(raw, for: edit(previous + left, 12)) == raw)
        let clause = "请提交实测记", group = ["录","录表","录原件"]
        var more = select(clause, group, 2)
        let second = FormOffer(prefix: "录", alternatives: group)
        check("repeat clause", more.order(second, for: edit(clause + "录原件。"+clause, 3)).alternatives.first == group[2])
        check("new action", more.order(second, for: edit(clause + "录原件。请调取实测记", 4)) == second)
        check("stale position", more.order(second, for: edit("计划变更。"+clause, 5)) == second)
        let text = previous + left
        let cursor = FormSuggestion(session:id, seq:3, value:text+"\n管网检修", start:text.utf16.count)
        var active = select(left)
        check("ignore right context", active.order(raw, for:cursor).alternatives.first == "位负责人")
        active.editing(from:previous.utf16.count)
        check("edits after choice", active.order(raw, for:edit(text,4)).alternatives.first == "位负责人")
        active.editing(from:0)
        check("earlier edit invalidates positions", active.order(raw, for:edit(text,5)) == raw)
        var pending = select(left)
        pending.editing(from:left.utf16.count)
        check("discard pending on deletion", pending.order(raw, for:edit(text,3)) == raw)
        let prompt = "请提交维修", terms = ["记录","记录表","记录原件"]
        var long = select(prompt, terms, 2)
        let options = FormOffer(prefix:"表", alternatives:["表","原件"])
        let phrase = prompt + "记录原件。"
        check("two-character continuation", long.order(options,for:edit(phrase+prompt+"记录",3)).alternatives.first == "原件")
        check("other head", long.order(options,for:edit(phrase+prompt+"资料",4)) == options)
        // Shared transitions may follow a different subject or occupy a
        // separate line. Check both the original and the shorter menu.
        for divider in ["，", "\n", "。"] {
            let transition = "开工前" + divider + "请核对施工单"
            let local = "修缮外墙。" + transition
            let peer = "改造水泵。" + transition
            let prior = local + "位负责人。"
            let initial = select(local)
            func shown(_ text: String, _ menu: FormOffer) -> FormOffer {
                var copy = initial
                return copy.order(menu, for: edit(prior + text, 3))
            }
            let tag = divider.debugDescription
            check("same project " + tag, shown(local, raw).alternatives.first == "位负责人")
            check("same continuation " + tag, shown(local + "位", continuation).alternatives.first == "负责人")
            check("new project " + tag, shown(peer, raw) == raw)
            check("new continuation " + tag, shown(peer + "位", continuation) == continuation)
        }
        if failures > 0 { exit(1) }
    }
}
