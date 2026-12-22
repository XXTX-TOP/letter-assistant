// Diagnostic executable only. No window on a user's Mac. No access to the app's
// website data store, personal fonts, vault, system clipboard or save handlers.
import Cocoa
import WebKit

@main @MainActor final class PreviewProbe: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    private let start = ProcessInfo.processInfo.systemUptime
    private var browser: WKWebView!
    private var window: NSWindow?
    // The hosted input probe talks only to the responder in this disposable
    // WKWebView. Never synthesize system events, activate another process, or
    // register an input bridge in the desktop product or a local test run.
    private var inputProbe: Bool {
        hosted && ["appkit.js", "isolate.js", "control.js"].contains(URL(fileURLWithPath: CommandLine.arguments[2]).lastPathComponent)
    }
    #if PREVIEW_TEXTKIT
    private var textKitFixture: FixtureEditor?
    #endif
    private var creating = 0.0, navigating = 0.0
    private var messages = 0
    private var messageBytes = 0
    private let hosted = ProcessInfo.processInfo.environment["RUNNER_ENVIRONMENT"] == "github-hosted"
        && ProcessInfo.processInfo.environment["GITHUB_ACTIONS"] == "true"
    private var elapsed: Double { (ProcessInfo.processInfo.systemUptime-start)*1000 }

    static func main() throws {
        guard CommandLine.arguments.count == 4 else { exit(64) }
        let app = NSApplication.shared
        let probe = PreviewProbe()
        app.setActivationPolicy(probe.hosted ? .accessory : .prohibited)
        try probe.startProbe()
        DispatchQueue.main.asyncAfter(deadline: .now() + (probe.hosted ? 90 : 16)) {
            print("probe timed out")
            exit(2)
        }
        withExtendedLifetime(probe) { app.run() }
    }

    private func startProbe() throws {
        let page = URL(fileURLWithPath: CommandLine.arguments[1]).standardizedFileURL
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let media = NativeMedia(page)
        config.setURLSchemeHandler(media, forURLScheme: "letterfont")
        config.userContentController.addScriptMessageHandler(media, contentWorld: .page, name: "photoThumbnail")
        config.userContentController.add(self, name: "letterDesktop")
        #if PREVIEW_TEXTKIT
        guard hosted && inputProbe else { exit(64) }
        #endif
        if inputProbe {
            config.userContentController.add(self, name: "fixtureInput")
        }
        let frame = NSRect(x: 0, y: 0, width: 1380, height: 920)
        creating = elapsed
        browser = WKWebView(frame: frame, configuration: config)
        browser.navigationDelegate = self
        if hosted {
            window = NSWindow(contentRect: frame, styleMask: [.borderless], backing: .buffered, defer: false)
            window?.contentView = browser
            if inputProbe {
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
            #if PREVIEW_TEXTKIT
            guard inputProbe && message.frameInfo.isMainFrame else { exit(4) }
            if textKitFixture == nil { textKitFixture = FixtureEditor(browser: browser) }
            if textKitFixture?.receive(message.body) == true { return }
            #endif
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
                    data["webProcessRssBytes"] = NSNull()
                    let report = try JSONSerialization.data(withJSONObject: data, options: [.sortedKeys])
                    try report.write(to: URL(fileURLWithPath: CommandLine.arguments[3]), options: .atomic)
                    print(String(decoding: report, as: UTF8.self))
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
