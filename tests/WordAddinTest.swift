// No host, personal files or real Word installation are required.
import Foundation

@main struct WordAddinTest {
    static func main() throws {
        let manager = FileManager.default
        let folder = manager.temporaryDirectory.appendingPathComponent("word-test-" + UUID().uuidString)
        try manager.createDirectory(at:folder,withIntermediateDirectories:false)
        defer { try? manager.removeItem(at:folder) }
        let file = folder.appendingPathComponent("wef/LetterAssistant.xml")
        let data = try Data(contentsOf:URL(fileURLWithPath:CommandLine.arguments[1]))
        let source = String(decoding:data,as:UTF8.self)
        func check(_ expected:WordAddin.Result, create:Bool = false) throws {
            let result = try WordAddin.install(data:data,documents:folder,create:create)
            guard result == expected else { throw CocoaError(.fileReadCorruptFile) }
        }
        func version(_ v:String) -> Data {
            Data(source.replacingOccurrences(of:"<Version>[^<]+</Version>",with:"<Version>"+v+"</Version>",options:.regularExpression).utf8)
        }
        try check(.notInstalled)
        try check(.installed,create:true)
        try check(.current)
        try version("0.0.1.0").write(to:file)
        try check(.updated)
        guard try Data(contentsOf:file) == data else { throw CocoaError(.fileReadCorruptFile) }
        let newer = version("65535.0.0.0")
        try newer.write(to:file)
        try check(.current)
        guard try Data(contentsOf:file) == newer else { throw CocoaError(.fileReadCorruptFile) }
        let other = Data(source.replacingOccurrences(of:WordAddin.id,with:UUID().uuidString).utf8)
        try other.write(to:file)
        try check(.other,create:true)
        guard try Data(contentsOf:file) == other else { throw CocoaError(.fileReadCorruptFile) }
        try data.write(to:file)
        try manager.moveItem(at:file,to:file.deletingLastPathComponent().appendingPathComponent("custom.xml"))
        try check(.other,create:true)
        precondition(!manager.fileExists(atPath:file.path))
        print("Word add-in registration, upgrade, downgrade and custom manifest preservation passed")
    }
}
