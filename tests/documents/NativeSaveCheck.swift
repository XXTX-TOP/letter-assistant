// Standalone CLI. Link the real OfficeDocument, NSDocument, native identity
// check and revision model. Never link the application delegate, web view,
// picker or a live editor. The sole window controller has a nil window.
import AppKit
import Darwin

private let origin = DispatchTime.now()
private func record(_ event: String) {
    let ms = Double(DispatchTime.now().uptimeNanoseconds &- origin.uptimeNanoseconds) / 1e6
    let queue = Thread.isMainThread ? "main" : "watch"
    FileHandle.standardOutput.write(Data(String(format: "%9.2f ms [%@] %@\n", ms, queue, event).utf8))
}
private func stop(_ event: String) -> Never {
    record("FAIL " + event)
    exit(1)
}
private func verify(_ condition: Bool, _ message: String) {
    if !condition { stop(message) }
}

@MainActor enum WindowCheck {
    static var writes = 0, receipts = 0
    static var beforeWrite: (() -> Void)?
    static func trace(_ event: String, operation: NSDocument.SaveOperationType? = nil) {
        record(event + (operation.map { " op=\($0.rawValue)" } ?? ""))
        if event == "AppKit write" {
            writes += 1
            let action = beforeWrite
            beforeWrite = nil
            action?()
        }
        if event == "AppKit receipt" { receipts += 1 }
    }
}

@MainActor final class DocumentWindow: NSWindowController {
    var bytes = Data()
    var onCapture: (() -> Void)?
    var onBind: (() -> Void)?
    var onCloseCheck: (() -> Void)?
    var captures = 0
    var disposed = false
    override func loadWindow() { stop("forbidden loadWindow") }
    func mount() { stop("forbidden mount") }
    func reload() { stop("unexpected reload of the same editor") }
    func statusChanged() {}
    func didBind() {
        let action = onBind
        onBind = nil
        action?()
    }
    func dispose() { disposed = true }
    func capture(version: Int) async throws -> Data {
        let snapshot = bytes
        captures += 1
        record("capture begin version=\(version) bytes=\(snapshot.count)")
        let action = onCapture
        onCapture = nil
        action?()
        // Yield to the main queue, like WKWebView.callAsyncJavaScript. Do
        // not simulate any AppKit save, document coordination or receipt.
        await withCheckedContinuation { continuation in
            DispatchQueue.main.async { continuation.resume() }
        }
        record("capture end version=\(version)")
        return snapshot
    }
    func checkBeforeClosing(_ callback: @escaping (Bool) -> Void) {
        // The UI would wait for editor transfers and outstanding exports.
        // This CLI has neither. Never enter an interactive close path.
        verify(NSApp == nil, "unexpected application")
        let action = onCloseCheck
        onCloseCheck = nil
        action?()
        callback(true)
    }
}

@MainActor private final class CloseReply {
    private var continuation: CheckedContinuation<Bool, Never>?
    private(set) var action: Bool?
    func request(_ document: OfficeDocument) {
        record("close preflight requested generation=\(document.content.generation)")
        #if ORIGINAL_AUTOSAVE_PROBE
        stop("baseline only supports first save")
        #else
        document.preflightClose(done)
        #endif
    }
    private func done(_ allowed: Bool) {
        verify(action == nil, "duplicate close reply")
        action = allowed
        record("close preflight approved=\(allowed)")
        continuation?.resume(returning: allowed)
        continuation = nil
    }
    func wait() async -> Bool {
        if let action { return action }
        return await withCheckedContinuation { continuation = $0 }
    }
}

@MainActor private final class Draft {
    let document: OfficeDocument
    let editor: DocumentWindow
    let url: URL
    var onCompletion: (() -> Void)?
    init(_ url: URL) throws {
        self.url = url
        document = try OfficeDocument(contentsOf: url, ofType: DocumentData.type)
        editor = DocumentWindow(window: nil)
        editor.bytes = try document.content.contents()
        document.addWindowController(editor)
        try document.checkAutosavingSafety()
        verify(!document.hasUnautosavedChanges && NSApp == nil, "unexpected initial state")
        record("open clean generation=\(document.content.generation) NSApp=nil")
    }
    func edit(_ bytes: Data) {
        editor.bytes = bytes
        document.changed(document.content.generation + 1)
        record("input generation=\(document.content.generation) dirty=\(document.hasUnautosavedChanges)")
    }
    func onDisk(_ expected: Data) throws {
        verify(try Data(contentsOf: url) == expected, "recovered file bytes")
    }
    func save(implicit: Bool = false, manual: Bool = false) async -> Error? {
        let v = document.content.generation
        let start = DispatchTime.now()
        let operation = manual ? "manual" : implicit ? "implicit" : "in-place"
        record(
            "request \(operation) generation=\(v) saved=\(document.saves.written) active=\(document.saves.active != nil)"
        )
        let result: Error? = await withCheckedContinuation { c in
            var received = false
            let handler: (Error?) -> Void = { [self] error in
                verify(
                    !received && Thread.isMainThread && NSApp == nil,
                    "duplicate, off-main or interactive completion")
                received = true
                let elapsed = Double(DispatchTime.now().uptimeNanoseconds &- start.uptimeNanoseconds) / 1e6
                let code = (error as NSError?)?.code ?? 0
                record(
                    String(
                        format: "completion %@ trigger=%d current=%d written=%d error=%d elapsed=%.2fms",
                        operation, v, document.content.generation, document.saves.written, code, elapsed))
                let next = onCompletion
                onCompletion = nil
                next?()
                c.resume(returning: error)
            }
            if manual {
                document.save(to: url, ofType: DocumentData.type, for: .saveOperation, completionHandler: handler)
            } else {
                document.autosave(withImplicitCancellability: implicit, completionHandler: handler)
            }
            record("request returned to caller v=\(v)")
        }
        verify(document.saves.active == nil, "stuck save lock")
        return result
    }
    func requireSaved(implicit: Bool = false, manual: Bool = false) async throws {
        if let error = await save(implicit: implicit, manual: manual) { throw error }
    }
    func finish() {
        document.close()
        verify(editor.disposed && NSApp == nil, "dispose without UI")
    }
}

@main @MainActor struct NativeSaveCheck {
    static func main() {
        _ = origin
        guard NSApp == nil, Bundle.main.bundleIdentifier == "com.xxtx.letter-assistant.lab.autosavecheck",
            FileManager.default.currentDirectoryPath.split(separator: "/").last?.hasPrefix("la06-probe-") == true
        else { stop("requires private CLI harness") }
        let initial = try? Data(contentsOf: URL(fileURLWithPath: "working.letterdoc"))
        guard let initial else { stop("synthetic input absent") }
        let path = URL(fileURLWithPath: "working.letterdoc")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
            record("main pulse at 250ms writes=\(WindowCheck.writes) receipts=\(WindowCheck.receipts)")
        }
        DispatchQueue.global(qos: .userInitiated).asyncAfter(deadline: .now() + 4) {
            let changed = (try? Data(contentsOf: path)) != initial
            record("WALL TIMEOUT 4s diskChanged=\(changed)")
            exit(76)
        }
        Task { @MainActor in
            do { try await run(path) } catch {
                let err = error as NSError
                stop("native \(err.domain) \(err.code)")
            }
            verify(NSApp == nil && WindowCheck.writes == WindowCheck.receipts, "unmatched native receipt or UI")
            record("PASS all requested writes received callbacks NSApp=nil writes=\(WindowCheck.writes)")
            exit(0)
        }
        while true { RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.02)) }
    }
    static func modified(_ input: Data, _ note: String) throws -> Data {
        var draft = try JSONSerialization.jsonObject(with: input) as! [String: Any]
        draft["body"] = (draft["body"] as! String) + "\n" + note
        return try JSONSerialization.data(withJSONObject: draft, options: [.sortedKeys, .withoutEscapingSlashes])
    }
    static func run(_ file: URL) async throws {
        let source = try Data(contentsOf: URL(fileURLWithPath: "typed.letterdoc"))
        let a = try Draft(file)
        let mode = CommandLine.arguments.dropFirst().first ?? "--normal"
        let last = try modified(source, "第二次写入的变更。")
        if mode == "--recover-before" || mode == "--recover-after" || mode == "--recover-refusal" {
            let expected = mode == "--recover-after" ? last : source
            verify(a.editor.bytes == expected, "interrupted save lost last durable revision")
            try a.onDisk(expected)
            a.finish()
            record("PASS fresh process \(mode) full draft recovered bytes=\(expected.count)")
            return
        }
        a.edit(source)
        try await a.requireSaved()
        try a.onDisk(source)
        verify(!a.document.hasUnautosavedChanges && WindowCheck.receipts == 1, "first auto did not commit")
        record("PASS actual in-place save and read-back")
        if mode == "--first-only" {
            a.finish()
            return
        }
        if mode == "--cut-refusal" {
            // A bridge can return a complete byte count for a draft that
            // cannot be opened. Refuse it before it replaces the good file.
            let request = CloseReply()
            a.edit(Data(source.dropLast()))
            a.editor.onCapture = { request.request(a.document) }
            let failure = await a.save()
            let approved = await request.wait()
            let intact = try Data(contentsOf: file) == source
            record("invalid snapshot rejected=\(failure != nil) close=\(approved) lastIntact=\(intact)")
            guard case DocumentIssue.invalid? = failure as? DocumentIssue else {
                stop("expected an invalid snapshot error")
            }
            verify(
                !approved && intact &&
                    a.document.saves.written == 1 && a.document.hasUnautosavedChanges &&
                    WindowCheck.writes == 1 && WindowCheck.receipts == 1 && NSApp == nil,
                "unreadable draft replaced the last valid version or allowed closing")
            record("CUT after rejected snapshot before retry; last confirmed=1 NSApp=nil")
            Darwin._exit(87)
        }
        if mode == "--cut-before" || mode == "--cut-after" {
            a.edit(last)
            // Exit only this disposable process. No Swift cleanup, .close(),
            // application shutdown, broad process signalling or crash logs.
            if mode == "--cut-before" {
                WindowCheck.beforeWrite = {
                    verify(a.document.saves.written == 1 && WindowCheck.receipts == 1, "before-write marker")
                    record("CUT before second native write; last confirmed=1")
                    Darwin._exit(85)
                }
            } else {
                a.editor.onBind = {
                    verify(a.document.saves.written == 1 && WindowCheck.receipts == 2, "post-write marker")
                    record("CUT after native receipt before application completion; last confirmed=1")
                    Darwin._exit(86)
                }
            }
            try await a.requireSaved()
            stop("missed planned interruption")
        }
        verify(mode == "--normal", "unknown test case")
        try await a.requireSaved(implicit: true)
        verify(a.editor.captures == 1 && WindowCheck.receipts == 1, "unexpected clean write")

        let older = try modified(source, "较早提交")
        let newer = try modified(source, "等待回执时追加")
        a.edit(older)
        let staleClose = CloseReply()
        a.editor.onCapture = { staleClose.request(a.document) }
        a.editor.onBind = {
            // Disk write is complete, but the outer autosave callback has
            // not yet returned. Insert another edit at that exact boundary.
            record("inject newer edit before completion")
            a.edit(newer)
        }
        try await a.requireSaved(implicit: true)
        try a.onDisk(older)
        verify(!(await staleClose.wait()) && !a.editor.disposed, "late save allowed closing a dirty document")
        verify(
            a.document.saves.written == 2 && a.document.content.generation == 3 && a.document.hasUnautosavedChanges
                && a.document.isDocumentEdited, "late save cleared new input")
        try await a.requireSaved()
        try a.onDisk(newer)
        record("PASS edit before receipt stays dirty and close is declined")

        a.edit(try modified(source, "读取中被改动"))
        a.editor.onCapture = { a.edit(source) }
        let before = WindowCheck.writes
        let stale = await a.save()
        guard case DocumentIssue.changed? = stale as? DocumentIssue else { stop("stale capture accepted") }
        verify(WindowCheck.writes == before && a.document.hasUnautosavedChanges, "stale capture wrote data")
        try a.onDisk(newer)
        try await a.requireSaved(manual: true)
        try a.onDisk(source)
        record("PASS capture invalidation and manual save retry")

        let failedClose = CloseReply()
        a.edit(try modified(source, "本次写入必须失败"))
        a.editor.onCapture = { failedClose.request(a.document) }
        WindowCheck.beforeWrite = { a.edit(newer) }
        let failed = await a.save()
        let failedApproved = await failedClose.wait()
        verify(
            failed != nil && !failedApproved && a.document.hasUnautosavedChanges,
            "failed native write incorrectly allowed closing")
        try a.onDisk(source)
        // Explicit discard is confined to this synthetic fixture to simulate
        // reopening after a failed transaction. No user close is forced.
        a.finish()
        let b = try Draft(file)
        verify(b.editor.bytes == source, "reopened after failure lost last good revision")
        record("PASS native write failure, close refusal and prior revision recovered")

        b.edit(newer)
        try source.write(to: file, options: .atomic)
        let conflict = await b.save()
        guard case DocumentIssue.replaced? = conflict as? DocumentIssue else {
            stop("external replacement overwritten")
        }
        try b.onDisk(source)
        b.finish()
        record("PASS external file replacement left intact")

        let c = try Draft(file)
        c.edit(source)
        let reply = CloseReply()
        let duplicate = CloseReply()
        let reentrant = CloseReply()
        c.editor.onCapture = {
            reply.request(c.document)
            verify(reply.action == nil && !c.editor.disposed, "closed before capture completed")
            duplicate.request(c.document)
            verify(duplicate.action == false, "duplicate close replaced pending request")
        }
        c.onCompletion = {
            reentrant.request(c.document)
            verify(reentrant.action == false, "close during completion accepted twice")
        }
        try await c.requireSaved()
        verify(await reply.wait(), "clean save must resume close")
        c.finish()
        let reopened = try Draft(file)
        verify(reopened.editor.bytes == source, "close and reopen mismatch")
        try reopened.onDisk(source)
        record("PASS save while close pending, preflight, NSDocument.close and exact four-photo recovery")
        let interrupted = CloseReply()
        reopened.editor.onCloseCheck = { reopened.edit(newer) }
        interrupted.request(reopened.document)
        verify(
            !(await interrupted.wait()) && reopened.document.hasUnautosavedChanges,
            "new input during preflight allowed close")
        try reopened.onDisk(source)
        reopened.finish()
        record("PASS input during close check kept dirty")
    }
}
