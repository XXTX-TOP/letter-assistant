#if LETTER_TEST_FIXTURES
import AppKit
import ImageIO
import PDFKit
import zlib

// Single, isolated command-line fixture. No NSApplication, user documents or production registry.
@main @MainActor
struct NativeFileCheck {
    private static func require(_ condition: Bool, _ name: String) {
        if !condition { print("FAIL", name); exit(1) }
    }

    private static func denied(_ name: String, _ work: () async throws -> Void) async {
        do { try await work(); require(false, name) } catch {}
    }

    static func main() async {
        let fs = FileManager.default
        let root = fs.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        do {
            try fs.createDirectory(at: root, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
            defer { try? fs.removeItem(at: root) }
            let folder = root.appendingPathComponent("private", isDirectory: true)
            func source(_ name: String, _ data: Data) throws -> URL {
                let file = root.appendingPathComponent(name)
                try data.write(to: file, options: .withoutOverwriting)
                return file
            }
            let service = CenterLocalFiles(testDirectory: folder)
            let sample = Data("合成文本".utf8)
            let file = try source("合成稿.TXT", sample)
            try await service.preflight(file)
            require(!fs.fileExists(atPath: folder.path), "preflight persisted access")
            let first = try await service.record(file)
            let id = first["uuid"] as! String
            require(Set(first.keys) == ["uuid", "title", "format", "modified", "missing"] &&
                    first["title"] as? String == "合成稿.TXT" && first["format"] as? String == "txt" &&
                    UUID(uuidString: id)?.uuidString.lowercased() == id && first["missing"] as? Bool == false &&
                    (first["modified"] as? Int ?? 0) > 0, "public projection")
            require(try await service.record(file)["uuid"] as? String == id, "deduplication")
            require(await service.check(id), "availability")
            require(await service.thumbnail(id) == nil, "no artificial page")
            let saved = CenterLocalFiles(testDirectory: folder)
            require(try Data(contentsOf: await saved.resolve(id)) == sample, "reopen private bookmark")
            let registry = try fs.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
            require(registry.count == 1, "bounded transaction")
            for (path, mode) in [(folder, 0o700), (registry[0], 0o600)] {
                let attributes = try fs.attributesOfItem(atPath: path.path)
                require((attributes[.posixPermissions] as? NSNumber)?.intValue == mode, "private registry modes")
            }
            for rejected in [file.path, file.absoluteString, "x-" + id, " " + id, "00000000-0000-0000-0000-000000000000"] {
                await denied("identifier") { _ = try await service.resolve(rejected) }
            }
            require(!service.keepOnly(["x-" + id]), "malformed prune")
            require(await service.check(id), "bad cleanup must not revoke")
            let unsupported = try source("unsupported.html", sample)
            let oversized = try source("large.md", Data(repeating: 1, count: 512 * 1024 + 1))
            let link = root.appendingPathComponent("alias.txt")
            try fs.createSymbolicLink(at: link, withDestinationURL: file)
            let cloud = root.appendingPathComponent("CloudStorage", isDirectory: true)
            try fs.createDirectory(at: cloud, withIntermediateDirectories: false)
            let providerItem = cloud.appendingPathComponent("placeholder.txt")
            try sample.write(to: providerItem)
            let folderLink = root.appendingPathComponent("linked", isDirectory: true)
            let redirected = CenterLocalFiles(testDirectory: folderLink.appendingPathComponent("unintended", isDirectory: true))
            try fs.createSymbolicLink(at: folderLink, withDestinationURL: root)
            await denied("redirected registry") { _ = try await redirected.record(file) }
            require(!fs.fileExists(atPath: root.appendingPathComponent("unintended").path), "wrote through a symlink")
            let unsafeRegistry = CenterLocalFiles(testDirectory: folderLink)
            try await unsafeRegistry.preflight(file)
            await denied("unsafe registry blocks persistence only") { _ = try await unsafeRegistry.record(file) }
            for bad in [unsupported, oversized, link, providerItem, folderLink.appendingPathComponent(file.lastPathComponent),
                        URL(string: "file://nonlocal.invalid/sample.txt")!, URL(string: "https://example.invalid/test.txt")!] {
                await denied("unsupported source") { try await service.preflight(bad) }
            }
            print("PASS local files: panel gate, redacted metadata, strict UUID, local-only, private reopen")

            try await service.preflight(file)
            let twin = try source("identical.txt", sample)
            _ = try fs.replaceItemAt(file, withItemAt: twin)
            await denied("swap during import") { _ = try await service.record(file) }
            await denied("same path changed identity") { _ = try await saved.resolve(id) }
            require(!(await saved.check(id)), "same-path alias")
            let fresh = try await service.record(file)["uuid"] as! String
            require(fresh != id, "fresh authorization")
            try Data("同长更改".utf8).write(to: file)
            await denied("changed in place") { _ = try await service.resolve(fresh) }
            let moved = try source("original.json", Data("{}".utf8))
            let movedID = try await service.record(moved)["uuid"] as! String
            try fs.moveItem(at: moved, to: root.appendingPathComponent("elsewhere.json"))
            await denied("must not follow moved file") { _ = try await service.resolve(movedID) }
            print("PASS local files: switched identity, changed content and moved originals rejected")

            let pdfBytes = makePDF()
            let pdf = try source("synthetic.pdf", pdfBytes)
            let pdfID = try await service.record(pdf)["uuid"] as! String
            let sheet = await service.thumbnail(pdfID)
            require(sheet?.size == NSSize(width: 480, height: 240), "first PDF page dimensions")
            require(pixelIsRed(sheet), "first PDF page content")
            let rotated = PDFDocument(data: pdfBytes)!
            rotated.page(at: 0)!.rotation = 90
            let rotatedURL = try source("rotated.pdf", rotated.dataRepresentation()!)
            let rotatedID = try await service.record(rotatedURL)["uuid"] as! String
            let portrait = await service.thumbnail(rotatedID)
            require(portrait?.size == NSSize(width: 240, height: 480) && pixelIsRed(portrait), "rotated PDF page")
            let invalidPDF = try source("empty.pdf", Data("%PDF-invalid".utf8))
            let invalidID = try await service.record(invalidPDF)["uuid"] as! String
            require(await service.thumbnail(invalidID) == nil, "damaged PDF")
            let thumb = makePNG()
            var wordIDs: [String] = []
            for (name, compressed) in [("synthetic.docx", true), ("template.dotx", false)] {
                let doc = try source(name, package(thumb, compressed: compressed))
                let uuid = try await service.record(doc)["uuid"] as! String
                let image = await service.thumbnail(uuid)
                require(image?.size == NSSize(width: 240, height: 480) && pixelIsRed(image), "static thumbnail")
                wordIDs.append(uuid)
            }
            for (i, bad) in [package(thumb, member: "word/media/image1.png"),
                             package(thumb, member: "../docProps/thumbnail.png"),
                             package(thumb, badCRC: true), package(thumb).dropLast(),
                             package(Data("<svg/>".utf8))].enumerated() {
                let doc = try source("invalid\(i).docx", Data(bad))
                let uuid = try await service.record(doc)["uuid"] as! String
                require(await service.thumbnail(uuid) == nil, "invalid thumbnail")
            }
            try pdfBytes.write(to: pdf, options: .atomic)
            require(await service.thumbnail(pdfID) == nil, "cached page of swapped file")
            print("PASS local files: PDF first page, stored and deflated Word previews, invalid data, cache invalidation")

            require(service.forget(wordIDs[0]), "forget")
            require(!(await service.check(wordIDs[0])), "revoke one")
            require(service.keepOnly([wordIDs[1]]), "keep favorite")
            let reopened = CenterLocalFiles(testDirectory: folder)
            require(await reopened.check(wordIDs[1]), "favorite persists")
            require(!(await reopened.check(wordIDs[0])), "removed access stays removed")
            require(reopened.keepOnly([]), "clear all")
            let empty = CenterLocalFiles(testDirectory: folder)
            require(!(await empty.check(wordIDs[1])), "reopen after clear")
            require(try Data(contentsOf: pdf) == pdfBytes, "source PDF preserved")
            require(try Data(contentsOf: root.appendingPathComponent("template.dotx")) == package(thumb, compressed: false),
                    "source package preserved")
            print("PASS local files: selective and full cleanup, byte-identical originals")
        } catch {
            print("FAIL local file fixture", type(of: error))
            exit(1)
        }
    }

    private static func makePDF() -> Data {
        let output = NSMutableData()
        var rect = CGRect(x: 0, y: 0, width: 400, height: 200)
        let canvas = CGContext(consumer: CGDataConsumer(data: output)!, mediaBox: &rect, nil)!
        for red in [true, false] {
            canvas.beginPage(mediaBox: &rect)
            canvas.setFillColor(red: red ? 1 : 0, green: 0, blue: red ? 0 : 1, alpha: 1)
            canvas.fill(rect)
            canvas.endPage()
        }
        canvas.closePDF()
        return output as Data
    }

    private static func makePNG() -> Data {
        let context = CGContext(data: nil, width: 32, height: 64, bitsPerComponent: 8, bytesPerRow: 0,
                                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        context.setFillColor(red: 1, green: 0, blue: 0, alpha: 1)
        context.fill(CGRect(x: 0, y: 0, width: 32, height: 64))
        let output = NSMutableData()
        let dst = CGImageDestinationCreateWithData(output, "public.png" as CFString, 1, nil)!
        CGImageDestinationAddImage(dst, context.makeImage()!, nil)
        precondition(CGImageDestinationFinalize(dst))
        return output as Data
    }

    private static func pixelIsRed(_ image: NSImage?) -> Bool {
        guard let cg = image?.cgImage(forProposedRect: nil, context: nil, hints: nil),
              let ctx = CGContext(data: nil, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
        else { return false }
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: 1, height: 1))
        guard let bytes = ctx.data?.assumingMemoryBound(to: UInt8.self) else { return false }
        return bytes[0] > 200 && bytes[1] < 50 && bytes[2] < 50
    }

    // ZIP parser fixtures only. No Word process or full-fidelity document is required.
    private static func package(_ thumb: Data, compressed: Bool = true,
                                member: String = "docProps/thumbnail.png", badCRC: Bool = false) -> Data {
        func short(_ n: Int) -> Data {
            withUnsafeBytes(of: UInt16(truncatingIfNeeded: n).littleEndian) { Data($0) }
        }
        func long(_ n: Int) -> Data {
            withUnsafeBytes(of: UInt32(truncatingIfNeeded: n).littleEndian) { Data($0) }
        }
        var out = Data(), directory = Data()
        for (name, raw) in [("[Content_Types].xml", Data("<Types/>".utf8)),
                            ("word/document.xml", Data("<document/>".utf8)), (member, thumb)] {
            let deflated = name == member && compressed
            var packed = raw
            if deflated {
                var bound = compressBound(uLong(raw.count))
                var buffer = Data(count: Int(bound))
                let status = buffer.withUnsafeMutableBytes { dest in
                    raw.withUnsafeBytes { source in
                        compress(dest.bindMemory(to: UInt8.self).baseAddress, &bound,
                                 source.bindMemory(to: UInt8.self).baseAddress, uLong(raw.count))
                    }
                }
                precondition(status == Z_OK)
                packed = buffer.subdata(in: 2..<(Int(bound) - 4))
            }
            var crc = Int(raw.withUnsafeBytes { crc32(0, $0.bindMemory(to: UInt8.self).baseAddress, uInt(raw.count)) })
            if badCRC && name == member { crc ^= 1 }
            let offset = out.count
            var common = short(20) + short(0) + short(deflated ? 8 : 0) + long(0)
            common += long(crc) + long(packed.count) + long(raw.count) + short(name.utf8.count) + short(0)
            out += long(0x04034b50) + common + Data(name.utf8) + packed
            directory += long(0x02014b50) + short(20) + common + Data(repeating: 0, count: 10)
            directory += long(offset) + Data(name.utf8)
        }
        let end = long(0x06054b50) + long(0) + short(3) + short(3) + long(directory.count) + long(out.count) + short(0)
        return out + directory + end
    }
}
#endif
