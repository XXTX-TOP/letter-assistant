"""Exercise the real native picker callback with a deterministic sheet lifecycle.

No user interaction, file read, installed app, network access or SwiftUI is needed.
A real NSOpenPanel test separately verifies the ordering assumed by this fixture.
"""
from pathlib import Path
import subprocess


source = Path("packaging/MacCenterHost.swift").read_text(encoding="utf-8")
picker = source[source.index("    private func pick()"):source.index("    func receiveSelection(")]
assert "window?.attachedSheet == nil" in source.split("    func receiveSelection(", 1)[1].split("    private func", 1)[0]

swift = r"""
import Foundation

final class UI {
    var work = [() -> Void]()
    func async(_ block: @escaping () -> Void) { work.append(block) }
    func flush() { let actions = work; work = []; actions.forEach { $0() } }
}
enum DispatchQueue { static let main = UI() }
struct UTType { init?(filenameExtension: String) {} }
final class Window {
    var isVisible = true
    var attachedSheet: NSOpenPanel?
}
final class NSOpenPanel {
    enum Response { case OK, cancel }
    var allowsMultipleSelection = false, canChooseFiles = false
    var canChooseDirectories = false, resolvesAliases = false
    var allowedContentTypes = [UTType]()
    var title = ""
    var url: URL?
    var callback: ((Response) -> Void)?
    func beginSheetModal(for owner: Window, completionHandler: @escaping (Response) -> Void) {
        owner.attachedSheet = self
        callback = completionHandler
    }
    func end(_ response: Response, _ selection: URL?) {
        url = selection
        let reply = callback
        callback = nil
        reply?(response)
    }
}
final class Host {
    var window: Window?
    var generation: UInt = 7
    var valid = true, visible = true, firstSnapshot = true, busy = false
    let strings = [String: String]()
    var accepted = [URL]()
    func start() { pick() }
    func receiveSelection(_ url: URL) {
        guard window?.attachedSheet == nil else { return }
        accepted.append(url)
    }
""" + picker + r"""
}
func check(_ ok: Bool, _ context: String) {
    guard ok else { print("FAIL", context); exit(1) }
}
let file = URL(fileURLWithPath: "/fictional/message.region.json")
for mode in ["late", "early", "cancel", "empty", "navigate", "replace", "changed",
             "closed", "loading", "editor", "new sheet", "disallowed"] {
    let owner = Window()
    let host = Host()
    host.window = owner
    host.busy = mode == "disallowed"
    host.start()
    if mode == "disallowed" {
        check(owner.attachedSheet == nil, mode)
        continue
    }
    guard let sheet = owner.attachedSheet else { check(false, mode); continue }
    if mode == "early" { owner.attachedSheet = nil }
    sheet.end(mode == "cancel" ? .cancel : .OK, mode == "empty" ? nil : file)
    check(host.accepted.isEmpty, mode + " read before the callback returned")
    owner.attachedSheet = nil
    switch mode {
    case "navigate": host.generation += 1
    case "replace": host.window = Window()
    case "changed": host.valid = false
    case "closed": owner.isVisible = false
    case "loading": host.firstSnapshot = false
    case "editor": host.visible = false
    case "new sheet": owner.attachedSheet = NSOpenPanel()
    default: break
    }
    DispatchQueue.main.flush()
    check(host.accepted == (["late", "early"].contains(mode) ? [file] : []), mode)
    check(DispatchQueue.main.work.isEmpty, "unexpected retry")
}
print("PASS 12 picker states: one handoff after OK, no lost open, no stale selection or background retry")
"""

subprocess.run(["swift", "-swift-version", "5", "-"], input=swift, text=True, check=True)
