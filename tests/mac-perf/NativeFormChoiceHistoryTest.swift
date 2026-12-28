import Foundation

// Compile alongside NativeFormControl.swift. Pure value checks only.
@main struct NativeFormChoiceHistoryTest {
    static func main() {
        let id = UUID().uuidString, other = UUID().uuidString
        func edit(_ n: Int, _ text: String = "请", _ token: String? = nil) -> FormSuggestion {
            FormSuggestion(session: token ?? id, seq: n, value: text, start: text.utf16.count)
        }
        let a = "核实", b = "核对", c = "核查"
        let raw = FormOffer(prefix: a, alternatives: [a,b,c])
        let menu = raw.moving(down: true, option: true)!
        var h = FormChoiceHistory()
        let before = edit(1), after = edit(2, "请" + b)
        for invalid in [before, edit(2, "请" + c), edit(2, "请" + b, other), edit(3, "请" + b)] {
            h.stage(menu, row: 1, before: before, after: invalid)
            precondition(h.order(raw, for: after) == raw)
        }
        h.stage(raw, row: 1, before: before, after: after)
        h.stage(menu, row: 3, before: before, after: after)
        precondition(h.order(raw, for: after) == raw)
        print("PASS veto, wrong text, foreign session, skipped edit, collapsed Tab and invalid row")

        h.stage(menu, row: 1, before: before, after: after)
        precondition(h.order(raw, for: before) == raw)
        precondition(h.order(raw, for: edit(2, "请" + b, other)) == raw)
        precondition(h.order(.withdrawn, for: after) == .withdrawn)
        let promoted = h.order(raw, for: edit(3))
        precondition(promoted.sourceAlternatives == [a,b,c] && promoted.alternatives == [b,a,c])
        precondition(promoted.insertion == a && promoted.index == nil)
        let list = promoted.moving(down: true, option: true)!
        precondition(list.insertion == nil && list.clickedSuffix(at: 0) == b)
        precondition(list.moving(down: true, option: false)?.insertion == b)
        precondition(list.moving(down: false, option: false)?.insertion == c)
        let shuffled = FormOffer(prefix: "", alternatives: [c,b,a])
        let ambiguous = h.order(shuffled, for: edit(4))
        precondition(ambiguous.alternatives == [b,c,a] && ambiguous.insertion == nil)
        let shared = FormOffer(prefix: "核", alternatives: [a,b,c])
        precondition(h.order(shared, for: edit(5)).insertion == "核")
        let changed = FormOffer(prefix: a, alternatives: [a,b,"反馈"])
        precondition(h.order(changed, for: edit(6)) == changed)
        var peer = FormChoiceHistory()
        precondition(peer.order(raw, for: edit(6)) == raw)
        print("PASS confirmation, display only, mouse and keyboard, ambiguous/shared, group and field isolation")

        func choose(_ offer: FormOffer, _ row: Int, _ n: Int) -> FormOffer {
            let open = offer.moving(down: true, option: true)!
            let next = edit(n + 1, "请" + open.alternatives[row])
            h.stage(open, row: row, before: edit(n), after: next)
            return h.order(offer, for: next)
        }
        // Only one vote for b despite repeated callbacks. Tie goes to the latest.
        precondition(choose(raw, 2, 7).alternatives.first == c)
        precondition(choose(raw, 2, 8).alternatives.first == c)
        precondition(choose(raw, 2, 9).alternatives.first == c)
        precondition(choose(raw, 1, 10).alternatives.first == c)
        for n in 11...26 { _ = choose(changed, 1, n) }
        precondition(h.order(raw, for: edit(27)) == raw)
        precondition(h.order(changed, for: edit(27)).alternatives.first == b)
        h.stage(menu, row: 1, before: edit(27), after: edit(28, "请" + b))
        h.track(other)
        precondition(h.order(raw, for: edit(28)) == raw && h.order(changed, for: edit(28)) == changed)
        precondition(choose(raw, 1, 29).alternatives.first == b)
        h.stage(menu, row: 1, before: edit(30), after: edit(31, "请" + b))
        h.reset()
        precondition(h.order(raw, for: edit(31)) == raw)
        print("PASS single credit, frequency, tie, capacity, session and undo reset including pending")
    }
}
