import Cocoa
import CryptoKit
import Darwin

// Both public HTTPS and the optional private-repository CLI use the same signed
// metadata. No document or release manifest can supply an arbitrary download URL.
struct MacRelease {
    static let bundleID = "com.xxtx.letter-assistant"
    static let name = "工作联系函助手.app"
    static let manifest = "LetterAssistant-Updates.json"
    static let manifestLimit = 8192
    static let repository = "github.com/XXTX-TOP/letter-assistant"
    #if arch(arm64)
    static let cpu = "arm64"
    static let machine: Int32 = CPU_TYPE_ARM64
    #else
    static let cpu = "x86_64"
    static let machine: Int32 = CPU_TYPE_X86_64
    #endif

    enum Problem: String, LocalizedError {
        case download = "未能从 GitHub 下载正式版。请检查网络连接，或稍后从发布页下载。当前版本仍可离线使用。"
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
        guard let index = try check(Self.data(folder.appendingPathComponent(Self.manifest), maximum: Self.manifestLimit)),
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
    // One transfer per session. Only the serial delegate queue mutates the result.
    // The background caller reads it after completion and never on timeout.
    private final class PublicDownload: NSObject, URLSessionDataDelegate, @unchecked Sendable {
        let maximum: Int
        private let done = DispatchSemaphore(value: 0)
        private var bytes = Data()
        private var failure: Problem?
        private var redirects = 0
        init(maximum: Int) { self.maximum = maximum }

        static func get(_ url: URL, _ maximum: Int, _ timeout: TimeInterval, attempt: Progress?) throws -> Data {
            let config = URLSessionConfiguration.ephemeral
            config.urlCache = nil
            config.urlCredentialStorage = nil
            config.httpCookieStorage = nil
            config.waitsForConnectivity = false
            config.timeoutIntervalForRequest = min(15, timeout)
            config.timeoutIntervalForResource = timeout
            let result = PublicDownload(maximum: maximum)
            let session = URLSession(configuration: config, delegate: result, delegateQueue: nil)
            defer { session.invalidateAndCancel() }
            var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData,
                                     timeoutInterval: config.timeoutIntervalForRequest)
            request.setValue("no-cache", forHTTPHeaderField: "Cache-Control")
            let task = session.dataTask(with: request)
            attempt?.cancellationHandler = { task.cancel() }
            defer { attempt?.cancellationHandler = nil }
            guard attempt?.isCancelled != true else { throw CancellationError() }
            task.resume()
            guard result.done.wait(timeout: .now() + timeout + 1) == .success else { throw Problem.download }
            if let failure = result.failure { throw failure }
            return result.bytes
        }
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
            redirects += 1
            completionHandler(redirects <= 5 && MacRelease.allowsRedirect(request.url) ? request : nil)
        }
        func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                        completionHandler: @escaping @Sendable (URLSession.ResponseDisposition) -> Void) {
            if (response as? HTTPURLResponse)?.statusCode != 200 { failure = .download }
            else if response.expectedContentLength > maximum { failure = .signature }
            completionHandler(failure == nil ? .allow : .cancel)
        }
        func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
            guard data.count <= maximum - bytes.count else {
                failure = .signature
                dataTask.cancel()
                return
            }
            bytes.append(data)
        }
        func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
            if error != nil && failure == nil { failure = .download }
            done.signal()
        }
    }
    static func allowsRedirect(_ url: URL?) -> Bool {
        guard let url = url, url.scheme == "https", url.user == nil, url.password == nil,
              url.port == nil || url.port == 443, let host = url.host?.lowercased() else { return false }
        return ["github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com",
                "github-releases.githubusercontent.com"].contains(host)
    }
    private static func privateDownload(_ file: URL, _ tag: String?, _ timeout: TimeInterval) throws {
        guard let gh = ["/opt/homebrew/bin/gh","/usr/local/bin/gh"].first(where: FileManager.default.isExecutableFile(atPath:))
        else { throw Problem.download }
        try run(gh, ["release","download"] + (tag.map { [$0] } ?? []) +
            ["--repo",repository,"--pattern",file.lastPathComponent,"--dir",file.deletingLastPathComponent().path],
            timeout: timeout, error: .download)
    }
    func fetch(attempt: Progress? = nil) throws -> (URL, String)? {
        try fetch(attempt: attempt, download: { try PublicDownload.get($0, $1, $2, attempt: attempt) })
    }
    func fetch(attempt: Progress? = nil,
               download: (URL, Int, TimeInterval) throws -> Data,
               fallback: (URL, String?, TimeInterval) throws -> Void = MacRelease.privateDownload) throws -> (URL, String)? {
        let fs = FileManager.default
        guard attempt?.isCancelled != true else { throw CancellationError() }
        let folder = fs.temporaryDirectory.appendingPathComponent("letter-update-"+UUID().uuidString)
        try fs.createDirectory(at: folder, withIntermediateDirectories: false, attributes: [.posixPermissions:0o700])
        var keep = false
        defer { if !keep { try? fs.removeItem(at: folder) } }
        var useCLI = false
        func get(_ name: String, maximum: Int, tag: String? = nil) throws {
            guard attempt?.isCancelled != true else { throw CancellationError() }
            let file = folder.appendingPathComponent(name)
            let timeout: TimeInterval = tag == nil ? 35 : 240
            if !useCLI {
                let path = tag.map { "download/" + $0 } ?? "latest/download"
                guard let url = URL(string: "https://\(Self.repository)/releases/\(path)/\(name)") else { throw Problem.signature }
                do {
                    let bytes = try download(url, maximum, timeout)
                    guard attempt?.isCancelled != true else { throw CancellationError() }
                    try bytes.write(to: file, options: .withoutOverwriting)
                    return
                } catch Problem.download {
                    // Only transport failures can select the legacy path, never a rejected release.
                    useCLI = true
                }
            }
            guard attempt?.isCancelled != true else { throw CancellationError() }
            try fallback(file, tag, timeout)
            guard attempt?.isCancelled != true else { throw CancellationError() }
        }
        try get(Self.manifest, maximum: Self.manifestLimit)
        guard let index = try check(Self.data(folder.appendingPathComponent(Self.manifest), maximum: Self.manifestLimit)),
              let asset = index.files[Self.cpu] else { return nil }
        try get(index.package, maximum: asset.bytes, tag: "v"+index.version)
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
        try run("/usr/bin/codesign",["--verify","--deep","--strict",bundle.path])
        // Apply the new policy only to the incoming bundle. Existing signed
        // installations and their rollback copies may still contain fonts.
        let resources=bundle.appendingPathComponent("Contents/Resources")
        _ = try data(resources.appendingPathComponent("update-ed25519.pub"),maximum:8192)
        let page=try data(resources.appendingPathComponent("LetterAssistant.html"),maximum:100_000_000)
        guard let html=String(data:page,encoding:.utf8),
              html.range(of:#"data:(?:font/|application/(?:x-)?(?:font|vnd\.ms-fontobject))|letterfont://local/(?:LetterFang|Song)\b"#,
                         options:[.regularExpression,.caseInsensitive])==nil else {throw Problem.package}
        let forbidden:Set<String> = ["ttf","ttc","otf","otc","woff","woff2","dfont","odttf","eot","pfa","pfb","fon","fnt","suit"]
        let keys:Set<URLResourceKey> = [.isSymbolicLinkKey,.isRegularFileKey,.isDirectoryKey]
        var folders=[bundle]
        while let dir=folders.popLast() {
            for file in try FileManager.default.contentsOfDirectory(at:dir,includingPropertiesForKeys:Array(keys)) {
                let info=try file.resourceValues(forKeys:keys)
                guard !forbidden.contains(file.pathExtension.lowercased()),
                      info.isSymbolicLink != true else {throw Problem.package}
                if info.isDirectory == true {folders.append(file);continue}
                guard info.isRegularFile == true else {throw Problem.package}
                let handle=try FileHandle(forReadingFrom:file)
                defer {try? handle.close()}
                let head=try handle.read(upToCount:12) ?? Data()
                if ["OTTO","ttcf","wOFF","wOF2","FDF1"].contains(String(decoding:head.prefix(4),as:UTF8.self)) {
                    throw Problem.package
                }
                if head.count==12 && head.starts(with:[0,1,0,0]) && (1...4096).contains(Int(head[4])*256+Int(head[5])) {
                    throw Problem.package
                }
            }
        }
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

// Owned by the main thread. Changing a preference twice must not revive a
// cancelled attempt. Only the attempt's cancellation flag crosses queues.
struct UpdateSession {
    typealias Download = (URL, String)
    private(set) var active: Progress?
    private(set) var ready: Download?

    mutating func start() -> Progress? {
        guard active == nil, ready == nil else { return nil }
        let attempt = Progress(totalUnitCount: 1)
        active = attempt
        return attempt
    }

    mutating func finish(_ attempt: Progress, _ outcome: Result<Download?, Error>) -> Bool {
        guard active === attempt else {
            if case .success(let pair?) = outcome { try? FileManager.default.removeItem(at: pair.0) }
            return false
        }
        active = nil
        if case .success(let pair?) = outcome { ready = pair }
        return true
    }

    mutating func cancel() {
        active?.cancel()
        active = nil
        if let pair = takeReady() { try? FileManager.default.removeItem(at: pair.0) }
    }

    mutating func takeReady() -> Download? {
        defer { ready = nil }
        return ready
    }
}

@MainActor
final class UpdateMenu: NSObject {
    static let enabledKey = "AutomaticPrivateUpdates"
    private let settings = UserDefaults.standard
    private let status = NSMenuItem(title:"检查更新…",action:nil,keyEquivalent:"")
    private let cancelCheck = NSMenuItem(title:"取消本次检查",action:nil,keyEquivalent:"")
    private let automatic = NSMenuItem(title:"自动更新",action:nil,keyEquivalent:"")
    private var lastCheck: Date?
    private var client: MacRelease?
    private var session = UpdateSession()
    private let downloads = DispatchQueue(label:"com.xxtx.letter-assistant.updates", qos:.utility)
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
        cancelCheck.target = self
        cancelCheck.action = #selector(cancelUpdate)
        cancelCheck.isHidden = true
        menu.addItem(status)
        menu.addItem(cancelCheck)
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
        else { cancelUpdate() }
    }
    @objc private func cancelUpdate() {
        session.cancel()
        cancelCheck.isHidden = true
        status.title = "检查更新…"
    }
    @objc private func manual() { check(manual:true) }
    private func show(_ title:String,_ details:String, offerExit:Bool=false) {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = details
        alert.addButton(withTitle:offerExit ? "继续使用" : "知道了")
        if offerExit {
            alert.addButton(withTitle:"退出并更新")
            alert.addButton(withTitle:"取消本次更新")
        }
        let response = alert.runModal()
        guard offerExit else { return }
        if response == .alertSecondButtonReturn { NSApp.terminate(nil) }
        if response == .alertThirdButtonReturn { cancelUpdate() }
    }
    private func announce(_ version:String) {
        show("已验证版本 "+version, "正常退出助手时将自动更新，下次打开生效。请先保存正在编辑的文书。",offerExit:true)
    }
    private func check(manual:Bool) {
        guard let client=client else {return}
        if let (_,version) = session.ready { if manual {announce(version)};return }
        if session.active != nil { if manual {show("正在检查更新","完成后可在此菜单查看状态。")};return }
        let home = FileManager.default.homeDirectoryForCurrentUser
        let folders = [home.appendingPathComponent("Applications").path, "/Applications"]
        guard folders.contains(client.installed.deletingLastPathComponent().path),
              client.installed.lastPathComponent == MacRelease.name else {
            if manual {show("请先安装应用",MacRelease.Problem.path.rawValue)};return
        }
        guard let attempt = session.start() else { return }
        lastCheck = Date()
        cancelCheck.isHidden = false
        status.title = "正在检查更新…"
        downloads.async {
            let outcome = Result { try client.fetch(attempt: attempt) }
            DispatchQueue.main.async {
                guard self.session.finish(attempt, outcome) else { return }
                self.cancelCheck.isHidden = true
                self.status.title = "检查更新…"
                switch outcome {
                case .success(let pair?):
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
        guard let client=client,let (folder,_) = session.takeReady() else {return}
        defer { try? FileManager.default.removeItem(at:folder) }
        do { try client.install(folder) }
        catch { settings.set(error.localizedDescription, forKey:"LastUpdateFailure") }
    }
}
