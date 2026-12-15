import Foundation

// Bundle the verified manifest with the desktop release. Opening the desktop
// app must not subscribe a new user to a hosted task pane or read any document.
enum WordAddin {
    static let id = "78b37d2c-5f3b-4546-a8b8-d24cfdaa8523"
    static let origin = "https://xxtx-top.github.io/letter-assistant/word/taskpane.html"
    enum Result { case installed, updated, current, unavailable, other, notInstalled }
    private static func version(_ data: Data) -> [Int]? {
        guard data.count < 512 * 1024, let source = String(data:data,encoding:.utf8),
              !source.contains("<!DOCTYPE"), !source.contains("<!ENTITY"),
              let root = (try? XMLDocument(data:data,options:[.nodeLoadExternalEntitiesNever]))?.rootElement(),
              root.localName == "OfficeApp",
              root.elements(forName:"Id").first?.stringValue?.lowercased() == id,
              let defaults = root.elements(forName:"DefaultSettings").first,
              defaults.elements(forName:"SourceLocation").first?.attribute(forName:"DefaultValue")?.stringValue == origin,
              let value = root.elements(forName:"Version").first?.stringValue else { return nil }
        let values = value.components(separatedBy:".")
        let parts = values.compactMap(Int.init)
        guard values.count == 4, parts.count == 4, parts.allSatisfy({ (0...65535).contains($0) }) else { return nil }
        return parts
    }

    static func sync(create: Bool) throws -> Result {
        let fm = FileManager.default
        let documents = fm.homeDirectoryForCurrentUser.appendingPathComponent("Library/Containers/com.microsoft.Word/Data/Documents",isDirectory:true)
        guard let resource = Bundle.main.url(forResource:"LetterAssistant",withExtension:"xml"),
              fm.fileExists(atPath:documents.path) else { return .unavailable }
        return try install(data:Data(contentsOf:resource),documents:documents,create:create)
    }

    static func install(data: Data, documents: URL, create: Bool) throws -> Result {
        guard let next = version(data) else { return .unavailable }
        let fm = FileManager.default
        let folder = documents.appendingPathComponent("wef",isDirectory:true)
        let target = folder.appendingPathComponent("LetterAssistant.xml")
        if !fm.fileExists(atPath:folder.path) {
            if !create { return .notInstalled }
            try fm.createDirectory(at:folder,withIntermediateDirectories:false)
        }
        let flags = try folder.resourceValues(forKeys:[.isDirectoryKey,.isSymbolicLinkKey])
        guard flags.isDirectory == true, flags.isSymbolicLink != true else { return .other }
        let exists = fm.fileExists(atPath:target.path)
        if exists {
            let v = try target.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey])
            guard v.isRegularFile == true, v.isSymbolicLink != true, let size = v.fileSize, size < 512 * 1024 else { return .other }
            let old = try Data(contentsOf:target)
            guard let previous = version(old) else { return .other }
            if old == data || next.lexicographicallyPrecedes(previous) { return .current }
            if previous == next && !create { return .current }
            try data.write(to:target,options:.atomic)
        } else {
            if !create { return .notInstalled }
            // An explicitly installed copy with a custom filename belongs to
            // its owner. Do not overwrite it or register another copy.
            for file in try fm.contentsOfDirectory(at:folder,includingPropertiesForKeys:nil) where file.pathExtension.lowercased() == "xml" {
                let v = try file.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey])
                guard v.isRegularFile == true, v.isSymbolicLink != true, (v.fileSize ?? Int.max) < 512 * 1024 else { continue }
                if let bytes = try? Data(contentsOf:file), let xml = String(data:bytes,encoding:.utf8), xml.lowercased().contains(id) { return .other }
            }
            try data.write(to:target,options:.withoutOverwriting)
        }
        guard try Data(contentsOf:target) == data else { return .unavailable }
        return exists ? .updated : .installed
    }
}
