import AppKit
import WebKit

#if !arch(arm64)
#error("The private IME probe requires Apple Silicon.")
#endif

private struct Refusal: Error, CustomStringConvertible {
    let description: String
    init(_ text: String) { description = text }
}

@MainActor private final class ProbeWindow: NSWindow {
    var afterKey: (() -> Void)?
    override func sendEvent(_ event: NSEvent) {
        super.sendEvent(event)
        if event.type == .keyDown || event.type == .keyUp { afterKey?() }
    }
}

@MainActor private final class ProofStrip: NSTextField {
    var shown: (() -> Void)?
    override func draw(_ dirtyRect:NSRect) {
        super.draw(dirtyRect)
        shown?()
    }
}

@main @MainActor final class IMEProof: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    private let app = NSApplication.shared
    private let directory = Bundle.main.bundleURL.deletingLastPathComponent()
    private var page: URL { directory.appendingPathComponent("LetterAssistant.html") }
    private let editMenu = NSMenu(title: "编辑")
    private var window: ProbeWindow!
    private var web: WKWebView!
    private var bridge: NativeFormBridge!
    private var control: NativeFormControl!
    private var editor: NSTextView!
    private var lines = [String]()
    private var code: Int32 = 1
    private var session = ""
    private var writes = 0
    private var committed = ""
    private var failure: String?
    private var clock: UInt64 { clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW) }
    private let pollNS: UInt64 = 1_000_000

    private func log(_ line: String) {
        print(line)
        fflush(stdout)
        lines.append(line)
        try? (lines.joined(separator: "\n") + "\n").write(to: directory.appendingPathComponent("events.txt"),
                                                     atomically: true, encoding: .utf8)
    }
    private func require(_ ok: Bool, _ label: String) throws {
        if let failure { throw Refusal(failure) }
        if !ok { throw Refusal(label) }
    }
    private func wait(_ label: String, seconds: UInt64 = 4, _ condition: () -> Bool) async throws {
        let begin = clock
        while clock - begin < seconds * 1_000_000_000 {
            if let failure { throw Refusal(failure) }
            if condition() { return }
            try await Task.sleep(nanoseconds: pollNS)
        }
        throw Refusal(label)
    }
    private func js(_ script: String, _ args: [String: Any] = [:]) async throws -> Any {
        try await withCheckedThrowingContinuation { done in
            web.callAsyncJavaScript(script, arguments: args, in: nil, in: .page) { done.resume(with: $0) }
        }
    }
    private var focused: Bool {
        guard let window, let editor, let control else { return false }
        return app.isActive && app.keyWindow === window && window.isKeyWindow &&
            window.isVisible && window.attachedSheet == nil && window.firstResponder === editor &&
            editor.isDescendant(of: control) && control.superview === web && web.url == page
    }
    private var tails: [FormTail] { web.subviews.compactMap { $0 as? FormTail } }
    private var emptyHint: Bool { tails.isEmpty && editor.accessibilityHelp() == nil }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
        if action.request.url == page && action.targetFrame?.isMainFrame == true { decisionHandler(.allow) }
        else { failure = "unexpected navigation"; decisionHandler(.cancel) }
    }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.webView === web, web.url == page
            else { failure = "unexpected page"; return }
        if message.name == "proofCommit" {
            guard let index = message.body as? Int else { failure = "bad commit"; return }
            do { try register(index) }
            catch { failure = "worker admission failed" }
            return
        }
        guard message.name == "letterFormFields" else { failure = "unknown message"; return }
        if let data = message.body as? [String:Any], let op = data["op"] as? String,
           let id = data["session"] as? String {
            if op == "open" { session = id }
            if op == "suggest", !session.isEmpty && session == id {
                let first = data["suffix"] as? String ?? ""
                let other = data["alternatives"] as? [String] ?? []
                log("RULE seq=\(data["seq"] as? Int ?? 0) first=\(first) other=\(other)")
            }
        }
        bridge.userContentController(controller, didReceive: message)
    }

    // Post only to this probe's own queue. Never post CGEvents to the system.
    private func key(_ text: String, _ keyCode: UInt16, ime: Bool = false, command: Bool = false, option: Bool = false) async throws {
        try require(focused, "key target")
        if ime {
            guard let context = editor.inputContext, context === NSTextInputContext.current,
                  context.selectedKeyboardInputSource?.hasSuffix("SCIM.ITABC") == true,
                  !NSEvent.modifierFlags.contains(.capsLock) else { throw Refusal("Pinyin source / caps lock") }
        } else {
            try require(!control.isComposing && !editor.hasMarkedText(), "command during composition")
        }
        var keys = [NSEvent]()
        for down in [true, false] {
            if ime {
                guard let cg = CGEvent(keyboardEventSource: nil, virtualKey: keyCode, keyDown: down),
                      let event = NSEvent(cgEvent: cg) else { throw Refusal("local Pinyin event") }
                keys.append(event)
            } else {
                guard let event = NSEvent.keyEvent(with: down ? .keyDown : .keyUp, location: .zero,
                    modifierFlags: command ? [.command] : (option ? [.option] : []), timestamp: ProcessInfo.processInfo.systemUptime,
                    windowNumber: window.windowNumber, context: nil, characters: text,
                    charactersIgnoringModifiers: text, isARepeat: false, keyCode: keyCode) else {
                    throw Refusal("local command event")
                }
                keys.append(event)
            }
        }
        var downSeen = false, upSeen = false
        guard let monitor = NSEvent.addLocalMonitorForEvents(matching: [.keyDown,.keyUp], handler: { [weak self] event in
            guard let self, event.keyCode == keyCode else { return event }
            guard self.focused, event.window == nil || event.window === self.window,
                  event.modifierFlags.contains(.command) == command, event.modifierFlags.contains(.option) == option else {
                self.failure = "key target changed"
                return nil
            }
            if event.type == .keyDown { downSeen = true } else if downSeen { upSeen = true }
            return event
        }) else { throw Refusal("key observation unavailable") }
        defer { NSEvent.removeMonitor(monitor) }
        for event in keys { app.postEvent(event, atStart: false) }
        try await wait("key not dispatched") { upSeen }
        try require(focused, "key left the body")
    }

    // The fixture's additional committed Han and seed text use the original
    // local NSTextInputClient event, never the clipboard or an IME shortcut.
    private func commitText(_ text: String, replace: Bool) async throws {
        try require(focused && !control.isComposing && !editor.hasMarkedText(), "commit target")
        let tag = 0x1a60
        var delivered = false
        guard let monitor = NSEvent.addLocalMonitorForEvents(matching: .applicationDefined, handler: { [weak self] event in
            guard let self, event.data1 == tag, event.windowNumber == self.window.windowNumber else { return event }
            guard self.focused, !self.control.isComposing, !self.editor.hasMarkedText() else {
                self.failure = "commit target changed"; return nil
            }
            let range = replace ? NSRange(location: 0, length: self.editor.string.utf16.count) : self.editor.selectedRange()
            self.editor.insertText(text, replacementRange: range)
            self.invalidateDisplay()
            delivered = true
            return nil
        }) else { throw Refusal("commit observation unavailable") }
        defer { NSEvent.removeMonitor(monitor) }
        guard let event = NSEvent.otherEvent(with: .applicationDefined, location: .zero, modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil,
            subtype: 0, data1: tag, data2: 0) else { throw Refusal("commit event") }
        app.postEvent(event, atStart: false)
        try await wait("commit not delivered") { delivered }
    }

    private func show() async throws {
        guard let area = NSScreen.main?.visibleFrame else { throw Refusal("display") }
        let frame = NSRect(x: 0, y: 0, width: min(1250, area.width-28), height: min(820, area.height-55))
        window = ProbeWindow(contentRect: frame, styleMask: [.titled,.resizable], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.title = "工作联系函助手 · 系统拼音与本地模型实测"
        window.center()
        window.afterKey = { [weak self] in
            if self?.editor?.hasMarkedText() == true { self?.invalidateDisplay() }
        }
        guard let content = window.contentView else { throw Refusal("window content") }

        // Same untargeted undo: item and responder chain as packaging/main.swift.
        let main = NSMenu()
        let first = NSMenuItem()
        main.addItem(first)
        first.submenu = NSMenu(title: "LetterQ3")
        let entry = NSMenuItem()
        main.addItem(entry)
        entry.submenu = editMenu
        editMenu.addItem(withTitle: "撤销", action: NSSelectorFromString("undo:"), keyEquivalent: "z")
        app.mainMenu = main

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addUserScript(WKUserScript(source: "window.letterInitialEditor=true;",
            injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page))
        let rules = """
        [{"trigger":{"url-filter":"^https?://"},"action":{"type":"block"}},
         {"trigger":{"url-filter":"^wss?://"},"action":{"type":"block"}}]
        """
        let blocker: WKContentRuleList = try await withCheckedThrowingContinuation { done in
            WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "local-ime60", encodedContentRuleList: rules) { rule, _ in
                if let rule { done.resume(returning: rule) }
                else { done.resume(throwing: Refusal("network blocker")) }
            }
        }
        config.userContentController.add(blocker)
        config.userContentController.add(self, name: "letterFormFields")
        config.userContentController.add(self, name: "proofCommit")
        web = WKWebView(frame: content.bounds, configuration: config)
        web.navigationDelegate = self
        web.autoresizingMask = [.width,.height]
        content.addSubview(web)
        bridge = NativeFormBridge(page: page)
        bridge.bind(to: web, editMenu: editMenu)
        window.makeKeyAndOrderFront(nil)
        app.activate()
        web.loadFileURL(page, allowingReadAccessTo: page)
        try await wait("local page and key window") { app.isActive && window.isKeyWindow && web.url == page && !web.isLoading }
        try await Task.sleep(nanoseconds: 300_000_000)
        try require(try await js("""
            const open=document.getElementById('letterLearnSettings');
            if(!open||!open.getClientRects().length||letterFormFields.experimentEnabled())return false;
            open.click();
            const dialog=document.getElementById('letterLearnDialog');
            if(!dialog?.open)return false;
            const t=dialog.querySelector('#letterExploreToggle');
            if(!t||t.checked||t.disabled||dialog.querySelectorAll('#letterExploreToggle').length!==1)return false;
            t.click();
            if(!t.checked||!letterFormFields.experimentEnabled())return false;
            dialog.close();
            return !dialog.open && letterFormFields.experimentEnabled();
            """) as? Bool == true, "experiment not enabled from current preferences")
        try await Task.sleep(nanoseconds: 250_000_000)
        log("PASS default off, window preference enabled through its own controls")
        // An uncommitted syllable must never appear in an input event,
        // draft or rendered body. Only acknowledged synthetic strings are kept.
        try require(try await js("""
            const el=document.getElementById('body'),paper=document.getElementById('sheets');
            if(!el||!paper||el.value!==''||!window.letterFormFields||!window.letterCompletion||
               typeof getDraft!=='function'||typeof KEY!=='string'||document.hidden||document.querySelector('dialog[open]'))return false;
            let body='',next=null,writes=0,bad=false;
            const saved=()=>JSON.parse(localStorage.getItem(KEY)||'null')?.body??'';
            const rendered=()=>[...paper.querySelectorAll('[data-offset]:not(.dim)')].map(e=>e.textContent).join('');
            const draft=new Set(['']),screen=new Set(['']);
            function inspect(){
             try{
              if(el.value!==body||getDraft().body!==body||!draft.has(saved())||!screen.has(rendered()))bad=true;
             }catch{bad=true}
            }
            el.addEventListener('input',()=>{
             if(next===null||el.value!==next)bad=true;
             body=el.value;next=null;writes++;
             if(!bad)window.webkit.messageHandlers.proofCommit.postMessage(writes-1);
             draft.add(body);screen.add(body.replaceAll('\\n',''));
            },true);
            new MutationObserver(inspect).observe(paper,{subtree:true,childList:true,characterData:true});
            globalThis.__ime60={
             expect(value){inspect();if(bad||next!==null||value===body)return false;next=value;return true},
             state(value,count,stable){
              inspect();
              if(bad||writes>count)return -1;
              if(writes!==count||next!==null||body!==value||!letterFormFields.owns(el))return 0;
              if(stable&&(saved()!==value||rendered()!==value.replaceAll('\\n','')))return 0;
              return 1;
             }
            };
            el.scrollIntoView({block:'center',behavior:'instant'});return true;
            """) as? Bool == true, "empty plain editor required")
        try await Task.sleep(nanoseconds: 250_000_000)
        guard let point = try await js("""
            const el=document.getElementById('body'),r=el.getBoundingClientRect(),x=r.left+26,y=r.top+22;
            return document.elementFromPoint(x,y)===el?[x,y,innerWidth,innerHeight]:[];
            """) as? [NSNumber], point.count == 4 else { throw Refusal("body obscured") }
        let x = point[0].doubleValue * web.bounds.width / point[2].doubleValue
        let y = point[1].doubleValue * web.bounds.height / point[3].doubleValue
        let target = web.convert(NSPoint(x: x, y: web.isFlipped ? y : web.bounds.height-y), to: nil)
        for type in [NSEvent.EventType.leftMouseDown,.leftMouseUp] {
            guard app.isActive, app.keyWindow === window,
                  let click = NSEvent.mouseEvent(with: type, location: target, modifierFlags: [],
                     timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                     context: nil, eventNumber: 1, clickCount: 1, pressure: 1) else { throw Refusal("local body click") }
            window.sendEvent(click)
            try await Task.sleep(nanoseconds: 40_000_000)
        }
        try await wait("native overlay") {
            guard let field = web.subviews.first(where: { $0 is NativeFormControl }) as? NativeFormControl,
                  let responder = window.firstResponder as? NSTextView, responder.isDescendant(of: field) else { return false }
            control = field
            editor = responder
            return focused && control.ownsInputFocus && !session.isEmpty
        }
        try await state(stable: true)
        log("PASS local nonpersistent page, real form bridge and key editor")
    }

    private func expect(_ next: String) async throws {
        try require(try await js("return __ime60.expect(value)", ["value": next]) as? Bool == true, "unexpected write before edit")
        invalidateDisplay()
        committed = next
        writes += 1
    }
    private func state(stable: Bool, pending: Bool = false) async throws {
        let args: [String: Any] = ["value": committed, "count": writes, "stable": stable]
        for _ in 0..<150 {
            try require(focused, "lost editor")
            guard let state = try await js("return __ime60.state(value,count,stable)", args) as? Int else { throw Refusal("body audit") }
            try require(state != -1, "unconfirmed input, draft, preview or extra write at \(writes)")
            if state == 1 {
                if pending {
                    try require(control.isComposing && editor.hasMarkedText() && emptyHint, "IME ownership")
                } else {
                    try require(!control.isComposing && !editor.hasMarkedText() && editor.string == committed &&
                                editor.selectedRange() == NSRange(location: committed.utf16.count, length: 0),
                                "native selection / value at \(writes)")
                }
                return
            }
            try await Task.sleep(nanoseconds: 20_000_000)
        }
        throw Refusal("draft / preview did not settle at \(writes)")
    }
    private func snapshot(_ name: String) throws {
        guard focused, let root = window.contentView,
              let image = root.bitmapImageRepForCachingDisplay(in: root.bounds) else { throw Refusal("snapshot") }
        root.cacheDisplay(in: root.bounds, to: image)
        guard let data = image.representation(using: .png, properties: [:]), data.count > 500 else { throw Refusal("snapshot data") }
        try data.write(to: directory.appendingPathComponent(name + ".png"), options: .atomic)
    }


    private let process = Process(), incoming = Pipe(), outgoing = Pipe()
    private var ready = false, active: Int?, pending: Int?, painted: Int?
    private var actual = [Int](), displayed = [Int](), expired = [Int](), superseded = [Int]()
    private var started = [Int:UInt64](), arrivals = [Int:UInt64]()
    private var acknowledged = -1
    private let edits = ["", "人员", "人员排", "人员排查", "人员排查照", "人员排查照明", "人员排查照明线", "人员排查照明线路"]
        .map { "车库照明故障，建议安排维修" + $0 }
        + ["", "我", "我们", "我们将", "我们将继续", "我们将继续核对"].map { "关于本次检修，" + $0 }
    private let strip = ProofStrip(labelWithString:"")
    private var reading: Task<Void,Never>?
    private var waitingForDisplay = false

    private func boot() async throws {
        process.currentDirectoryURL = directory
        process.executableURL = directory.appendingPathComponent("env/python/bin/python3.12")
        process.arguments = ["-I", "-B", "code/tests/mac-perf/generation/probe.py", "pipe"]
        let local = directory.appendingPathComponent("run").path
        process.environment = ["HOME":local,"TMPDIR":local+"/","PATH":"/usr/bin:/bin",
            "HF_HUB_OFFLINE":"1","TRANSFORMERS_OFFLINE":"1","HF_HUB_DISABLE_TELEMETRY":"1",
            "DO_NOT_TRACK":"1","TOKENIZERS_PARALLELISM":"false","OMP_NUM_THREADS":"1",
            "VECLIB_MAXIMUM_THREADS":"2"]
        process.standardInput = incoming
        process.standardOutput = outgoing
        process.standardError = FileHandle.standardError
        try process.run()
        reading = Task { @MainActor [weak self, outgoing] in
            do {
                for try await line in outgoing.fileHandleForReading.bytes.lines {
                    guard let self, !Task.isCancelled else { return }
                    guard line.utf8.count <= 4096,
                          let row = try JSONSerialization.jsonObject(with:Data(line.utf8)) as? [String:Any] else {
                        self.failure = "model response"; return
                    }
                    if row["ready"] as? Bool == true && !self.ready { self.ready = true }
                    else { try self.received(row) }
                }
            } catch { self?.failure = "model pipe: \((error as NSError).code)" }
        }
        try await wait("offline worker startup", seconds:45) { self.ready }
    }

    private func stop() {
        reading?.cancel()
        try? incoming.fileHandleForWriting.close()
        if process.isRunning { process.terminate() }
    }

    private func showStrip() {
        strip.isSelectable = false
        strip.isEditable = false
        strip.drawsBackground = true
        strip.backgroundColor = .windowBackgroundColor
        strip.textColor = .labelColor
        strip.font = .systemFont(ofSize:16,weight:.medium)
        strip.alignment = .center
        strip.stringValue = "Qwen3  ·  本地生成对照  ·  仅显示，不写入文稿"
        strip.frame = NSRect(x:0, y:0, width:window.contentView!.bounds.width, height:32)
        strip.autoresizingMask = [.width]
        window.contentView!.addSubview(strip)
        strip.shown = { [weak self] in
            guard let self, self.waitingForDisplay, let index = self.painted else { return }
            self.waitingForDisplay = false
            guard self.live(index), self.strip.window === self.window,
                  self.window.occlusionState.contains(.visible),
                  self.strip.visibleRect.contains(self.strip.bounds), let begin = self.started[index] else {
                self.failure = "stale or hidden display"; return
            }
            self.displayed.append(index)
            self.log("DRAW edit=\(index) fromInputUs=\((self.clock-begin)/1000)")
        }
    }

    // Only a *confirmed* form input after the native bridge may request a prediction.
    // Map to the fixture index. No text, file, service or target is accepted over the pipe.
    private func register(_ index: Int) throws {
        try require(index == writes-1 && edits.indices.contains(index) && edits[index] == committed &&
                    index > acknowledged && focused, "unexpected fixture edit")
        acknowledged = index
        started[index] = clock
        if active != nil {
            if let old = pending { superseded.append(old) }
            pending = index
        } else { try send(index) }
    }

    private func send(_ index: Int) throws {
        try require(active == nil && ready && process.isRunning, "worker capacity")
        active = index
        actual.append(index)
        try incoming.fileHandleForWriting.write(contentsOf:Data("\(index)\n".utf8))
    }

    private func live(_ i: Int) -> Bool {
        i == acknowledged && i == writes-1 && edits[i] == committed && focused &&
        !control.isComposing && !editor.hasMarkedText() && editor.string == edits[i] &&
        editor.selectedRange() == NSRange(location:edits[i].utf16.count,length:0)
    }

    private func received(_ row: [String:Any]) throws {
        guard let i = row["index"] as? Int, active == i, edits.indices.contains(i),
              let raw = row["next"] as? [String], raw.count == 3,
              raw.allSatisfy({ $0.isEmpty || ($0.unicodeScalars.count == 1 &&
                   (0x3400...0x9fff).contains($0.unicodeScalars.first!.value)) }),
              let begin = started[i], let decoded = row["decodedUs"] as? Int,
              let token = row["tokenUs"] as? Int, let kept = row["reused"] as? Int else {
            throw Refusal("unbound response")
        }
        active = nil
        let visible = live(i)
        var seen = Set<String>()
        let choices = raw.filter { !$0.isEmpty && seen.insert($0).inserted }
        arrivals[i] = clock
        let text = choices.joined(separator:"   ")
        log("RESULT edit=\(i) kv=\(kept) firstTokenUs=\(token) decodedUs=\(decoded) fromInputUs=\((clock-begin)/1000) live=\(visible) options=\(text)")
        if visible && !choices.isEmpty {
            strip.stringValue = "Qwen3  ·  本地生成对照     \(text)     ·  仅显示，不写入文稿"
            painted = i
            waitingForDisplay = true
            strip.needsDisplay = true
            strip.displayIfNeeded()
        } else if !visible { expired.append(i) }
        if let next = pending {
            pending = nil
            if live(next) { try send(next) }
            else { expired.append(next) }
        }
    }

    private func invalidateDisplay() {
        if painted != nil {
            painted = nil
            waitingForDisplay = false
            strip.stringValue = "Qwen3  ·  本地生成对照  ·  仅显示，不写入文稿"
        }
    }

    private func scenes() async throws {
        showStrip()
        try await expect(edits[0])
        try await commitText(edits[0], replace:true)
        try await state(stable:true)
        try await wait("seed", seconds:15) { self.arrivals[0] != nil }
        let keys: [(String, UInt16)] = [("r",15),("e",14),("n",45),("y",16),("u",32),("a",0),("n",45)]
        for cancel in [true,false] {
            for (ch,keyCode) in keys {
                try await key(ch,keyCode,ime:true)
                try await Task.sleep(nanoseconds:55_000_000)
                try await state(stable:true,pending:true)
                try require(acknowledged==0 && actual == [0] && painted==nil, "preedit requested generation")
            }
            if cancel {
                try await key("\u{1b}",53,ime:true)
                try await wait("marked input cancellation") { !self.editor.hasMarkedText() && !self.control.isComposing }
                try await state(stable:true)
                try require(acknowledged==0 && actual == [0] && painted==nil,"cancelled composition")
                log("PASS system Pinyin cancellation, no request during marked text or on Esc")
            }
        }
        try snapshot("marked")
        try await expect(edits[1])
        try await key(" ",49,ime:true)
        try await wait("system Pinyin candidate",seconds:8) { self.displayed.contains(1) }
        try await state(stable:true)
        try snapshot("generated")
        log("PASS system Pinyin renyuan committed once and generated locally")
        for i in 2...7 {
            try await expect(edits[i])
            try await commitText(String(edits[i].suffix(1)),replace:false)
            try await wait("committed input \(i)") { self.acknowledged==i }
            try await state(stable:false)
            try await Task.sleep(nanoseconds:24_000_000)
        }
        try await wait("latest generated character",seconds:8) { self.arrivals[7] != nil }
        try await state(stable:true)
        try require(!expired.isEmpty && !superseded.isEmpty && pending==nil && active==nil &&
                    actual.last==7 && writes==8 && !displayed.contains(where:expired.contains),
                    "no evidence of bounded cancellation")
        try snapshot("latest")
        log("PASS sent=\(actual) replaced=\(superseded) discarded=\(expired) shown=\(displayed) writes=\(writes)")
        log("PASS original text, saved draft and preview contain confirmed input only")
    }

    private func consecutive() async throws {
        try await expect(edits[8])
        try await commitText(edits[8],replace:true)
        try await wait("new topic prefill",seconds:15) { self.arrivals[8] != nil }
        try await state(stable:true)
        let strokes: [[(String,UInt16)]] = [
            [("w",13),("o",31)], [("m",46),("e",14),("n",45)],
            [("j",38),("i",34),("a",0),("n",45),("g",5)],
            [("j",38),("i",34),("x",7),("u",32)],
            [("h",4),("e",14),("d",2),("u",32),("i",34)]
        ]
        for (step,keys) in strokes.enumerated() {
            let index = step + 9, count = actual.count
            try require(live(index-1), "editing previous confirmed Pinyin")
            for (letter,keyCode) in keys {
                try await key(letter,keyCode,ime:true)
                try await Task.sleep(nanoseconds:55_000_000)
                try await state(stable:true,pending:true)
                try require(acknowledged == index-1 && count == actual.count && painted == nil,
                            "uncommitted Pinyin submitted")
            }
            try await expect(edits[index])
            let keyTime = clock
            // On this clean SCIM profile men + space is 门. Select 们
            // with the system candidate shortcut, never by setting text.
            if step == 1, CommandLine.arguments.contains("--men-third") {
                try await key("3",20,ime:true)
            } else { try await key(" ",49,ime:true) }
            try await wait("Pinyin composition \(index)") { !self.editor.hasMarkedText() && !self.control.isComposing }
            try require(editor.string == edits[index], "unexpected system candidate \(index), check Pinyin profile")
            try await wait("Pinyin response \(index)",seconds:8) { self.arrivals[index] != nil }
            try await state(stable:true)
            try require(live(index) && actual.count == count+1 && actual.last == index,
                        "exactly one request per Pinyin commit")
            log("PINYIN edit=\(index) letters=\(keys.count) keyToInputUs=\((started[index]!-keyTime)/1000) displayed=\(displayed.contains(index))")
        }
        try require(displayed.contains(where: { $0 >= 9 }) && writes == edits.count, "no consecutive display")
        try snapshot("consecutive")
        log("PASS consecutive system Pinyin, three single-character and two two-character commits")
    }

    private func exercise() async throws {
        try await boot()
        try await show()
        guard let context = editor.inputContext, context === NSTextInputContext.current,
              let original = context.selectedKeyboardInputSource,
              let pinyin = context.keyboardInputSources?.first(where: { $0.hasSuffix("SCIM.ITABC") }) else {
            throw Refusal("SCIM.ITABC must already be enabled on the private guest")
        }
        var failed: Error?
        do {
            if original != pinyin { context.selectedKeyboardInputSource = pinyin }
            try await wait("cannot select existing Pinyin") { context.selectedKeyboardInputSource == pinyin }
            try await Task.sleep(nanoseconds: 450_000_000)
            try await scenes()
            try await consecutive()
        } catch { failed = error }
        // Restore on every return, including failed checks and missing offers.
        if original != pinyin && context.selectedKeyboardInputSource == pinyin {
            context.selectedKeyboardInputSource = original
        }
        for _ in 0..<100 {
            if context.selectedKeyboardInputSource == original { break }
            try? await Task.sleep(nanoseconds: 10_000_000)
        }
        let restored = context.selectedKeyboardInputSource == original
        log("prior input source restored=\(restored)")
        if let failed { throw failed }
        try require(restored, "input source was not restored")
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        Task { @MainActor in
            do {
                try await exercise()
                log("PASS Qwen3 committed input and stale response checks")
                code = 0
            } catch {
                if let refusal = error as? Refusal { log("FAIL \(refusal)") }
                else { log("FAIL framework error \((error as NSError).domain) \((error as NSError).code)") }
                if focused { try? snapshot("failure") }
            }
            stop()
            web?.configuration.userContentController.removeScriptMessageHandler(forName: "proofCommit")
            web?.configuration.userContentController.removeScriptMessageHandler(forName: "letterFormFields")
            control?.retire()
            window?.orderOut(nil)
            app.stop(nil)
            if let stop = NSEvent.otherEvent(with: .applicationDefined, location: .zero, modifierFlags: [],
                timestamp: 0, windowNumber: 0, context: nil, subtype: 0, data1: 0, data2: 0) {
                app.postEvent(stop, atStart: false)
            }
        }
    }

    static func main() {
        let directory = Bundle.main.bundleURL.deletingLastPathComponent()
        guard CommandLine.arguments.last == "--private-pr-qwen3",
              let resolved = realpath(directory.path, nil),
              { defer { free(resolved) }
                return String(cString: resolved).range(of: #"^/private/tmp/letter-Q3-local\.[A-Za-z0-9]{8}$"#, options: .regularExpression) != nil
              }(),
              FileManager.default.fileExists(atPath: "/Library/LetterPR"),
              !["LetterPerf","LetterRelease","LetterVM"].contains(where: { FileManager.default.fileExists(atPath: "/Library/" + $0) }),
              let login = CGSessionCopyCurrentDictionary() as? [String:Any],
              login["kCGSSessionOnConsoleKey"] as? Bool == true,
              login["CGSSessionScreenIsLocked"] as? Bool != true,
              let display = NSScreen.main, display.frame.width > 600 else { exit(64) }
        var size = 0
        guard sysctlbyname("hw.model", nil, &size, nil, 0) == 0, size > 0, size < 128 else { exit(64) }
        var model = [CChar](repeating: 0, count: size)
        guard sysctlbyname("hw.model", &model, &size, nil, 0) == 0, String(cString: model) == "VirtualMac2,1" else { exit(64) }
        let probe = IMEProof()
        probe.app.setActivationPolicy(.regular)
        probe.app.delegate = probe
        probe.app.run()
        exit(probe.code)
    }
}
