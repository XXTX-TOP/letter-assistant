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
    static func signedEnvelope(_ key: Curve25519.Signing.PrivateKey, _ asset: [String:Any], _ version: String,
                               cpu: String = MacRelease.cpu, app: String = MacRelease.bundleID, damage: Bool = false) throws -> Data {
        let info:[String:Any] = ["schema":1,"version":version,"app":app,"files":[cpu:asset]]
        let bytes = try JSONSerialization.data(withJSONObject:info)
        var sig = try key.signature(for:bytes)
        if damage {sig[0] ^= 1}
        return try JSONSerialization.data(withJSONObject:["signature":sig.base64EncodedString(),"payload":bytes.base64EncodedString()])
    }
    // --offline needs neither a package nor a GitHub account. Both transports are simulated.
    static func testDownloads() throws {
        let fs = FileManager.default
        let key = Curve25519.Signing.PrivateKey()
        let release = MacRelease(installed: fs.temporaryDirectory, current: "1.0.0", publicKey: key.publicKey.rawRepresentation)
        let data = Data(repeating: 42, count: 1_000_000)
        let asset:[String:Any] = ["bytes":data.count,"sha256":SHA256.hash(data:data).map{String(format:"%02x",$0)}.joined()]
        let signed = try signedEnvelope(key, asset, "1.0.1")
        let package = "LetterAssistant-1.0.1-macOS-\(MacRelease.cpu).pkg"
        let base = "https://github.com/XXTX-TOP/letter-assistant/releases/"
        let indexURL = base + "latest/download/LetterAssistant-Updates.json"
        let packageURL = base + "download/v1.0.1/" + package
        var calls = [String]()
        func publicFile(_ url: URL, _ maximum: Int, _ timeout: TimeInterval) throws -> Data {
            calls.append(url.absoluteString)
            let index = url.absoluteString == indexURL
            try require(maximum == (index ? 8192 : data.count) && timeout == (index ? 35 : 240), "public limits")
            return index ? signed : data
        }
        func legacy(_ file: URL, _ tag: String?, _ timeout: TimeInterval) throws {
            calls.append("gh " + (tag ?? "latest"))
            try require(file.lastPathComponent == (tag == nil ? MacRelease.manifest : package), "CLI filename")
            try (tag == nil ? signed : data).write(to: file, options: .withoutOverwriting)
        }
        func checkResult(_ pair: (URL,String)?, _ expected: [String]) throws {
            guard let (folder, version) = pair else { throw TestFailure.failed("missing download") }
            defer { try? fs.removeItem(at: folder) }
            try require(version == "1.0.1" && calls == expected, "download sequence \(calls)")
            try require(try release.verified(folder).version == version, "verified download")
            calls.removeAll()
        }
        try checkResult(release.fetch(download: publicFile, fallback: legacy), [indexURL, packageURL])
        try checkResult(release.fetch(download: { url,_,_ in
            calls.append(url.absoluteString)
            throw MacRelease.Problem.download
        }, fallback: legacy), [indexURL, "gh latest", "gh v1.0.1"])
        try checkResult(release.fetch(download: { url,limit,timeout in
            let value = try publicFile(url,limit,timeout)
            if url.absoluteString == packageURL { throw MacRelease.Problem.download }
            return value
        }, fallback: legacy), [indexURL, packageURL, "gh v1.0.1"])
        // Off -> on during a check must neither revive the old download
        // nor let its late completion clear the replacement attempt.
        var session = UpdateSession()
        guard let first = session.start() else { throw TestFailure.failed("start check") }
        try require(session.start() == nil, "duplicate check")
        guard let stale = try release.fetch(attempt: first, download: publicFile, fallback: legacy) else {
            throw TestFailure.failed("late download")
        }
        session.cancel()
        guard let second = session.start() else { throw TestFailure.failed("retry after cancel") }
        try require(first.isCancelled && !session.finish(first, .success(stale)), "discard cancelled check")
        try require(!fs.fileExists(atPath: stale.0.path) && session.active === second && session.ready == nil,
                    "clean stale files without disrupting retry")
        guard let pending = try release.fetch(attempt: second, download: publicFile, fallback: legacy) else {
            throw TestFailure.failed("retry download")
        }
        try require(session.finish(second, .success(pending)) && session.start() == nil, "only one pending update")
        session.cancel()
        try require(session.takeReady() == nil && !fs.fileExists(atPath: pending.0.path), "cancel pending installation")
        calls.removeAll()
        guard let interrupted = session.start() else { throw TestFailure.failed("restart after cancellation") }
        do {
            _ = try release.fetch(attempt: interrupted, download: { _,_,_ in
                session.cancel()
                throw MacRelease.Problem.download
            }, fallback: legacy)
            throw TestFailure.failed("continued cancelled transfer")
        } catch is CancellationError {}
        try require(calls.isEmpty, "no CLI fallback after cancellation")

        for version in ["1.0.0", "0.9.9"] {
            let old = try signedEnvelope(key, asset, version)
            try require(try release.fetch(download: { _,_,_ in old }, fallback: legacy) == nil, "no upgrade")
        }
        for invalid in [try signedEnvelope(key, asset, "1.0.1", damage: true),
                        try signedEnvelope(key, asset, "1.0.1/.."), Data(repeating: 0, count: 8193)] {
            try reject("public metadata") { _ = try release.fetch(download: { _,_,_ in invalid }, fallback: legacy) }
        }
        try reject("transfer size limit") {
            _ = try release.fetch(download: { _,_,_ in throw MacRelease.Problem.signature }, fallback: legacy)
        }
        try reject("public hash") {
            _ = try release.fetch(download: { url,_,_ in
                url.absoluteString == indexURL ? signed : Data(repeating: 0, count: data.count)
            }, fallback: legacy)
        }
        try require(calls.isEmpty, "verification failures must not invoke gh")
        var temporary: URL?
        try reject("offline") {
            _ = try release.fetch(download: { _,_,_ in throw MacRelease.Problem.download }, fallback: { file,_,_ in
                temporary = file.deletingLastPathComponent()
                try signed.write(to: file)
                throw MacRelease.Problem.download
            })
        }
        try require(temporary.map { !fs.fileExists(atPath: $0.path) } == true, "failed transfer cleanup")
        try require(MacRelease.allowsRedirect(URL(string:"https://release-assets.githubusercontent.com/a")), "release CDN")
        for bad in ["http://github.com/a","https://github.com.example.org/a","https://user@github.com/a","https://github.com:444/a"] {
            try require(!MacRelease.allowsRedirect(URL(string:bad)), "rejected redirect " + bad)
        }
        print("Checked public downloads, private fallback, signed version pinning, redirects and offline cleanup.")
    }
    static func main() throws {
        let fs = FileManager.default
        let args = Array(CommandLine.arguments.dropFirst())
        try testDownloads()
        if args == ["--offline"] { return }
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
        // Resign the simulated predecessor so only the new resource policy,
        // not a broken code signature, can cause rejection as a candidate.
        let oldFace = "Contents/Resources/LetterFang.ttf"
        try Data("synthetic legacy resource".utf8).write(to:app.appendingPathComponent(oldFace))
        try MacRelease.run("/usr/bin/codesign",["--force","--sign","-",app.path])
        try MacRelease.run("/usr/bin/codesign",["--verify","--deep","--strict",app.path])
        try reject("font in signed candidate"){try MacRelease.inspect(app,version:target)}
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
            try signedEnvelope(key, asset, version ?? target, cpu: cpu, app: app, damage: damage)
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
        for old in kept {
            try require(try MacRelease.metadata(old) == initial,"retained old")
            try require(fs.fileExists(atPath:old.appendingPathComponent(oldFace).path),"intact predecessor resources")
        }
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
                print("Downloaded release matches local file byte for byte. Current app skips download.")
            }
        }
    }
}
