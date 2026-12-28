import AppKit

// Synthetic events only. No NSApplication, event monitor, window or posting.
@main struct NativeFormRepeatTest {
    static func main() {
        func tab(_ repeatKey: Bool) -> NSEvent {
            NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [], timestamp: 0,
                windowNumber: 0, context: nil, characters: "\t", charactersIgnoringModifiers: "\t",
                isARepeat: repeatKey, keyCode: 48)!
        }
        let pressed = tab(false), held = tab(true)
        let short = FormOffer(prefix: "位")
        let ranked = FormOffer(prefix: "资质", alternatives: ["资质", "负责人"])
        let menu = ranked.moving(down: true, option: true)!
        let selected = menu.moving(down: false, option: false)!
        let ambiguous = FormOffer(prefix: "", alternatives: ranked.alternatives)
        var keys = FormTabSequence()
        for choice in [short, ranked, selected] {
            precondition(!keys.ignores(pressed, offer: choice))
            // After acceptance the old offer has gone. The next may still
            // be pending, be unpainted, or have no implicit insertion.
            precondition(keys.ignores(held, offer: nil))
            precondition(keys.ignores(held, offer: ambiguous))
            precondition(keys.ignores(held, offer: menu))
            precondition(keys.ignores(held, offer: ranked))
            precondition(keys.ignores(held, offer: nil))
        }
        precondition(selected.insertion == "负责人")
        var other = FormTabSequence()
        precondition(!other.ignores(held, offer: nil))
        for navigation in [nil, ambiguous, menu] as [FormOffer?] {
            precondition(!keys.ignores(pressed, offer: navigation))
            precondition(!keys.ignores(held, offer: navigation))
            precondition(keys.ignores(held, offer: selected))
            precondition(!keys.ignores(held, offer: nil))
        }
        print("PASS held acceptance cannot navigate between replies; fresh Tab, field isolation and navigation preserved")
    }
}
