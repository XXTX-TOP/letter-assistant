import Cocoa
import PDFKit
@main
struct NativePDFReviewTest {
    // Synthetic PDF with two real text pages and a remote URL annotation.
    // No external asset is opened or requested.
    static func pdfBytes() -> Data {
        let alpha = "BT /F1 18 Tf 60 700 Td (Review alpha) Tj ET"
        let beta = "BT /F1 18 Tf 60 700 Td (Review beta) Tj ET"
        let objects = [
            "<< /Type /Catalog /Pages 2 0 R >>",
            "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 7 0 R >> >> /Contents 5 0 R /Annots [8 0 R] >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 7 0 R >> >> /Contents 6 0 R >>",
            "<< /Length \(alpha.utf8.count) >>\nstream\n\(alpha)\nendstream",
            "<< /Length \(beta.utf8.count) >>\nstream\n\(beta)\nendstream",
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
            "<< /Type /Annot /Subtype /Link /Rect [60 680 300 720] /A << /S /URI /URI (https://example.invalid/no-request) >> >>"
        ]
        var bytes = Data("%PDF-1.4\n".utf8)
        var offsets = [0]
        for (index, object) in objects.enumerated() {
            offsets.append(bytes.count)
            bytes.append(Data("\(index + 1) 0 obj\n\(object)\nendobj\n".utf8))
        }
        let xref = bytes.count
        bytes.append(Data("xref\n0 \(offsets.count)\n0000000000 65535 f \n".utf8))
        for offset in offsets.dropFirst() {
            bytes.append(Data(String(format: "%010d 00000 n \n", offset).utf8))
        }
        bytes.append(Data("trailer\n<< /Size \(offsets.count) /Root 1 0 R >>\nstartxref\n\(xref)\n%%EOF\n".utf8))
        return bytes
    }

    @MainActor static func main() throws {
        let supplied=URL(fileURLWithPath:ProcessInfo.processInfo.environment["TMPDIR"] ?? "",isDirectory:true).resolvingSymlinksInPath().standardizedFileURL
        let parent=supplied.deletingLastPathComponent().resolvingSymlinksInPath().standardizedFileURL
        let anchor=URL(fileURLWithPath:"/private/tmp",isDirectory:true).resolvingSymlinksInPath().standardizedFileURL
        precondition(supplied.lastPathComponent=="tmp" && parent.lastPathComponent.hasPrefix("letter-pdf-reviewed.") && parent.deletingLastPathComponent().resolvingSymlinksInPath().standardizedFileURL.path==anchor.path)
        let dir=supplied.appendingPathComponent(UUID().uuidString,isDirectory:true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: dir) }
        let url = dir.appendingPathComponent("sample.pdf")
        let bytes = pdfBytes()
        try bytes.write(to: url)
        let original = try XCTUnwrap(PDFDocument(data: bytes))
        precondition(original.pageCount == 2)
        precondition(original.page(at: 0)?.annotations.count == 1)
        let document = try NativePDFReview.readOnlyDocument(url)
        precondition(document.pageCount == 2)
        precondition(document.page(at: 0)?.annotations.isEmpty == true)
        precondition(document.page(at: 0)?.string?.contains("Review alpha") == true)
        precondition(document.page(at: 1)?.string?.contains("Review beta") == true)
        let matches = document.findString("beta", withOptions: .caseInsensitive)
        precondition(matches.count == 1 && matches[0].string?.contains("beta") == true)
        precondition(document.findString("no match", withOptions: .caseInsensitive).isEmpty)
        let output = try Data(contentsOf: url)
        precondition(output == bytes)

        let malformed = dir.appendingPathComponent("bad.pdf")
        try Data("not a PDF".utf8).write(to: malformed)
        do {
            _ = try NativePDFReview.readOnlyDocument(malformed)
            fatalError("malformed PDF accepted")
        } catch {}
        do {
            _ = try NativePDFReview.readOnlyDocument(URL(string: "https://example.invalid")!)
            fatalError("remote URL accepted")
        } catch {}
        print("PASS native PDFKit generated two-page import, annotation stripping, text search, source bytes and invalid/remote rejection; non-GUI")
    }
    static func XCTUnwrap<T>(_ optional: T?) throws -> T {
        guard let value = optional else { throw NativePDFReview.ReviewError.invalid }
        return value
    }
}
