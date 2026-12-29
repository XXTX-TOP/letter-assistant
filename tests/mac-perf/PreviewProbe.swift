// Diagnostic executable only. No window on a user's Mac. No access to the app's
// website data store, personal fonts, vault, system clipboard or save handlers.
#if !arch(arm64)
#error("These Mac checks require native Apple Silicon.")
#endif

import Cocoa
import WebKit

@main @MainActor final class PreviewProbe: NSObject, WKNavigationDelegate, WKScriptMessageHandler, NSWindowDelegate {
    private let start = ProcessInfo.processInfo.systemUptime
    private var browser: WKWebView!
    private var window: NSWindow?
    #if LETTER_BODY_PROOF
    private var bodyBridge: NativeBodyBridge?
    func window(_ window: NSWindow, willPositionSheet sheet: NSWindow, using rect: NSRect) -> NSRect {
        bodyBridge?.attachment(for: sheet, in: window, proposed: rect) ?? rect
    }
    #endif
    // The hosted input probe talks only to the responder in this disposable
    // WKWebView. Never synthesize system events, activate another process, or
    // register an input bridge in the desktop product or a local test run.
    private var inputProbe: Bool {
        #if LETTER_WINDOW_PROOF || LETTER_BODY_PROFILE
        hosted
        #else
        hosted && ["appkit.js", "isolate.js"].contains(URL(fileURLWithPath: CommandLine.arguments[2]).lastPathComponent)
        #endif
    }
    private var creating = 0.0, navigating = 0.0
    private var messages = 0
    private var messageBytes = 0
    // Existing JS uses "hosted" for disposable UI mode, not the runner provider.
    private let hosted: Bool = {
        let env = ProcessInfo.processInfo.environment
        return env["GITHUB_ACTIONS"]=="true" && env["RUNNER_ENVIRONMENT"]=="self-hosted" &&
            env["RUNNER_ARCH"]=="ARM64" && env["LETTER_MAC_ISOLATED"]=="1" &&
            env["GITHUB_REPOSITORY_ID"]=="1494600358"
    }()
    private var elapsed: Double { (ProcessInfo.processInfo.systemUptime-start)*1000 }

    static func main() throws {
        guard CommandLine.arguments.count == 4 else { exit(64) }
        let probe = PreviewProbe()
        // A rejected CI host must never fall through to standalone mode.
        let env = ProcessInfo.processInfo.environment
        if env["GITHUB_ACTIONS"] != nil || env["RUNNER_ENVIRONMENT"] != nil {
            guard probe.hosted, env["RUNNER_OS"] == "macOS" else { exit(64) }
        }
        #if LETTER_BODY_PROOF || LETTER_WINDOW_PROOF
        #if LETTER_BODY_PROFILE
        let expectedScript = "native-body-profile.js"
        #elseif LETTER_BODY_PROOF
        let expectedScript = "native-body-window.js"
        #else
        let expectedScript = "window-gui.js"
        #endif
        guard probe.hosted, ProcessInfo.processInfo.environment["RUNNER_OS"] == "macOS",
              URL(fileURLWithPath: CommandLine.arguments[1]).lastPathComponent == "LetterAssistant.html",
              URL(fileURLWithPath: CommandLine.arguments[2]).lastPathComponent == expectedScript else { exit(64) }
        // Leave a negative result even for navigation failure or a timeout.
        try Data(#"{"passed":false,"visibleWebView":false,"failure":"probe incomplete"}"#.utf8)
            .write(to: URL(fileURLWithPath: CommandLine.arguments[3]), options: .atomic)
        #endif
        let app = NSApplication.shared
        #if LETTER_BODY_PROOF && !LETTER_BODY_PROFILE
        guard let session = CGSessionCopyCurrentDictionary() as? [String: Any],
              session["kCGSSessionOnConsoleKey"] as? Bool == true,
              session["CGSSessionScreenIsLocked"] as? Bool != true else { exit(64) }
        if app.activationPolicy() != .regular { app.setActivationPolicy(.regular) }
        guard app.activationPolicy() == .regular else { exit(64) }
        #else
        app.setActivationPolicy(probe.hosted ? .accessory : .prohibited)
        #endif
        try probe.startProbe()
        #if LETTER_BODY_PROFILE
        let timeout = 300
        #elseif LETTER_PAIR_PROOF
        let timeout = 285
        #else
        let timeout = probe.hosted ? 90 : 16
        #endif
        DispatchQueue.main.asyncAfter(deadline: .now() + .seconds(timeout)) {
            print("probe timed out")
            exit(2)
        }
        withExtendedLifetime(probe) { app.run() }
    }

    private func startProbe() throws {
        let page = URL(fileURLWithPath: CommandLine.arguments[1]).standardizedFileURL
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        // Compare the editor itself across versions, including editor startup.
        config.userContentController.addUserScript(WKUserScript(source: "window.letterInitialEditor=true;",
            injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page))
        let media = NativeMedia(page)
        config.setURLSchemeHandler(media, forURLScheme: "letterfont")
        config.userContentController.addScriptMessageHandler(media, contentWorld: .page, name: "photoThumbnail")
        config.userContentController.add(self, name: "letterDesktop")
        if inputProbe {
            config.userContentController.add(self, name: "fixtureInput")
        }
        #if LETTER_BODY_PROOF
        let forms = NativeFormBridge(page: page)
        config.userContentController.add(forms, name: "letterFormFields")
        let bridge = NativeBodyBridge(page: page)
        config.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: "nativeBody")
        bodyBridge = bridge
        let driver = NativeBodyProof(bridge)
        config.userContentController.addScriptMessageHandler(driver, contentWorld: .page, name: "fixtureBody")
        let frame = NSRect(x: 0, y: 0, width: 1120, height: 748)
        #elseif LETTER_WINDOW_PROOF
        let proof = WindowProof()
        config.userContentController.addScriptMessageHandler(proof, contentWorld: .page, name: "fixtureWindow")
        let frame = proof.normal
        #else
        let frame = NSRect(x: 0, y: 0, width: 1380, height: 920)
        #endif
        creating = elapsed
        browser = WKWebView(frame: frame, configuration: config)
        browser.navigationDelegate = self
        #if LETTER_BODY_PROOF
        forms.bind(to: browser, editMenu: NSMenu())
        bridge.bind(to: browser, editMenu: driver.menu)
        #endif
        if hosted {
            #if LETTER_WINDOW_PROOF || LETTER_BODY_PROOF
            window = NSWindow(contentRect: frame, styleMask: [.titled, .resizable], backing: .buffered, defer: false)
            window?.center()
            #else
            window = NSWindow(contentRect: frame, styleMask: [.borderless], backing: .buffered, defer: false)
            #endif
            window?.contentView = browser
            #if LETTER_BODY_PROOF
            window?.delegate = self
            #endif
            if inputProbe || window?.styleMask.contains(.titled) == true {
                #if LETTER_BODY_PROOF && !LETTER_BODY_PROFILE
                NSApp.activate() // The disposable probe itself must receive Tab.
                #endif
                window?.makeKeyAndOrderFront(nil)
                window?.makeFirstResponder(browser)
            } else {
                window?.orderFront(nil)
            }
        }
        navigating = elapsed
        browser.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == "fixtureInput" {
            guard inputProbe, message.frameInfo.isMainFrame,
                  let view = window?.firstResponder as? NSView,
                  view === browser || view.isDescendant(of: browser),
                  let client = view as? NSTextInputClient, let key = message.body as? String else {
                print("No AppKit text client in the isolated WebKit responder")
                exit(4)
            }
            let selection = NSRange(location: NSNotFound, length: 0)
            switch key {
            case "mark":
                client.setMarkedText("jia", selectedRange: NSRange(location: 3, length: 0), replacementRange: selection)
            case "commit":
                client.insertText("家", replacementRange: selection)
            case "plain":
                client.insertText("甲", replacementRange: selection)
            default: exit(5)
            }
            return
        }
        messages += 1
        // Count only. Do not log or retain any message payload.
        if let data = try? JSONSerialization.data(withJSONObject: message.body, options: [.fragmentsAllowed]) {
            messageBytes += data.count
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        let loaded = elapsed
        do {
            let code = try String(contentsOfFile: CommandLine.arguments[2], encoding: .utf8)
            webView.callAsyncJavaScript(code, arguments: ["hosted": hosted], in: nil, in: .page) { result in
                do {
                    let text = try result.get() as! String
                    var data = try JSONSerialization.jsonObject(with: Data(text.utf8)) as! [String: Any]
                    var usage = rusage()
                    if getrusage(RUSAGE_SELF, &usage) == 0 {
                        data["probeHostMaxRssBytes"] = usage.ru_maxrss
                        data["hostCpuUserMs"] = Double(usage.ru_utime.tv_sec)*1000 + Double(usage.ru_utime.tv_usec)/1000
                        data["hostCpuSystemMs"] = Double(usage.ru_stime.tv_sec)*1000 + Double(usage.ru_stime.tv_usec)/1000
                        data["hostVoluntarySwitches"] = usage.ru_nvcsw
                        data["hostInvoluntarySwitches"] = usage.ru_nivcsw
                    }
                    data["appSetupMs"] = self.creating
                    data["webViewSetupMs"] = self.navigating - self.creating
                    data["webViewNavigationMs"] = loaded - self.navigating
                    data["webViewLoadMs"] = loaded
                    data["bridgeMessages"] = self.messages
                    data["desktopBridgeJsonBytes"] = self.messageBytes
                    data["probeWallMs"] = self.elapsed
                    data["hosted"] = self.hosted
                    data["runnerEnvironment"] = ProcessInfo.processInfo.environment["RUNNER_ENVIRONMENT"] ?? "standalone"
                    data["webProcessRssBytes"] = NSNull()
                    let report = try JSONSerialization.data(withJSONObject: data, options: [.sortedKeys])
                    try report.write(to: URL(fileURLWithPath: CommandLine.arguments[3]), options: .atomic)
                    #if LETTER_BODY_PROFILE
                    let cases = data["cases"] as? [[String: Any]] ?? []
                    print("profile", cases.count, data["stage"] ?? "finished", data["failure"] ?? "")
                    #else
                    print(String(decoding: report, as: UTF8.self))
                    #endif
                    #if LETTER_WINDOW_PROOF || LETTER_BODY_PROOF
                    guard data["passed"] as? Bool == true, data["visibleWebView"] as? Bool == true else { exit(6) }
                    #endif
                    exit(0)
                } catch {
                    let err = error as NSError
                    print("Probe stopped", err.domain, err.code, err.userInfo["WKJavaScriptExceptionMessage"] ?? "")
                    exit(1)
                }
            }
        } catch { exit(3) }
    }
}
