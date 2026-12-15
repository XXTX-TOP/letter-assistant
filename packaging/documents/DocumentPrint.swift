import AppKit
import PDFKit

@MainActor enum DocumentPrint {
    // Reuse the identical verified PDF assembly. Never print the WKWebView,
    // create an export file, submit a job automatically or mark dispatch.
    static func operation(_ bytes: Data, pages: Int, name: String) throws -> NSPrintOperation {
        guard pages > 0, let pdf = PDFDocument(data: bytes), pdf.pageCount == pages, !pdf.isLocked,
              pdf.allowsPrinting, let page = pdf.page(at: 0) else { throw DocumentIssue.printFailed }
        let printInfo = NSPrintInfo.shared.copy() as! NSPrintInfo
        let bounds = page.bounds(for: .mediaBox)
        guard bounds.width > 0, bounds.height > 0 else { throw DocumentIssue.printFailed }
        printInfo.orientation = bounds.width > bounds.height ? .landscape : .portrait
        printInfo.jobDisposition = .spool
        guard let operation = pdf.printOperation(for: printInfo, scalingMode: .pageScaleDownToFit,
                                                 autoRotate: true) else { throw DocumentIssue.printFailed }
        operation.jobTitle = name
        operation.showsPrintPanel = true
        operation.showsProgressPanel = true
        operation.printPanel.options.formUnion([.showsPreview, .showsCopies, .showsPageRange, .showsOrientation,
                                                .showsPaperSize, .showsScaling, .showsPageSetupAccessory])
        return operation
    }
}
