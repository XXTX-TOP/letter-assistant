"""Run from the integrated checkout root. Real routing methods, fake clock and model.

This fixture has no AppKit, WebKit, user defaults, inference, files or network.
The public build never gets a personal opt-in via the document center.
"""

from pathlib import Path
import subprocess


source = Path("packaging/main.swift").read_text(encoding="utf-8")


def method(name):
    """Top-level LetterApp methods end at the next four-space closing brace."""
    start = source.index(f"    private func {name}(")
    end = source.index("\n    }", start)
    return source[start:end + 6] + "\n"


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
    var isBusyForDiagnostic = false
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
    private var openedPersonal = false
    func route(home: Bool) {
        browser?.visible = home
        if !home { browser?.loaded = true }
        routeChanged(home: home)
    }
""" + "".join(method(name) for name in (
    "routeChanged", "attachPersonalEditor", "startPersonalIfReady", "startPersonal"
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
print("PASS simulated center transitions, editor attachment and local prediction start policy")
"""

for flags in (["-D", "LETTER_PERSONAL_PREVIEW"], []):
    subprocess.run(["swift", "-swift-version", "5", *flags, "-"], input=swift, text=True, check=True)
