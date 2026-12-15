import AppKit

@objc(LetterOfficeDocument)
@MainActor final class OfficeDocument: NSDocument {
    private(set) var content = DocumentRevision()
    var initialTemplate = "", initialVariant = ""
    private var fileStamp: String?
    private(set) var saves = DocumentSaves()
    private var editor: DocumentWindow? { windowControllers.first as? DocumentWindow }
    override class var autosavesInPlace: Bool { true }
    override class var preservesVersions: Bool { true }
    override class func canConcurrentlyReadDocuments(ofType typeName: String) -> Bool { false }
    override var windowNibName: NSNib.Name? { nil }

    override func makeWindowControllers() {
        let host = DocumentWindow()
        addWindowController(host)
        host.mount()
    }
    override func read(from url: URL, ofType typeName: String) throws {
        let before = try NativeWriter.identity(url)
        let values = try url.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey])
        guard values.isRegularFile == true, let size = values.fileSize else { throw DocumentIssue.invalid }
        guard size <= DocumentData.limit else { throw DocumentIssue.tooLarge }
        let bytes = try Data(contentsOf: url)
        guard try NativeWriter.identity(url) == before else { throw DocumentIssue.replaced }
        try read(from: bytes, ofType: typeName)
        MainActor.assumeIsolated { fileStamp = before }
    }
    override func read(from data: Data, ofType typeName: String) throws {
        guard typeName == DocumentData.type else { throw DocumentIssue.invalid }
        try DocumentData.validate(data)
        guard Thread.isMainThread else { throw DocumentIssue.busy }
        try MainActor.assumeIsolated {
            guard saves.active == nil else { throw DocumentIssue.busy }
            saves = DocumentSaves()
            content.replace(data)
            editor?.reload()
        }
    }
    override func data(ofType typeName: String) throws -> Data {
        guard typeName == DocumentData.type else { throw DocumentIssue.invalid }
        return try content.contents()
    }
    func changed(_ number: Int) {
        if content.edit(number) { updateChangeCount(.changeDone);editor?.statusChanged() }
    }
    func copySource() async throws -> Data {
        if let editor {
            let version = content.generation
            let bytes = try await editor.capture(version: version)
            // The transfer count only proves how many bytes arrived. Apply
            // the same checks as reopen before replacing a recoverable file.
            guard version == content.generation else { throw DocumentIssue.changed }
            if bytes.count > DocumentData.block {
                try await Task.detached(priority: .userInitiated) {
                    try DocumentData.validate(bytes)
                }.value
            } else {
                try DocumentData.validate(bytes)
            }
            // Validation may have yielded to a newer edit.
            try content.accept(bytes, for: version)
        }
        return try content.contents()
    }

    // NSDocument already holds a coordinated file-access slot when autosave
    // calls save(to:). Resolve the editor FIRST. Inside that callback, hand the
    // frozen revision straight to super.save before returning to AppKit.
    private typealias Receipt = DocumentSaves.Receipt
    private typealias Outcome = DocumentSaves.Outcome
    private typealias Completion = (Error?) -> Void
    private struct PreparedAutosave {
        let receipt: Receipt
        var claimed = false
        var outcome = Outcome.copy  // The system may decide that no write is due.
    }
    private var prepared: PreparedAutosave?
    private var closeAfterSave: ((Bool) -> Void)?
    private var checkingClose = false

    override func autosave(
        withImplicitCancellability implicit: Bool,
        completionHandler: @escaping (Error?) -> Void
    ) {
        guard hasUnautosavedChanges else {
            completionHandler(nil)
            return
        }
        prepare(completionHandler) { [self] receipt in
            prepared = PreparedAutosave(receipt: receipt)
            startNativeAutosave(implicit, receipt: receipt, completion: completionHandler)
        }
    }

    private func startNativeAutosave(_ implicit: Bool, receipt: Receipt, completion: @escaping Completion) {
        super.autosave(withImplicitCancellability: implicit) { [self] error in
            guard let session = prepared, session.receipt == receipt else { return }
            prepared = nil
            finish(receipt, session.outcome, error, completion)
        }
    }

    override func save(
        to url: URL, ofType typeName: String, for operation: NSDocument.SaveOperationType,
        completionHandler: @escaping (Error?) -> Void
    ) {
        if let session = prepared,
            [.autosaveInPlaceOperation, .autosaveElsewhereOperation, .autosaveAsOperation].contains(operation)
        {
            guard !session.claimed, session.receipt == saves.active else {
                completionHandler(DocumentIssue.busy)
                return
            }
            prepared?.claimed = true
            persist(to: url, typeName: typeName, operation: operation, receipt: session.receipt) {
                [self] outcome, error in
                prepared?.outcome = outcome
                completionHandler(error)
            }
            return
        }
        prepare(completionHandler) { [self] receipt in
            persist(to: url, typeName: typeName, operation: operation, receipt: receipt) { [self] outcome, error in
                finish(receipt, outcome, error, completionHandler)
            }
        }
    }

    private func prepare(_ completion: @escaping Completion, then start: @escaping (Receipt) -> Void) {
        let receipt: Receipt
        do { receipt = try saves.begin(content.generation) } catch {
            completion(error)
            return
        }
        editor?.statusChanged()
        #if DOCUMENT_SESSION_FIXTURE
        WindowCheck.trace("capture for save trigger=\(receipt.generation) written=\(saves.written)")
        #endif
        Task { @MainActor in
            do {
                guard receipt.generation == content.generation else { throw DocumentIssue.changed }
                _ = try await copySource()
                guard receipt.generation == content.generation else { throw DocumentIssue.changed }
                start(receipt)
            } catch { finish(receipt, .failed, error, completion) }
        }
    }

    private func persist(
        to url: URL, typeName: String, operation: NSDocument.SaveOperationType,
        receipt: Receipt, completion: @escaping (Outcome, Error?) -> Void
    ) {
        do {
            guard receipt.generation == content.generation, !content.pending else { throw DocumentIssue.changed }
            if let current = fileURL, url.standardizedFileURL == current.standardizedFileURL,
                let stamp = fileStamp, try NativeWriter.identity(current) != stamp
            {
                throw DocumentIssue.replaced
            }
        } catch {
            completion(.failed, error)
            return
        }
        #if DOCUMENT_SESSION_FIXTURE
        WindowCheck.trace("AppKit write", operation: operation)
        #endif
        super.save(to: url, ofType: typeName, for: operation) { [self] error in
            #if DOCUMENT_SESSION_FIXTURE
            WindowCheck.trace("AppKit receipt", operation: operation)
            #endif
            if let error {
                completion(.failed, error)
                return
            }
            if operation == .saveToOperation {
                completion(.copy, nil)
                return
            }
            if operation == .autosaveElsewhereOperation {
                completion(.recovery, nil)
                return
            }
            if let current = fileURL, current.standardizedFileURL == url.standardizedFileURL {
                fileStamp = try? NativeWriter.identity(current)
                editor?.didBind()
            }
            completion(.saved, nil)
        }
    }

    private func finish(_ receipt: Receipt, _ result: Outcome, _ error: Error?, _ completion: Completion) {
        guard saves.finish(receipt, error == nil ? result : .failed) else { return }
        #if DOCUMENT_SESSION_FIXTURE
        WindowCheck.trace("result trigger=\(receipt.generation) current=\(content.generation) written=\(saves.written) error=\((error as NSError?)?.code ?? 0)")
        #endif
        if error == nil, receipt.generation != content.generation, !hasUnautosavedChanges {
            updateChangeCount(.changeDone)
        }
        editor?.statusChanged()
        let waiting = closeAfterSave
        closeAfterSave = nil
        completion(error)
        if let waiting {
            // Leave the native save callback before asking AppKit about closing.
            DispatchQueue.main.async { [self] in
                waiting(error == nil && result == .saved && content.generation == receipt.generation)
            }
        }
    }

    // Keep the editor/save decision independent of AppKit's interactive
    // close policy. Even a just-saved document may still need a system sheet.
    func preflightClose(_ reply: @escaping (Bool) -> Void) {
        // Claim the whole check, including the turn between a save completion
        // and its queued close. A second command must not replace the first.
        guard !checkingClose else {
            reply(false)
            return
        }
        checkingClose = true
        let expected = content.generation
        let complete: (Bool) -> Void = { [self] allowed in
            checkingClose = false
            reply(allowed && saves.active == nil && content.generation == expected)
        }
        func checkEditor() {
            guard let editor else {
                complete(true)
                return
            }
            editor.checkBeforeClosing(complete)
        }
        if saves.active == nil {
            checkEditor()
        } else {
            closeAfterSave = { [self] committed in
                guard committed, saves.active == nil, !hasUnautosavedChanges else {
                    complete(false)
                    return
                }
                checkEditor()
            }
        }
    }

    // A normal window close, Quit and Close All must pass through the same
    // check, including pending Word edits, PDF output and durable archive writes.
    override func canClose(
        withDelegate delegate: Any, shouldClose selector: Selector?,
        contextInfo: UnsafeMutableRawPointer?
    ) {
        preflightClose { allowed in
            if allowed {
                super.canClose(withDelegate: delegate, shouldClose: selector, contextInfo: contextInfo)
                return
            }
            guard let target = delegate as? NSObject, let selector, target.responds(to: selector) else { return }
            // The documented delegate receives a BOOL and a context pointer.
            typealias Reply =
                @convention(c) (AnyObject, Selector, NSDocument, Bool, UnsafeMutableRawPointer?) -> Void
            let callback = unsafeBitCast(target.method(for: selector), to: Reply.self)
            callback(target, selector, self, false, contextInfo)
        }
    }
    override func close() {
        editor?.dispose()
        super.close()
    }
}
