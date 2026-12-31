"""Run from the integrated checkout root. Real routing methods, fake clock and model.

This fixture has no AppKit, WebKit, user defaults, inference, files or network.
The public build never gets a personal opt-in via the document center.
"""

from pathlib import Path
import subprocess


source = Path("packaging/main.swift").read_text(encoding="utf-8")
service = Path("packaging/NativeSemanticCompletion.swift").read_text(encoding="utf-8")
media = Path("packaging/NativeMedia.swift").read_text(encoding="utf-8")
assert "media.onMemoryPressure=" in source and "onMemoryPressure?(raised)" in media
assert "if PersonalPreview.enabled {button.action = #selector(pressPersonalPrediction)}" in source
assert "action:#selector(togglePrediction)" in source and "button.action=prediction.action" in source


def method(name, source=source, access="private "):
    """Top-level LetterApp methods end at the next four-space closing brace."""
    plain = source.replace("@objc private func ", "private func ")
    start = plain.index(f"    {access}func {name}(")
    end = plain.index("\n    }", start)
    return plain[start:end + 6] + "\n"


swift = r"""
struct UUID: Equatable {
    static var next = 0
    let id: Int
    init() { Self.next += 1; id = Self.next }
}
final class DispatchQueue {
    static let main = DispatchQueue()
    private var calls: [() -> Void] = []
    func async(_ callback: @escaping () -> Void) { calls.append(callback) }
    func asyncAfter(deadline: Double, _ callback: @escaping () -> Void) { async(callback) }
    func drain() {
        var remaining = 50
        while !calls.isEmpty {
            precondition(remaining > 0, "unbounded reschedule")
            remaining -= 1
            calls.removeFirst()()
        }
    }
}
extension Double { static func now() -> Double { 0 } }
enum FormPrediction {
    static var outstanding = false
    static func revoke() { outstanding = false }
}
final class Page {
    var isLoading = false
    var url = "local-page"
}
final class PersonalPreview {
    static var enabled = true
    static var predictSetting = true
    static var predicts: Bool { enabled && predictSetting }
    var web: Page?
    var attached = 0
    func attach(_ page: Page) { web = page; attached += 1 }
}
final class Surface {
    var visible = true
    var loaded = false
    var isVisible = true
    var attachedSheet: Bool?
}
final class Services {
    var ready = false, direct = false, automaticStart = false
    var checking: Int?, pending: Int?, waiting: Int?
    var stopped = 0
    func stop() {
        stopped += 1
        ready = false
        isBusyForDiagnostic = false
        automaticStart = false
        direct = false
    }
""" + method("trimParkedPrediction", service, "") + r"""
    var isBusyForDiagnostic = false
    var activePrediction = false
    var isAuthorized = false
    var stoppingPersonalWorker = false
    var isBusy = false
    var starts = 0
    func startPersonal(_ surface: Surface) {
        precondition(!isBusyForDiagnostic && !stoppingPersonalWorker)
        starts += 1
        isBusyForDiagnostic = true
    }
    func invalidate() {}
    func acceptsPage(_ page: String) -> Bool { page == "local-page" }
    func permitsSemanticToggle(semanticAuthorized: Bool, diagnosticBusy: Bool, sheetVisible: Bool) -> Bool {
        !semanticAuthorized && !diagnosticBusy && !sheetVisible
    }
}
final class App {
    let window: Surface? = Surface()
    let browser: Surface? = Surface()
    let reviewCenter = Services(), transfers = Services(), semanticCompletion = Services()
    let localAIInterlock = Services(), diagnosticAI = Services()
    let personal = PersonalPreview()
    let web = Page()
    private var personalStart = UUID()
    private var personalPressure = false
    func pressure(_ raised: Bool) { personalMemoryPressure(raised) }
    private var openedPersonal = false
    var toggles = 0
    func togglePrediction() { toggles += 1 }
    func toolbar() { pressPersonalPrediction() }
    func route(home: Bool) {
        browser?.visible = home
        if !home { browser?.loaded = true }
        routeChanged(home: home)
    }
""" + "".join(method(name) for name in (
    "routeChanged", "attachPersonalEditor", "startPersonalIfReady", "startPersonal", "pressPersonalPrediction",
    "personalMemoryPressure"
)) + r"""
}
let app = App(), clock = DispatchQueue.main
let ai = app.semanticCompletion
app.route(home: true)
clock.drain()
precondition(ai.starts == 0 && app.personal.attached == 0)
app.route(home: false)
#if LETTER_PERSONAL_PREVIEW
// The center is opened again between the initial attachment and queued warm-up.
precondition(app.personal.attached == 1)
FormPrediction.outstanding = true
app.route(home: true)
clock.drain()
precondition(!FormPrediction.outstanding && ai.starts == 0)
app.route(home: false)
clock.drain()
precondition(ai.starts == 1, "return lost first warm-up")
app.route(home: true)
app.route(home: false)
clock.drain()
precondition(ai.starts == 1 && app.personal.attached == 1, "duplicated warm worker")
// Worker idle exit while in the center. Explicit off must survive a return.
app.route(home: true)
ai.isBusyForDiagnostic = false
PersonalPreview.predictSetting = false
app.route(home: false)
clock.drain()
precondition(ai.starts == 1)
app.route(home: true)
PersonalPreview.predictSetting = true
ai.stoppingPersonalWorker = true
app.route(home: false)
app.route(home: true)
ai.stoppingPersonalWorker = false
clock.drain()
precondition(ai.starts == 1, "obsolete retry in center")
app.route(home: false)
clock.drain()
precondition(ai.starts == 2 && app.personal.attached == 1, "idle worker did not restart")
// The editor can remain in place for the full idle interval. The toolbar
// says Load, whereas the menu still says Turn Off. Do not change consent.
ai.isBusyForDiagnostic = false
app.toolbar()
clock.drain()
precondition(ai.starts == 3 && app.toggles == 0, "loading a stopped worker changed the preference")
ai.activePrediction = true
ai.isAuthorized = true
app.toolbar()
precondition(app.toggles == 1 && ai.starts == 3, "running worker no longer has its off action")
ai.activePrediction = false
ai.isAuthorized = false
ai.isBusyForDiagnostic = false
PersonalPreview.predictSetting = false
app.toolbar()
precondition(app.toggles == 2 && ai.starts == 3, "disabled setting bypassed explicit toggle")
PersonalPreview.predictSetting = true
app.window?.attachedSheet = true
app.toolbar()
app.window?.attachedSheet = nil
precondition(ai.starts == 3 && app.toggles == 2, "modal panel allowed a reload")
ai.stoppingPersonalWorker = true
app.toolbar()
PersonalPreview.predictSetting = false
ai.stoppingPersonalWorker = false
clock.drain()
precondition(ai.starts == 3 && app.toggles == 2, "reloaded despite intervening opt-out")
PersonalPreview.predictSetting = true
app.route(home: true)
app.toolbar()
clock.drain()
precondition(ai.starts == 3 && app.toggles == 2, "model started in the center")
// A loading editor cannot attach after it has been parked.
let loading = App()
loading.web.isLoading = true
loading.route(home: false)
loading.route(home: true)
loading.web.isLoading = false
clock.drain()
precondition(loading.personal.attached == 0 && loading.semanticCompletion.starts == 0)
loading.route(home: false)
clock.drain()
precondition(loading.personal.attached == 1 && loading.semanticCompletion.starts == 1)
// Use only the pressure callback. Never exhaust physical memory to test it.
let parked = App(), model = parked.semanticCompletion
parked.pressure(true)
precondition(model.starts == 0 && model.stopped == 0)
parked.pressure(false)
parked.route(home: false)
clock.drain()
precondition(model.starts == 1)
model.ready = true
model.direct = true
model.automaticStart = true
parked.pressure(true)
precondition(model.stopped == 0, "memory warning interrupted typing")
parked.pressure(false)
parked.route(home: true)
precondition(model.stopped == 0, "stale warning killed warm model")
// A warning while the editor is active is still relevant when it is parked.
parked.route(home: false)
clock.drain()
parked.pressure(true)
parked.route(home: true)
precondition(model.stopped == 1 && PersonalPreview.predicts)
parked.pressure(true)
parked.pressure(false)
clock.drain()
precondition(model.stopped == 1 && model.starts == 1, "pressure release launched work in the center")
parked.route(home: false)
clock.drain()
precondition(model.starts == 2, "return to editor did not restore opt-in")
parked.route(home: true)
model.ready = true
model.direct = true
model.automaticStart = true
for i in 0..<6 {
    model.pending = i == 0 ? 1 : nil
    model.waiting = i == 1 ? 1 : nil
    model.checking = i == 2 ? 1 : nil
    model.ready = i != 3
    model.direct = i != 4
    model.automaticStart = i != 5
    parked.pressure(true)
    parked.pressure(false)
    precondition(model.stopped == 1, "non-idle or unrelated service interrupted")
}
model.automaticStart = true
parked.pressure(true)
precondition(model.stopped == 2, "idle model retained during pressure at home")
PersonalPreview.predictSetting = false
parked.route(home: false)
clock.drain()
precondition(model.starts == 2 && !PersonalPreview.predicts)
PersonalPreview.predictSetting = true
print("PASS home pressure release, active/paused/busy isolation, return and opt-out")
PersonalPreview.enabled = false
let ordinary = App()
ordinary.route(home: false)
clock.drain()
precondition(ordinary.personal.attached == 0 && ordinary.semanticCompletion.starts == 0)
#else
clock.drain()
app.route(home: true)
app.route(home: false)
clock.drain()
precondition(ai.starts == 0 && app.personal.attached == 0)
#endif
#if LETTER_PERSONAL_PREVIEW
print("PASS personal preview model start, idle toolbar reload, opt-out, modal and home isolation")
#else
print("PASS ordinary build never starts prediction while switching routes")
#endif
"""

for flags in (["-D", "LETTER_PERSONAL_PREVIEW"], []):
    subprocess.run(["swift", "-swift-version", "5", *flags, "-"], input=swift, text=True, check=True)
