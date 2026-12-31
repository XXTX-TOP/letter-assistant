import Cocoa
import PDFKit
import UniformTypeIdentifiers

// The viewer is deliberately separate from the editor/export pipeline.
// Its in-memory document has no interactive annotations or original catalog;
// original bytes are never serialized, written, archived or transmitted.
@MainActor
final class NativePDFReview: NSObject, NSWindowDelegate, PDFViewDelegate {
    static let maxBytes = 100 * 1024 * 1024
    static let maxPages = 1000
    enum ReviewError: Error { case invalid, limit, protected }
    private(set) var window: NSWindow?
    let view = ReviewPDFView(frame: .zero)
    private let pageLabel = NSTextField(labelWithString: "")
    private let status = NSTextField(labelWithString: "")
    let search = NSSearchField(frame: .zero)
    private var found: PDFSelection?
    private var lastQuery = ""
    private let selectURL: (() -> URL?)?

    // Optional selector is used only by the native synthetic fixture.
    init(selectURL: (() -> URL?)? = nil) {
        self.selectURL = selectURL
        super.init()
        view.delegate = self
        view.displayMode = .singlePageContinuous
        view.displayDirection = .vertical
        view.autoScales = true
        NotificationCenter.default.addObserver(self, selector: #selector(pageChanged(_:)),
            name: .PDFViewPageChanged, object: view)
    }

    @discardableResult
    func installMenu(_ menu: NSMenu) -> NSMenuItem {
        let open = menu.addItem(withTitle: "打开本地 PDF 复核…",
                                   action: #selector(openPDF(_:)), keyEquivalent: "")
        open.target = self
        return open
    }

    static func readOnlyDocument(_ url: URL) throws -> PDFDocument {
        guard url.isFileURL else { throw ReviewError.invalid }
        let properties = try url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
        guard properties.isRegularFile == true, let size = properties.fileSize,
              size > 0 else { throw ReviewError.invalid }
        guard size <= maxBytes else { throw ReviewError.limit }
        let file = try FileHandle(forReadingFrom: url)
        defer { try? file.close() }
        var data = Data()
        while let chunk = try file.read(upToCount: 1024 * 1024), !chunk.isEmpty {
            guard data.count <= maxBytes - chunk.count else { throw ReviewError.limit }
            data.append(chunk)
        }
        return try sanitized(data)
    }

    private static func sanitized(_ data: Data) throws -> PDFDocument {
        guard data.count > 0, data.count <= maxBytes else { throw ReviewError.limit }
        guard let original = PDFDocument(data: data) else { throw ReviewError.invalid }
        guard !original.isEncrypted, !original.isLocked else { throw ReviewError.protected }
        let count = original.pageCount
        guard count > 0 else { throw ReviewError.invalid }
        guard count <= maxPages else { throw ReviewError.limit }

        // New catalog, static page content only. In-memory annotations are
        // removed before display, including forms, links and remote actions.
        // Do not show this as a signature verifier or annotated original.
        let copy = PDFDocument()
        for index in 0..<count {
            guard let page = original.page(at: index) else { throw ReviewError.invalid }
            for annotation in page.annotations { page.removeAnnotation(annotation) }
            copy.insert(page, at: index)
        }
        guard copy.pageCount == count else { throw ReviewError.invalid }
        return copy
    }

    var diagnostic: ((StaticString)->Void)?
    var didOpenLocal: ((URL)->Void)?
    func presentApproved(_ bytes: Data) throws {
        diagnostic?("start")
        do {
            let document = try Self.sanitized(bytes)
            show(document)
            diagnostic?("ok")
        } catch {
            diagnostic?("invalid")
            throw error
        }
    }
    @objc func openPDF(_ sender: Any?) {
        let chosen: URL?
        if let selectURL {
            chosen = selectURL()
        } else {
            let panel = NSOpenPanel()
            panel.title = "选择需要复核的 PDF"
            panel.allowedContentTypes = [.pdf]
            panel.canChooseDirectories = false
            panel.canChooseFiles = true
            panel.allowsMultipleSelection = false
            panel.resolvesAliases = false
            chosen = panel.runModal() == .OK ? panel.url : nil
        }
        guard let chosen else { diagnostic?("picker");return }
        diagnostic?("start")
        do {
            let document = try Self.readOnlyDocument(chosen)
            show(document)
            diagnostic?("ok")
            didOpenLocal?(chosen)
        } catch {
            switch error {
            case ReviewError.limit: diagnostic?("limit")
            case ReviewError.protected: diagnostic?("invalid")
            default: diagnostic?("read")
            }
            let alert = NSAlert()
            alert.messageText = "无法打开 PDF"
            switch error {
            case ReviewError.protected: alert.informativeText = "此查看器不打开加密或受保护的 PDF。"
            case ReviewError.limit: alert.informativeText = "本次复核支持不超过 100 MB、1000 页的 PDF。"
            default: alert.informativeText = "请选择可读取的有效本地 PDF 文件。"
            }
            alert.runModal()
        }
    }

    private func button(_ title: String, _ action: Selector) -> NSButton {
        NSButton(title: title, target: self, action: action)
    }

    private func show(_ document: PDFDocument) {
        if window == nil {
            let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 930, height: 730),
                styleMask: [.titled, .closable, .miniaturizable, .resizable],
                backing: .buffered, defer: false)
            w.title = "PDF 复核（只读）"
            w.minSize = NSSize(width: 720, height: 460)
            w.isReleasedWhenClosed = false
            w.delegate = self
            let root = NSView()
            w.contentView = root
            let controls = NSStackView(views: [
                button("上一页", #selector(previousPage(_:))), pageLabel,
                button("下一页", #selector(nextPage(_:))),
                button("缩小", #selector(zoomOut(_:))),
                button("放大", #selector(zoomIn(_:))),
                button("适合页面", #selector(fit(_:)))
            ])
            controls.orientation = .horizontal
            controls.spacing = 8
            search.placeholderString = "查找正文文字（不含扫描图像）"
            search.target = self
            search.action = #selector(findNext(_:))
            search.sendsWholeSearchString = true
            search.widthAnchor.constraint(greaterThanOrEqualToConstant: 220).isActive = true
            let find = NSStackView(views: [search, button("上一处", #selector(findPrevious(_:))),
                                          button("下一处", #selector(findNext(_:))), status])
            find.orientation = .horizontal
            find.spacing = 8
            let note = NSTextField(labelWithString: "仅核对页面正文；不显示批注、表单及签章控件，不执行链接或校验电子签名。")
            note.textColor = .secondaryLabelColor
            for child in [controls, find, note, view] as [NSView] {
                child.translatesAutoresizingMaskIntoConstraints = false
                root.addSubview(child)
            }
            NSLayoutConstraint.activate([
                controls.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: 14),
                controls.topAnchor.constraint(equalTo: root.topAnchor, constant: 10),
                controls.trailingAnchor.constraint(lessThanOrEqualTo: root.trailingAnchor, constant: -14),
                find.leadingAnchor.constraint(equalTo: controls.leadingAnchor),
                find.topAnchor.constraint(equalTo: controls.bottomAnchor, constant: 8),
                find.trailingAnchor.constraint(lessThanOrEqualTo: root.trailingAnchor, constant: -14),
                note.leadingAnchor.constraint(equalTo: controls.leadingAnchor),
                note.topAnchor.constraint(equalTo: find.bottomAnchor, constant: 8),
                note.trailingAnchor.constraint(lessThanOrEqualTo: root.trailingAnchor, constant: -14),
                view.topAnchor.constraint(equalTo: note.bottomAnchor, constant: 8),
                view.leadingAnchor.constraint(equalTo: root.leadingAnchor),
                view.trailingAnchor.constraint(equalTo: root.trailingAnchor),
                view.bottomAnchor.constraint(equalTo: root.bottomAnchor)
            ])
            window = w
            w.center()
        }
        reset()
        view.document = document
        fit(nil)
        if let page = document.page(at: 0) { view.go(to: page) }
        pageChanged(nil)
        window?.makeKeyAndOrderFront(nil)
    }

    private func reset() {
        found = nil
        lastQuery = ""
        search.stringValue = ""
        status.stringValue = ""
        view.setCurrentSelection(nil, animate: false)
        view.document = nil
    }

    func windowWillClose(_ notification: Notification) { reset(); pageChanged(nil) }

    @objc func pageChanged(_ note: Notification?) {
        let count = view.document?.pageCount ?? 0
        let index = view.currentPage.flatMap { view.document?.index(for: $0) } ?? -1
        pageLabel.stringValue = "\(index >= 0 && index < count ? index + 1 : 0) / \(count)"
    }

    @objc func previousPage(_ sender: Any?) { view.goToPreviousPage(sender); pageChanged(nil) }
    @objc func nextPage(_ sender: Any?) { view.goToNextPage(sender); pageChanged(nil) }
    @objc func zoomIn(_ sender: Any?) { if view.canZoomIn { view.zoomIn(sender) } }
    @objc func zoomOut(_ sender: Any?) { if view.canZoomOut { view.zoomOut(sender) } }
    @objc func fit(_ sender: Any?) { view.autoScales = false; view.autoScales = true }
    @objc func findNext(_ sender: Any?) { find(backwards: false) }
    @objc func findPrevious(_ sender: Any?) { find(backwards: true) }

    private func find(backwards: Bool) {
        guard let document = view.document else { return }
        let query = search.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        if query != lastQuery { found = nil; lastQuery = query }
        guard !query.isEmpty else {
            found = nil
            view.setCurrentSelection(nil, animate: false)
            status.stringValue = ""
            return
        }
        let options: NSString.CompareOptions = backwards ? [.caseInsensitive, .backwards] : [.caseInsensitive]
        let result = document.findString(query, fromSelection: found, withOptions: options)
            ?? (found == nil ? nil : document.findString(query, fromSelection: nil, withOptions: options))
        found = result
        view.setCurrentSelection(result, animate: false)
        if let result {
            view.go(to: result)
            pageChanged(nil)
        }
        status.stringValue = result == nil ? "未找到文字" : "已定位匹配项"
    }

    // Deliberately never hand URL or remote GoTo actions to the workspace.
    nonisolated func pdfViewWillClick(onLink sender: PDFView, with url: URL) {}
    nonisolated func pdfViewOpenPDF(_ sender: PDFView, forRemoteGoToAction action: PDFActionRemoteGoTo) {}
}

final class ReviewPDFView: PDFView {
    // Additional defense for any action offered by the framework.
    override func perform(_ action: PDFAction) {}
}
