#if MAC_APP_STORE && LA05_CONTRACT_TEST
import Foundation
import Darwin

// Contract target only. Use the real PersonalSyncVault and LA-02 endpoint
// lifecycle. Replace just the account observation and cloud metadata. There
// is no real bookmark, user directory, Apple identity or permission panel.
private typealias Failure = PersonalSyncVault.Failure

enum PersonalDriveFacts {
    struct Values {
        let isDirectory: Bool?, isSymbolicLink: Bool?, isUbiquitousItem: Bool?
        let ubiquitousItemIsShared: Bool?, ubiquitousItemHasUnresolvedConflicts: Bool?
    }

    private static func condition() -> String {
        // HostContract.main verifies this exact isolated directory at startup.
        guard let data = FileManager.default.contents(atPath: "provider.txt") else { return "initial" }
        return String(decoding: data, as: UTF8.self)
    }

    private static func accountTag() -> Int? {
        switch condition() {
        case "initial", "shared", "local", "conflict", "unknown": return 1
        case "other": return 2
        default: return nil
        }
    }

    static func account() throws -> () -> Bool {
        guard let tag = accountTag() else { throw Failure.account }
        return { accountTag() == tag }
    }

    static func metadata(_ url: URL) throws -> Values {
        let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
            .appendingPathComponent("selected", isDirectory: true).resolvingSymlinksInPath()
        guard url.path == root.path ||
              url.path == root.appendingPathComponent(PersonalSyncVault.directory).path else {
            throw Failure.scope
        }
        let info = try url.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey])
        let value = condition()
        return Values(isDirectory: info.isDirectory, isSymbolicLink: info.isSymbolicLink,
                      isUbiquitousItem: value != "local", ubiquitousItemIsShared: value == "unknown" ? nil : value == "shared",
                      ubiquitousItemHasUnresolvedConflicts: value == "conflict")
    }
}

@main @MainActor private struct HostContract {
    private let selected: URL
    private let folders: StorePersonalFolders
    private let secret: String
    private var issued: PersonalSyncVault.Grant?

    init(_ selected: URL, secret: String) {
        self.selected = selected
        self.secret = secret
        let memory = StorePersonalBookmarks(archiveScope: { nil }, read: { nil }, write: { _ in },
            make: { _ in throw Failure.authority }, resolve: { _ in throw Failure.authority })
        self.folders = StorePersonalFolders(bookmarks: memory)
    }

    private mutating func route(_ data: Data) async throws -> Any {
        let raw = try JSONSerialization.jsonObject(with: data)
        switch try StorePersonalBridge.parse(raw) {
        case .status:
            let state = await folders.inspect()
            if issued?.lease != state.lease { issued = nil }
            return ["connected": issued != nil, "savedFolder": state.saved]
        case .connect(let mode, let scope):
            guard issued == nil else { throw Failure.unavailable }
            let prompt: StorePersonalFolders.Prompt?
            switch mode {
            case .create: prompt = try await folders.picked(selected, mode: .create)
            case .existing: prompt = try await folders.picked(selected, mode: .existing(expectedScope: scope))
            case .resume: prompt = try await folders.restore(expectedScope: scope)
            }
            guard let choice = prompt else { throw Failure.authority }
            let grant = try await folders.unlock(choice, password: secret, remember: false).grant
            issued = grant
            return ["space": grant.space, "authorized": grant.authorized, "scope": grant.scope, "lease": grant.lease] as [String: Any]
        case .disconnect(let forget, let scope, let lease):
            guard issued?.scope == scope, issued?.lease == lease else { throw Failure.disconnected }
            issued = nil
            await folders.disconnect(forgetFolder: forget)
            return ["connected": false, "savedFolder": await folders.remembered]
        case .transfer(let request):
            do {
                let result = try await folders.handle(request)
                return try JSONSerialization.jsonObject(with: result, options: .fragmentsAllowed)
            } catch {
                if !(await folders.connected) { issued = nil }
                throw error
            }
        }
    }

    static func main() async throws {
        let fm = FileManager.default
        // Foundation can display /private/tmp as /tmp. Resolve the actual
        // working directory and require the one freshly allocated parent.
        guard let dir = ProcessInfo.processInfo.environment["LA05_FIXTURE"],
              dir.range(of: "^/private/tmp/la05-contract-[a-zA-Z0-9]{6}$", options: .regularExpression) != nil,
              let actual = realpath(".", nil) else { exit(3) }
        defer { free(actual) }
        guard String(cString: actual) == dir else { exit(4) }
        let root = URL(fileURLWithPath: dir, isDirectory: true).appendingPathComponent("selected", isDirectory: true)
        if !fm.fileExists(atPath: root.path) {
            try fm.createDirectory(at: root, withIntermediateDirectories: false)
        }
        guard try fm.attributesOfItem(atPath: root.path)[.type] as? FileAttributeType == .typeDirectory,
              let secret = readLine(), UUID(uuidString: secret) != nil else { exit(5) }
        // Test-only handshake through the private pipe. No key on disk, in
        // command arguments or environment. The page never receives it.
        var host = HostContract(root, secret: secret)
        while let line = readLine() {
            let result: Any
            do { result = try await host.route(Data(line.utf8)) }
            catch { result = ["error": Failure.map(error).rawValue] }
            var bytes = try JSONSerialization.data(withJSONObject: result, options: [.fragmentsAllowed, .withoutEscapingSlashes])
            bytes.append(10)
            try FileHandle.standardOutput.write(contentsOf: bytes)
        }
        await host.folders.disconnect()
    }
}
#endif
