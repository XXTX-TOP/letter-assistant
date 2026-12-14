import Cocoa
import CryptoKit
import Darwin

// The updater uses only signed release metadata and the local GitHub CLI. It never
// reads a token, accepts a URL from a document or runs installer scripts.
struct MacRelease {
    static let bundleID = "com.xxtx.letter-assistant"
    static let name = "工作联系函助手.app"
    static let manifest = "LetterAssistant-Updates.json"
    static let repository = "github.com/XXTX-TOP/letter-assistant"
    #if arch(arm64)
    static let cpu = "arm64"
    static let machine: Int32 = CPU_TYPE_ARM64
    #else
    static let cpu = "x86_64"
    static let machine: Int32 = CPU_TYPE_X86_64
    #endif

    enum Problem: String, LocalizedError {
        case cli = "自动更新需要已登录的 GitHub CLI。也可前往 GitHub 发布页下载对应芯片的安装包。"
        case download = "未能下载正式版。请检查网络连接和 GitHub 登录状态，当前版本仍可离线使用。"
        case signature = "更新签名、版号或文件校验不符，已拒绝更新。"
        case package = "安装包与本机或当前应用不匹配，已保留现有版本。"
        case path = "请将助手放在“应用程序”目录并确认当前用户可以更新它。"
        case changed = "应用已被其他进程更新，请重新打开后检查。"
        case rollback = "更新后的校验或回退未完成。两个版本均已保留，请核对应用目录并重新安装已验证的正式版。"
        var errorDescription: String? { rawValue }
    }
    struct InstallFailure:LocalizedError {
        let step:String,code:Int32
        init(_ step:String,_ code:Int32){self.step=step;self.code=code}
        var errorDescription:String? {
            "\(step)失败（系统错误 \(code)）。原版本仍保留，请检查应用程序目录的写入权限或使用正式安装包。"
        }
    }
    struct Envelope: Decodable { let payload: Data; let signature: Data }
    struct Asset: Decodable { let bytes: Int; let sha256: String }
    struct Index: Decodable {
        let app: String
        let schema: Int
        let version: String
        let files: [String: Asset]
        var package: String { "LetterAssistant-\(version)-macOS-\(MacRelease.cpu).pkg" }
    }
    let installed: URL
    let current: String
    let publicKey: Data

    static func version(_ value: String) throws -> [Int] {
        let parts = value.split(separator: ".", omittingEmptySubsequences: false)
        let components = parts.compactMap { Int($0) }
        guard parts.count == 3, components.count == 3,
              components.allSatisfy({ (0...999999).contains($0) }),
              components.map(String.init).joined(separator: ".") == value else { throw Problem.signature }
        return components
    }
    static func data(_ file: URL, maximum: Int) throws -> Data {
        let properties = try file.resourceValues(forKeys: [.fileSizeKey,.isRegularFileKey,.isSymbolicLinkKey])
        guard properties.isRegularFile == true, properties.isSymbolicLink != true,
              let n = properties.fileSize, n > 0, n <= maximum else { throw Problem.signature }
        let bytes = try Data(contentsOf: file)
        guard bytes.count == n else { throw Problem.signature }
        return bytes
    }
    func check(_ bytes: Data) throws -> Index? {
        let decoder = JSONDecoder()
        let envelope = try decoder.decode(Envelope.self, from: bytes)
        let key = try Curve25519.Signing.PublicKey(rawRepresentation: publicKey)
        guard key.isValidSignature(envelope.signature, for: envelope.payload) else { throw Problem.signature }
        let index = try decoder.decode(Index.self, from: envelope.payload)
        guard index.app == Self.bundleID, index.schema == 1, let asset = index.files[Self.cpu],
              (1_000_000...100_000_000).contains(asset.bytes), asset.sha256.utf8.count == 64,
              asset.sha256.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }) else { throw Problem.signature }
        return try Self.version(current).lexicographicallyPrecedes(Self.version(index.version)) ? index : nil
    }
    func verified(_ folder: URL) throws -> Index {
        guard let index = try check(Self.data(folder.appendingPathComponent(Self.manifest), maximum: 8192)),
              let asset = index.files[Self.cpu] else { throw Problem.signature }
        let bytes = try Self.data(folder.appendingPathComponent(index.package), maximum: asset.bytes)
        guard bytes.count == asset.bytes,
              SHA256.hash(data: bytes).map({String(format:"%02x",$0)}).joined() == asset.sha256 else { throw Problem.signature }
        return index
    }
    static func run(_ path: String, _ args: [String], timeout: TimeInterval = 60, error: Problem = .package) throws {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: path)
        process.arguments = args
        process.currentDirectoryURL = URL(fileURLWithPath: "/")
        process.standardInput = FileHandle.nullDevice
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        process.environment = ["HOME":NSHomeDirectory(), "PATH":"/usr/bin:/bin:/usr/sbin:/sbin",
            "GH_PROMPT_DISABLED":"1", "GH_NO_UPDATE_NOTIFIER":"1", "GH_NO_EXTENSION_UPDATE_NOTIFIER":"1",
            "GH_HOST":"github.com", "LANG":"en_US.UTF-8"]
        let done = DispatchSemaphore(value: 0)
        process.terminationHandler = { _ in done.signal() }
        do { try process.run() } catch _ { throw error }
        if done.wait(timeout: .now()+timeout) == .timedOut {
            if process.isRunning { process.terminate() }
            throw error
        }
        guard process.terminationStatus == 0 else { throw error }
    }
    func fetch() throws -> (URL, String)? {
        let fs = FileManager.default
        guard let gh = ["/opt/homebrew/bin/gh","/usr/local/bin/gh"].first(where: fs.isExecutableFile(atPath:)) else { throw Problem.cli }
        let folder = fs.temporaryDirectory.appendingPathComponent("letter-update-"+UUID().uuidString)
        try fs.createDirectory(at: folder, withIntermediateDirectories: false, attributes: [.posixPermissions:0o700])
        var keep = false
        defer { if !keep { try? fs.removeItem(at: folder) } }
        func get(_ name: String, tag: [String]) throws {
            try Self.run(gh,["release","download"] + tag + ["--repo",Self.repository,"--pattern",name,"--dir",folder.path],
                         timeout: tag.isEmpty ? 35 : 240, error: .download)
        }
        try get(Self.manifest, tag: [])
        guard let index = try check(Self.data(folder.appendingPathComponent(Self.manifest), maximum: 8192)) else { return nil }
        try get(index.package, tag: ["v"+index.version])
        _ = try verified(folder)
        keep = true
        return (folder,index.version)
    }
    static func metadata(_ bundle: URL) throws -> String {
        let info = try data(bundle.appendingPathComponent("Contents/Info.plist"), maximum: 65536)
        guard let value = try PropertyListSerialization.propertyList(from: info, format: nil) as? [String: Any],
              value["CFBundleIdentifier"] as? String == bundleID,
              value["CFBundleExecutable"] as? String == "LetterAssistant",
              let version = value["CFBundleShortVersionString"] as? String else { throw Problem.package }
        return version
    }
    static func inspect(_ bundle: URL, version: String) throws {
        guard bundle.standardizedFileURL.path == bundle.resolvingSymlinksInPath().path,
              try metadata(bundle) == version,
              Bundle(url:bundle)?.executableArchitectures?.contains(where: { $0.int32Value == machine }) == true else { throw Problem.package }
        for file in ["LetterAssistant.html","LetterFang.ttf","Song.ttf","update-ed25519.pub"] {
            guard FileManager.default.isReadableFile(atPath: bundle.appendingPathComponent("Contents/Resources/"+file).path) else { throw Problem.package }
        }
        try run("/usr/bin/codesign",["--verify","--deep","--strict",bundle.path])
    }
    // Invoked only at normal application exit. The application and its replacement
    // are swapped on one volume. No document, preferences or WebKit storage moves.
    func install(_ folder: URL, backupDirectory: URL? = nil) throws {
        let fs = FileManager.default
        let parent = installed.deletingLastPathComponent()
        guard installed.lastPathComponent == Self.name,
              installed.standardizedFileURL.path == installed.resolvingSymlinksInPath().path,
              fs.isWritableFile(atPath: parent.path) else { throw Problem.path }
        let index = try verified(folder)
        // Hold the current bundle while staging to avoid two simultaneous quit requests.
        let live = open(installed.path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW)
        guard live >= 0 else { throw Problem.path }
        defer { close(live) }
        guard flock(live, LOCK_NB | LOCK_EX) == 0 else { throw Problem.changed }
        var liveInfo = stat()
        guard fstat(live, &liveInfo) == 0, try Self.metadata(installed) == current else { throw Problem.changed }
        try Self.run("/usr/bin/codesign",["--verify","--deep","--strict",installed.path])
        let work = parent.appendingPathComponent(".letter-install-"+UUID().uuidString+".noindex")
        try fs.createDirectory(at: work, withIntermediateDirectories: false, attributes: [.posixPermissions:0o700])
        defer {try? fs.removeItem(at:work)}
        // Recheck the private staged copy. The selected download may be on
        // an independently managed volume and can change during preparation.
        for name in [Self.manifest,index.package] {
            try fs.copyItem(at:folder.appendingPathComponent(name),to:work.appendingPathComponent(name))
        }
        guard try verified(work).version==index.version else {throw Problem.signature}
        let expanded = work.appendingPathComponent("expanded")
        try Self.run("/usr/sbin/pkgutil",["--expand-full",work.appendingPathComponent(index.package).path,expanded.path])
        let unpacked=expanded.appendingPathComponent("Payload/"+Self.name)
        try Self.inspect(unpacked,version:index.version)
        // A .pkg installed by Finder may belong to root. Exchanging bundles
        // across parent directories then requires changing its ".." link.
        // Move only our new tree and perform the swap between two siblings.
        // No change to the old owner's permissions or the parent ACL.
        let nonce=UUID().uuidString
        let next=parent.appendingPathComponent(".LetterAssistant-"+current+"-"+nonce+".backup")
        var fresh=stat()
        guard lstat(unpacked.path,&fresh)==0,fresh.st_mode&S_IFMT==S_IFDIR else {throw Problem.package}
        guard renamex_np(unpacked.path,next.path,UInt32(RENAME_EXCL))==0 else {throw InstallFailure("准备同目录更新",errno)}
        func matches(_ path:URL,_ info:stat)->Bool {
            var check=stat()
            return lstat(path.path,&check)==0 && check.st_dev==info.st_dev && check.st_ino==info.st_ino
        }
        // A failed swap leaves our own candidate in the staging position.
        // Once the old app occupies that path it must never be removed here.
        defer {if matches(next,fresh){try? fs.removeItem(at:next)}}
        guard matches(installed,liveInfo),matches(next,fresh),try Self.metadata(installed)==current else {throw Problem.changed}
        guard renamex_np(next.path,installed.path,UInt32(RENAME_SWAP))==0 else {throw InstallFailure("交换应用版本",errno)}
        do {
            guard matches(installed,fresh),matches(next,liveInfo),
                  try Self.metadata(installed)==index.version else {throw Problem.package}
            try Self.run("/usr/bin/codesign",["--verify","--deep","--strict",installed.path])
        } catch {
            guard matches(installed,fresh),matches(next,liveInfo),
                  renamex_np(next.path,installed.path,UInt32(RENAME_SWAP))==0 else {throw Problem.rollback}
            throw error
        }
        let backup=backupDirectory ?? fs.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/"+Self.bundleID+"/Previous.noindex")
        do {
            try fs.createDirectory(at:backup,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
            guard backup.standardizedFileURL.path==backup.resolvingSymlinksInPath().path,matches(next,liveInfo) else {throw Problem.path}
            let old=backup.appendingPathComponent("LetterAssistant-"+current+"-"+nonce+".backup")
            // A read-only predecessor remains intact as a sibling rollback.
            // Never delete a bundle we cannot move into the user directory.
            guard renamex_np(next.path,old.path,UInt32(RENAME_EXCL))==0 else {return}
            // Retain one eligible rollback copy, leave unrelated files untouched.
            for f in try fs.contentsOfDirectory(at: backup, includingPropertiesForKeys: nil)
              where f.lastPathComponent != old.lastPathComponent && f.lastPathComponent.hasPrefix("LetterAssistant-") && f.pathExtension == "backup" {
                guard f.standardizedFileURL.path == f.resolvingSymlinksInPath().path,
                      let v = try? Self.metadata(f), (try? Self.version(v)) != nil else {continue}
                let prefix = "LetterAssistant-"+v+"-"
                let file = f.deletingPathExtension().lastPathComponent
                guard file.hasPrefix(prefix), UUID(uuidString:String(file.dropFirst(prefix.count))) != nil else {continue}
                try? fs.removeItem(at: f)
            }
        } catch { return }
    }
}

@MainActor
final class UpdateMenu: NSObject {
    static let enabledKey = "AutomaticPrivateUpdates"
    private let settings = UserDefaults.standard
    private let status = NSMenuItem(title:"检查更新…",action:nil,keyEquivalent:"")
    private let automatic = NSMenuItem(title:"自动更新",action:nil,keyEquivalent:"")
    private var lastCheck: Date?
    private var client: MacRelease?
    private var busy = false
    private var ready: (URL,String)?
    private var enabled: Bool { settings.bool(forKey: Self.enabledKey) }

    func add(to menu: NSMenu) {
        guard let url = Bundle.main.url(forResource:"update-ed25519",withExtension:"pub"),
              let raw = try? String(contentsOf:url,encoding:.ascii),
              let key = Data(base64Encoded: raw.trimmingCharacters(in:.whitespacesAndNewlines)),
              let version = Bundle.main.object(forInfoDictionaryKey:"CFBundleShortVersionString") as? String else { return }
        let here = Bundle.main.bundleURL.resolvingSymlinksInPath()
        client = MacRelease(installed:here,current:version,publicKey:key)
        status.target = self
        status.action = #selector(manual)
        automatic.target = self
        automatic.action = #selector(toggle)
        automatic.state = enabled ? .on : .off
        menu.addItem(status)
        menu.addItem(automatic)
        menu.addItem(.separator())
    }

    func activated() {
        if let issue = settings.string(forKey:"LastUpdateFailure") {
            settings.removeObject(forKey:"LastUpdateFailure")
            DispatchQueue.main.async { self.show("上次更新未完成",issue) }
        }
        guard enabled, (lastCheck?.timeIntervalSinceNow ?? -86400) < -14400 else { return }
        check(manual:false)
    }
    @objc private func toggle() {
        let on = !enabled
        automatic.state = on ? .on : .off
        settings.set(on, forKey:Self.enabledKey)
        if on { check(manual:true) }
        else {
            if let (folder,_) = ready { try? FileManager.default.removeItem(at:folder) }
            ready = nil
            status.title = "检查更新…"
        }
    }
    @objc private func manual() { check(manual:true) }
    private func show(_ title:String,_ details:String, offerExit:Bool=false) {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = details
        alert.addButton(withTitle:offerExit ? "继续使用" : "知道了")
        if offerExit { alert.addButton(withTitle:"退出并更新") }
        if alert.runModal() == .alertSecondButtonReturn && offerExit { NSApp.terminate(nil) }
    }
    private func announce(_ version:String) {
        show("已验证版本 "+version, "正常退出助手时将自动更新，下次打开生效。请先保存正在编辑的文书。",offerExit:true)
    }
    private func check(manual:Bool) {
        guard let client=client else {return}
        if let (_,version) = ready { if manual {announce(version)};return }
        guard !busy else { if manual {show("正在检查更新","完成后可在此菜单查看状态。")};return }
        let home = FileManager.default.homeDirectoryForCurrentUser
        let folders = [home.appendingPathComponent("Applications").path, "/Applications"]
        guard folders.contains(client.installed.deletingLastPathComponent().path),
              client.installed.lastPathComponent == MacRelease.name else {
            if manual {show("请先安装应用",MacRelease.Problem.path.rawValue)};return
        }
        lastCheck = Date()
        busy = true
        status.title = "正在检查更新…"
        DispatchQueue.global(qos:.utility).async {
            let outcome = Result { try client.fetch() }
            DispatchQueue.main.async {
                self.busy = false
                self.status.title = "检查更新…"
                if !manual && !self.enabled {
                    if case .success(let info?) = outcome { try? FileManager.default.removeItem(at:info.0) }
                    return
                }
                switch outcome {
                case .success(let pair?):
                    self.ready = pair
                    self.status.title = "退出时更新至 \(pair.1)…"
                    if manual {self.announce(pair.1)}
                case .success(nil):
                    if manual {self.show("已是最新正式版","当前版本 "+client.current)}
                case .failure(let error):
                    self.status.title = "检查更新（上次未成功）…"
                    if manual {self.show("无法完成更新检查",error.localizedDescription)}
                }
            }
        }
    }
    func applyOnExit() {
        guard let client=client,let (folder,_) = ready else {return}
        defer { try? FileManager.default.removeItem(at:folder) }
        do { try client.install(folder) }
        catch { settings.set(error.localizedDescription, forKey:"LastUpdateFailure") }
    }
}
