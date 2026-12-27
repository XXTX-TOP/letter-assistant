// Run against a real package in a private, disposable directory. No changes to the
// actual installed app, user preferences, keychain, signing keys or document stores.
import Cocoa
import CryptoKit
import MachO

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
                               cpu: String = MacRelease.cpu, app: String = MacRelease.bundleID, damage: Bool = false,
                               architectures: [String]? = nil, schema: Int = 2,
                               minimum: Any? = "26.0", extra: Bool = false) throws -> Data {
        var files = [String: [String: Any]]()
        for arch in architectures ?? [cpu] { files[arch] = asset }
        var info:[String:Any] = ["schema":schema,"version":version,"app":app,"files":files]
        info["minimumSystemVersion"] = minimum
        if extra { info["url"] = "unexpected" }
        let bytes = try JSONSerialization.data(withJSONObject:info,options:[.sortedKeys])
        var sig = try key.signature(for:bytes)
        if damage {sig[0] ^= 1}
        return try JSONSerialization.data(withJSONObject:["signature":sig.base64EncodedString(),"payload":bytes.base64EncodedString()])
    }
    // Only synthetic, inert Mach-O headers. Never run or sign the fixtures.
    static func testExecutables() throws {
        let fs = FileManager.default
        let root = fs.temporaryDirectory.resolvingSymlinksInPath().appendingPathComponent(UUID().uuidString)
        let app = root.appendingPathComponent(MacRelease.name)
        let bin = app.appendingPathComponent("Contents/MacOS")
        try fs.createDirectory(at:root,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        defer { try? fs.removeItem(at:root) }
        try fs.createDirectory(at:bin,withIntermediateDirectories:true)
        func image(_ cpu: cpu_type_t, kind: UInt32 = UInt32(MH_EXECUTE)) -> Data {
            var header = mach_header_64()
            header.magic = MH_MAGIC_64
            header.cputype = cpu
            header.cpusubtype = cpu == CPU_TYPE_ARM64 ? CPU_SUBTYPE_ARM64_ALL : CPU_SUBTYPE_X86_64_ALL
            header.filetype = kind
            header.ncmds = 1
            header.sizeofcmds = UInt32(MemoryLayout<build_version_command>.size)
            var command = build_version_command()
            command.cmd = UInt32(LC_BUILD_VERSION)
            command.cmdsize = header.sizeofcmds
            command.platform = UInt32(PLATFORM_MACOS)
            return withUnsafeBytes(of:&header) { Data($0) } + withUnsafeBytes(of:&command) { Data($0) }
        }
        let arm = image(CPU_TYPE_ARM64)
        let main = bin.appendingPathComponent("LetterAssistant")
        let peer = bin.appendingPathComponent("LetterPeer")
        func write(_ file: URL, _ bytes: Data) throws {
            try bytes.write(to:file,options:.atomic)
            try fs.setAttributes([.posixPermissions:0o755],ofItemAtPath:file.path)
        }
        func rejected(_ reason: String) throws {
            do { try MacRelease.checkExecutables(app) }
            catch MacRelease.Problem.package { return }
            throw TestFailure.failed("accepted executable: " + reason)
        }
        try write(main,arm)
        try rejected("missing LetterPeer")
        try write(peer,arm)
        try MacRelease.checkExecutables(app)
        for file in [peer,main] {
            try write(file,image(CPU_TYPE_X86_64))
            try rejected("Intel " + file.lastPathComponent)
            try write(file,image(CPU_TYPE_ARM64,kind:UInt32(MH_DYLIB)))
            try rejected("library")
            try write(file,Data([0xca,0xfe,0xba,0xbe]) + arm.dropFirst(4))
            try rejected("fat header")
            try write(file,arm.dropLast())
            try rejected("truncated commands")
            try write(file,arm)
            try fs.setAttributes([.posixPermissions:0o644],ofItemAtPath:file.path)
            try rejected("non-executable")
            try fs.removeItem(at:file)
            try rejected("missing " + file.lastPathComponent)
            try fs.createSymbolicLink(at:file,withDestinationURL:file == main ? peer : main)
            try rejected("linked " + file.lastPathComponent)
            try fs.removeItem(at:file)
            try write(file,arm)
            try MacRelease.checkExecutables(app)
        }
        let moved = root.appendingPathComponent("moved")
        for dir in [bin,app.appendingPathComponent("Contents"),app] {
            try fs.moveItem(at:dir,to:moved)
            try fs.createSymbolicLink(at:dir,withDestinationURL:moved)
            try rejected("linked " + dir.lastPathComponent)
            try fs.removeItem(at:dir)
            try fs.moveItem(at:moved,to:dir)
            try MacRelease.checkExecutables(app)
        }
        print("Checked both arm64 executables, missing helpers, wrong images and linked paths.")
    }
    static func testSetupLayout() throws {
        let fs = FileManager.default
        let root = fs.temporaryDirectory.resolvingSymlinksInPath().appendingPathComponent(UUID().uuidString)
        let transition = "LetterAssistant-1.6.18-macOS-arm64-Setup.pkg"
        try require(try setupVersion(transition,published:false) == "1.6.18","PR transition")
        try reject("transition release") { _ = try setupVersion(transition,published:true) }
        try require(try setupVersion("LetterAssistant-1.6.19-macOS-arm64-Setup.pkg",published:true) == "1.6.19","release")
        for bad in ["1.6.19-macOS-arm64.pkg","1.6.19-macOS-x86_64-Setup.pkg","1.6.17-macOS-arm64-Setup.pkg",
                    "01.6.19-macOS-arm64-Setup.pkg"] {
            try reject("invalid input "+bad) { _ = try setupVersion("LetterAssistant-"+bad,published:false) }
        }
        let expanded = root.appendingPathComponent("expanded")
        let core = expanded.appendingPathComponent("LetterAssistant-1.6.19-macOS-arm64.pkg")
        let payload = core.appendingPathComponent("Payload")
        let app = payload.appendingPathComponent(MacRelease.name)
        try fs.createDirectory(at:root,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        defer {try? fs.removeItem(at:root)}
        try fs.createDirectory(at:app,withIntermediateDirectories:true)
        try fs.createDirectory(at:expanded.appendingPathComponent("Resources"),withIntermediateDirectories:false)
        try Data([1]).write(to:core.appendingPathComponent("Bom"))
        let dist = expanded.appendingPathComponent("Distribution")
        let info = core.appendingPathComponent("PackageInfo")
        let component = #"<pkg-info identifier="com.xxtx.letter-assistant" version="1.6.19" install-location="/Applications"/>"#
        let wrapper = """
        <installer-gui-script>
          <pkg-ref id="com.xxtx.letter-assistant"><bundle-version/></pkg-ref>
          <options hostArchitectures="arm64"/>
          <pkg-ref id="com.xxtx.letter-assistant" version="1.6.19">#LetterAssistant-1.6.19-macOS-arm64.pkg</pkg-ref>
          <volume-check><allowed-os-versions><os-version min="26.0"/></allowed-os-versions></volume-check>
        </installer-gui-script>
        """
        try Data(wrapper.utf8).write(to:dist)
        try Data(component.utf8).write(to:info)
        func locate() throws -> URL { try MacRelease.setupApp(expanded,version:"1.6.19") }
        try require(try locate().path == app.path,"strict Setup path")
        for (file,xml,from,to) in [
            (info,component,"com.xxtx.letter-assistant","other"), (info,component,"1.6.19","1.6.18"),
            (info,component,"/Applications","/tmp"), (dist,wrapper,"#LetterAssistant","#Other"),
            (dist,wrapper,"com.xxtx.letter-assistant","other"), (dist,wrapper,"version=\"1.6.19\"","version=\"1.6.18\""),
            (dist,wrapper,"hostArchitectures=\"arm64\"","hostArchitectures=\"x86_64\""),
            (dist,wrapper,"26.0","11.0"), (dist,wrapper,"min=","max=\"27.0\" min=")
        ] {
            try Data(xml.replacingOccurrences(of:from,with:to).utf8).write(to:file)
            try reject("inconsistent " + from) { _ = try locate() }
            try Data(xml.utf8).write(to:file)
        }
        try reject("flat package") { _ = try MacRelease.setupApp(core,version:"1.6.19") }
        try reject("wrong inner name") { _ = try MacRelease.setupApp(expanded,version:"1.6.20") }
        for extra in [expanded.appendingPathComponent("other.pkg"), core.appendingPathComponent("Scripts"),
                      payload.appendingPathComponent("extra.app")] {
            try fs.createDirectory(at:extra,withIntermediateDirectories:false)
            try reject(extra.lastPathComponent) { _ = try locate() }
            try fs.removeItem(at:extra)
        }
        for entry in [app, payload, core] {
            let outside = root.appendingPathComponent("outside")
            try fs.moveItem(at:entry,to:outside)
            try fs.createSymbolicLink(at:entry,withDestinationURL:outside)
            try reject("linked " + entry.lastPathComponent) { _ = try locate() }
            try fs.removeItem(at:entry)
            try fs.moveItem(at:outside,to:entry)
        }
        let contents = app.appendingPathComponent("Contents")
        try fs.createDirectory(at:contents,withIntermediateDirectories:false)
        let plist = contents.appendingPathComponent("Info.plist")
        let base: [String:Any] = ["CFBundleIdentifier":MacRelease.bundleID,"CFBundleExecutable":"LetterAssistant",
                                  "CFBundleShortVersionString":"1.6.19","CFBundleSupportedPlatforms":["MacOSX"]]
        func setInfo(_ extra: [String:Any]) throws {
            let info = base.merging(extra) { _, new in new }
            try PropertyListSerialization.data(fromPropertyList:info,format:.xml,options:0).write(to:plist)
        }
        for bad: [String:Any] in [[:], ["LSMinimumSystemVersion":"11.0"], ["LSMinimumSystemVersion":"27.0"],
                                   ["LSMinimumSystemVersion":"26.0","CFBundleSupportedPlatforms":["iPhoneOS"]],
                                   ["LSMinimumSystemVersion":"26.0","LSMinimumSystemVersionByArchitecture":["arm64":"11.0"]]] {
            try setInfo(bad)
            try reject("deployment") { _ = try MacRelease.metadata(app,requireMac26:true) }
        }
        try setInfo(["LSMinimumSystemVersion":"26.0"])
        try require(try MacRelease.metadata(app,requireMac26:true) == "1.6.19","Mac deployment")
        for major in [11,12,13,14,15,25] {
            try reject("OS \(major)") {
                try MacRelease.requireSupportedSystem(.init(majorVersion:major,minorVersion:9,patchVersion:9))
            }
        }
        for major in [26,27] {
            try MacRelease.requireSupportedSystem(.init(majorVersion:major,minorVersion:0,patchVersion:0))
        }
        print("Checked exact Setup layout, links, deployment metadata and OS boundary.")
    }
    // --offline needs neither a package nor a GitHub account. Both transports are simulated.
    static func testDownloads() throws {
        let fs = FileManager.default
        let key = Curve25519.Signing.PrivateKey()
        let release = MacRelease(installed: fs.temporaryDirectory, current: "1.6.18", publicKey: key.publicKey.rawRepresentation)
        let data = Data(repeating: 42, count: 1_000_000)
        let asset:[String:Any] = ["bytes":data.count,"sha256":SHA256.hash(data:data).map{String(format:"%02x",$0)}.joined()]
        let old = try signedEnvelope(key,asset,"1.6.18",architectures:["arm64","x86_64"],schema:1,minimum:nil)
        let archive = fs.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try fs.createDirectory(at:archive,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        defer {try? fs.removeItem(at:archive)}
        let oldFile = archive.appendingPathComponent("LetterAssistant-1.6.18-macOS-arm64.pkg")
        let oldManifest = archive.appendingPathComponent("LetterAssistant-Updates.json")
        try data.write(to:oldFile)
        for bad in [try signedEnvelope(key,asset,"1.6.18",schema:1,minimum:nil),
                    try signedEnvelope(key,asset,"1.6.19",architectures:["arm64","x86_64"],schema:1,minimum:nil),
                    try signedEnvelope(key,asset,"1.6.18",damage:true,architectures:["arm64","x86_64"],schema:1,minimum:nil)] {
            try bad.write(to:oldManifest)
            try reject("invalid local archive") { try release.verifyHistoricalArchive(archive) }
        }
        try old.write(to:oldManifest)
        try release.verifyHistoricalArchive(archive)
        try reject("history is not staging") { _ = try release.verified(archive) }
        try Data(repeating:0,count:data.count).write(to:oldFile)
        try reject("damaged history") { try release.verifyHistoricalArchive(archive) }
        for version in ["1.6.19", "1.6.100", "1.7.0", "2.0.0"] {
            let arm = try signedEnvelope(key, asset, version, architectures: ["arm64"])
            guard let index = try release.check(arm) else { throw TestFailure.failed("missing ARM upgrade") }
            try require(index.files["x86_64"] == nil && index.package == "LetterAssistant-\(version)-macOS-arm64-Setup.pkg",
                        "no Intel alias")
        }
        let signed = try signedEnvelope(key, asset, "1.6.19")
        let clear = try JSONDecoder().decode(MacRelease.Envelope.self,from:signed).payload
        let digest = asset["sha256"] as! String
        let exact = #"{"app":"com.xxtx.letter-assistant","files":{"arm64":{"bytes":1000000,"sha256":"\#(digest)"}},"minimumSystemVersion":"26.0","schema":2,"version":"1.6.19"}"#
        try require(clear == Data(exact.utf8),"canonical Setup payload")
        let package = "LetterAssistant-1.6.19-macOS-arm64-Setup.pkg"
        let base = "https://github.com/XXTX-TOP/letter-assistant/releases/"
        let indexURL = base + "latest/download/LetterAssistant-Mac26-Updates.json"
        let packageURL = base + "download/v1.6.19/" + package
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
            try require(version == "1.6.19" && calls == expected, "download sequence \(calls)")
            try require(try release.verified(folder).version == version, "verified download")
            calls.removeAll()
        }
        try checkResult(release.fetch(download: publicFile, fallback: legacy), [indexURL, packageURL])
        try checkResult(release.fetch(download: { url,_,_ in
            calls.append(url.absoluteString)
            throw MacRelease.Problem.download
        }, fallback: legacy), [indexURL, "gh latest", "gh v1.6.19"])
        try checkResult(release.fetch(download: { url,limit,timeout in
            let value = try publicFile(url,limit,timeout)
            if url.absoluteString == packageURL { throw MacRelease.Problem.download }
            return value
        }, fallback: legacy), [indexURL, packageURL, "gh v1.6.19"])
        for current in ["1.6.19", "1.6.20", "1.10.0"] {
            let newer = MacRelease(installed:archive,current:current,publicKey:key.publicKey.rawRepresentation)
            let pair = try newer.fetch(download: { url,_,_ in calls.append(url.absoluteString); return signed },fallback:legacy)
            try require(pair == nil && calls == [indexURL],"no equal or downgrade download")
            calls.removeAll()
        }
        var invalidFeeds = [old, try signedEnvelope(key,asset,"1.6.18"),
                            try signedEnvelope(key,asset,"1.6.19",schema:1),
                            try signedEnvelope(key,asset,"1.6.19",schema:3),
                            try signedEnvelope(key,asset,"1.6.19",extra:true),
                            try signedEnvelope(key,asset,"1.6.19",minimum:nil)]
        for bad: Any in ["11.0","26","27.0",26] {
            invalidFeeds.append(try signedEnvelope(key,asset,"1.6.19",minimum:bad))
        }
        for bad in [["bytes":data.count,"sha256":String(repeating:"A",count:64)],
                    ["bytes":999999,"sha256":asset["sha256"]!],
                    ["bytes":data.count,"sha256":asset["sha256"]!,"extra":1]] {
            invalidFeeds.append(try signedEnvelope(key,bad,"1.6.19"))
        }
        for bad in invalidFeeds {
            try reject("wrong feed, OS or asset") {
                _ = try release.fetch(download:{ url,_,_ in calls.append(url.absoluteString); return bad },fallback:legacy)
            }
            try require(calls == [indexURL],"no downgrade to legacy transport or component")
            calls.removeAll()
        }
        for (version, cpus) in [("1.6.18", ["arm64"]), ("1.6.19", ["x86_64"]),
                                ("1.6.19", ["arm64", "x86_64"]), ("1.7.0", ["arm64", "universal"])] {
            let wrong = try signedEnvelope(key, asset, version, architectures: cpus)
            try reject("wrong architecture set") {
                _ = try release.fetch(download: { url,_,_ in
                    calls.append(url.absoluteString)
                    return wrong
                }, fallback: legacy)
            }
            try require(calls == [indexURL], "unsupported manifest must stop before any package or fallback")
            calls.removeAll()
        }
        for invalid in [try signedEnvelope(key, asset, "1.6.19", damage: true),
                        try signedEnvelope(key, asset, "1.6.19/.."), Data(repeating: 0, count: 8193)] {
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
    static func setupVersion(_ filename: String, published: Bool) throws -> String {
        let prefix = "LetterAssistant-", suffix = "-macOS-arm64-Setup.pkg"
        try require(filename.hasPrefix(prefix) && filename.hasSuffix(suffix),"expected arm64 Setup.pkg")
        let version = String(filename.dropFirst(prefix.count).dropLast(suffix.count))
        let parts = try MacRelease.version(version)
        try require(!parts.lexicographicallyPrecedes(MacRelease.firstARMOnly) || (!published && version == "1.6.18"),
                    "only a local PR fixture can have the transition version")
        return version
    }

    // Until the version bump, exercise the real exchange using a disposable copy
    // of the PR build. Never relabel an old package or relax the production gate.
    // This path is forbidden for --release / --online and writes under root only.
    static func transitionFixture(_ expanded: URL, _ originalApp: URL, _ root: URL) throws -> URL {
        let scratch = root.appendingPathComponent("pr-fixture")
        try FileManager.default.createDirectory(at:scratch,withIntermediateDirectories:false)
        let app = scratch.appendingPathComponent(MacRelease.name)
        try FileManager.default.copyItem(at:originalApp,to:app)
        let component = scratch.appendingPathComponent("LetterAssistant-1.6.19-macOS-arm64.pkg")
        let setup = scratch.appendingPathComponent("LetterAssistant-1.6.19-macOS-arm64-Setup.pkg")
        let spec = scratch.appendingPathComponent("Distribution")
        let original = try String(contentsOf:expanded.appendingPathComponent("Distribution"),encoding:.utf8)
        try original.replacingOccurrences(of:"1.6.18",with:"1.6.19").write(to:spec,atomically:true,encoding:.utf8)
        try MacRelease.run("/usr/bin/plutil",["-replace","CFBundleShortVersionString","-string","1.6.19",
                                            app.appendingPathComponent("Contents/Info.plist").path])
        try MacRelease.run("/usr/bin/codesign",["--force","--sign","-",app.path])
        try MacRelease.inspect(app,version:"1.6.19")
        try MacRelease.run("/usr/bin/pkgbuild",["--component",app.path,"--install-location","/Applications",
                                               "--identifier",MacRelease.bundleID,"--version","1.6.19",component.path])
        try MacRelease.run("/usr/bin/productbuild",["--distribution",spec.path,"--resources",
                            expanded.appendingPathComponent("Resources").path,"--package-path",scratch.path,setup.path])
        print("PR-only synthetic 1.6.19 Setup from local 1.6.18 build; no release validation.")
        return setup
    }
    static func main() throws {
        let fs = FileManager.default
        let args = Array(CommandLine.arguments.dropFirst())
        try testExecutables()
        try testSetupLayout()
        try testDownloads()
        if args == ["--offline"] { return }
        guard let filename = args.first else {throw TestFailure.failed("Give a package path")}
        var file = URL(fileURLWithPath:filename).resolvingSymlinksInPath()
        let published = args.contains("--release") || args.contains("--online")
        let inputVersion = try setupVersion(file.lastPathComponent,published:published)
        let root = fs.temporaryDirectory.resolvingSymlinksInPath().appendingPathComponent("letter-test-"+UUID().uuidString)
        try fs.createDirectory(at:root,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        defer {try? fs.removeItem(at:root)}
        let app = root.appendingPathComponent(MacRelease.name)
        let backups = root.appendingPathComponent("Backups")
        let expanded = root.appendingPathComponent("Extracted")
        try MacRelease.run("/usr/sbin/pkgutil",["--expand-full",file.path,expanded.path])
        let inputApp = try MacRelease.setupApp(expanded,version:inputVersion)
        try MacRelease.inspect(inputApp,version:inputVersion)
        if !published && inputVersion == "1.6.18" {
            file = try transitionFixture(expanded,inputApp,root)
        }
        let target = try setupVersion(file.lastPathComponent,published:true)
        try fs.moveItem(at:inputApp,to:app)
        let initial = "1.6.18"
        if inputVersion != initial {
            // Only a newer input needs a synthetic predecessor.
            try MacRelease.run("/usr/bin/plutil",["-replace","CFBundleShortVersionString","-string",initial,app.appendingPathComponent("Contents/Info.plist").path])
            try MacRelease.run("/usr/bin/codesign",["--force","--sign","-",app.path])
        }
        try MacRelease.inspect(app,version:initial)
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
        if published {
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
