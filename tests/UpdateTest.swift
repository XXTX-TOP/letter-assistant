// Run against a real package in a private, disposable directory. No changes to the
// actual installed app, user preferences, keychain, signing keys or document stores.
import Cocoa
import CryptoKit

@main struct UpdateTest {
    enum TestFailure: Error { case failed(String) }
    static func require(_ condition: Bool, _ name: String) throws {
        if !condition {throw TestFailure.failed(name)}
    }
    static func reject(_ name: String, _ check: () throws -> Void) throws {
        do {try check()} catch {return}
        throw TestFailure.failed("Accepted: "+name)
    }
    static func main() throws {
        let fs = FileManager.default
        let args = Array(CommandLine.arguments.dropFirst())
        guard let filename = args.first else {throw TestFailure.failed("Give a package path")}
        let file = URL(fileURLWithPath:filename).resolvingSymlinksInPath()
        let root = fs.temporaryDirectory.resolvingSymlinksInPath().appendingPathComponent("letter-test-"+UUID().uuidString)
        try fs.createDirectory(at:root,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        defer {try? fs.removeItem(at:root)}
        let app = root.appendingPathComponent(MacRelease.name)
        let backups = root.appendingPathComponent("Backups")
        let expanded = root.appendingPathComponent("Extracted")
        try MacRelease.run("/usr/sbin/pkgutil",["--expand-full",file.path,expanded.path])
        try fs.moveItem(at:expanded.appendingPathComponent("Payload/"+MacRelease.name),to:app)
        let target = try MacRelease.metadata(app)
        try MacRelease.inspect(app,version:target)
        let initial = "1.6.1"
        try MacRelease.run("/usr/bin/plutil",["-replace","CFBundleShortVersionString","-string",initial,app.appendingPathComponent("Contents/Info.plist").path])
        try MacRelease.run("/usr/bin/codesign",["--force","--sign","-",app.path])
        let package = root.appendingPathComponent(file.lastPathComponent)
        let manifest = root.appendingPathComponent(MacRelease.manifest)
        let data = try Data(contentsOf:file)
        let key = Curve25519.Signing.PrivateKey()
        let publicKey = key.publicKey.rawRepresentation
        let asset:[String:Any] = ["bytes":data.count,"sha256":SHA256.hash(data:data).map{String(format:"%02x",$0)}.joined()]
        func envelope(_ cpu:String=MacRelease.cpu, _ version:String?=nil, _ app:String=MacRelease.bundleID, damage:Bool=false) throws -> Data {
            let info:[String:Any] = ["schema":1,"version":version ?? target,"app":app,"files":[cpu:asset]]
            let bytes = try JSONSerialization.data(withJSONObject:info)
            var sig = try key.signature(for:bytes)
            if damage {sig[0] ^= 1}
            return try JSONSerialization.data(withJSONObject:["signature":sig.base64EncodedString(),"payload":bytes.base64EncodedString()])
        }
        func client(_ v:String,_ pub:Data=publicKey) -> MacRelease {
            MacRelease(installed:app,current:v,publicKey:pub)
        }
        let release = client(initial)
        let signed = try envelope()
        try require(try release.check(signed)?.version == target,"newer")
        try require(try client(target).check(signed) == nil,"equal")
        try require(try client("999999.0.0").check(signed) == nil,"downgrade")
        try require(try client("1.9.9").check(envelope(MacRelease.cpu,"1.10.0")) != nil,"numeric")
        try reject("signature"){_ = try release.check(envelope(damage:true))}
        try reject("arch"){_ = try release.check(envelope("unexpected"))}
        try reject("app"){_ = try release.check(envelope(MacRelease.cpu,nil,"other"))}
        for v in ["1","1.2","1.2.3.4","1.2.3-beta","1.02.0","+1.2.3","1.-1.3","1.2.3/..","9999999.0.0"] {
            try reject(v){_ = try release.check(envelope(MacRelease.cpu,v))}
        }
        try signed.write(to:manifest)
        try data.prefix(256).write(to:package)
        try reject("truncated"){try release.install(root,backupDirectory:backups)}
        var damaged = data
        damaged[1024] ^= 1
        try damaged.write(to:package)
        try reject("hash"){try release.install(root,backupDirectory:backups)}
        try fs.removeItem(at:package)
        try fs.createSymbolicLink(at:package,withDestinationURL:file)
        try reject("symlink"){try release.install(root,backupDirectory:backups)}
        try fs.removeItem(at:package)
        try data.write(to:package)
        try reject("stale running version"){try client("0.9.8").install(root,backupDirectory:backups)}
        try require(try MacRelease.metadata(app) == initial,"rollback")
        try fs.createDirectory(at:backups,withIntermediateDirectories:false)
        let untouched = backups.appendingPathComponent("LetterAssistant-manual.backup")
        try fs.copyItem(at:app,to:untouched)
        try release.install(root,backupDirectory:backups)
        try MacRelease.inspect(app,version:target)
        let kept = try fs.contentsOfDirectory(at:backups,includingPropertiesForKeys:nil)
        try require(kept.count == 2 && fs.fileExists(atPath:untouched.path),"backup")
        for old in kept { try require(try MacRelease.metadata(old) == initial,"retained old") }
        // A system installer can leave an app read-only while its parent
        // allows replacement. A sibling fallback must survive staging cleanup.
        let parent = root.appendingPathComponent("Shared Applications")
        let protected = parent.appendingPathComponent(MacRelease.name)
        let privateCopies = root.appendingPathComponent("Private backups")
        try fs.createDirectory(at:parent,withIntermediateDirectories:false)
        try fs.copyItem(at:untouched,to:protected)
        try fs.setAttributes([.posixPermissions:0o555],ofItemAtPath:protected.path)
        var retained: URL? = protected
        defer {
            if let old = retained {
                try? fs.setAttributes([.posixPermissions:0o755],ofItemAtPath:old.path)
            }
        }
        let protectedClient = MacRelease(installed:protected,current:initial,publicKey:publicKey)
        try protectedClient.install(root,backupDirectory:privateCopies)
        retained = nil
        try MacRelease.inspect(protected,version:target)
        let candidates = try [parent,privateCopies].flatMap {
            try fs.contentsOfDirectory(at:$0,includingPropertiesForKeys:nil)
        }.filter { $0.pathExtension == "backup" }
        try require(candidates.count == 1,"retained a single protected rollback")
        retained = candidates.first
        try require(try MacRelease.metadata(candidates[0]) == initial,"protected rollback version")
        let rights = try fs.attributesOfItem(atPath:candidates[0].path)[.posixPermissions] as? NSNumber
        try require(rights?.intValue == 0o555,"preserved predecessor permissions")
        try require(try fs.contentsOfDirectory(atPath:parent.path).allSatisfy {
            $0 == MacRelease.name || $0.hasSuffix(".backup")
        },"removed staging")
        print("Checked replacement \(initial) -> \(target) \(MacRelease.cpu), backup, version ordering and rejection of damaged packages.")
        if args.contains("--release") || args.contains("--online") {
            let keyURL = app.appendingPathComponent("Contents/Resources/update-ed25519.pub")
            let text = try String(contentsOf:keyURL,encoding:.ascii)
            guard let pub = Data(base64Encoded:text.trimmingCharacters(in:.whitespacesAndNewlines)) else {throw TestFailure.failed("key")}
            let old = client(initial,pub)
            let tag = try old.verified(file.deletingLastPathComponent())
            try require(tag.version == target,"release signature")
            print("Checked signed release manifest and package with embedded public key.")
            if args.contains("--online") {
                guard let (f,v) = try old.fetch() else {throw TestFailure.failed("latest")}
                defer {try? fs.removeItem(at:f)}
                try require(v == target,"download")
                try require(try Data(contentsOf:f.appendingPathComponent(tag.package)) == data,"download bytes")
                try require(try client(target,pub).fetch() == nil,"already latest")
                print("Private release found and downloaded, matches local file byte for byte. Current app skips download.")
            }
        }
    }
}
