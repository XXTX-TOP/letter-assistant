import Foundation

// The contract-only executable provides these two OS observations from a
// private fixture. Neither the application nor an incoming message can inject
// a provider. Building with the test flag and no fixture is a compile error.
#if !LA05_CONTRACT_TEST
private enum PersonalDriveFacts {
    static func account() throws -> () -> Bool {
        guard let token = FileManager.default.ubiquityIdentityToken else {
            throw PersonalSyncVault.Failure.account
        }
        return {
            guard let current = FileManager.default.ubiquityIdentityToken else { return false }
            return token.isEqual(current)
        }
    }

    static func metadata(_ url: URL) throws -> URLResourceValues {
        try url.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey,
            .isUbiquitousItemKey, .ubiquitousItemIsSharedKey, .ubiquitousItemHasUnresolvedConflictsKey])
    }
}
#endif

// A single, revocable capability for a personal folder, separate from the
// completed-output ledger. Only native code can open it. No UI, bookmarks,
// Keychain calls, file URLs from JS or automatic connection on app launch.
actor PersonalSyncVault {
    static let directory = "文书助手个人资料"
    enum Mode: Sendable { case create, existing(expectedScope: String?) }
    struct Grant: Encodable, Sendable {
        let space = "personal/v1", authorized = true
        let scope: String, lease: String
    }
    enum Failure: String, Error {
        case account, authority, scope, offline, waiting, checksum, disconnected, unavailable
        static func map(_ error: Error) -> Self {
            if let reason = error as? Self { return reason }
            if let problem = error as? VaultFailure {
                switch problem {
                case .waiting, .missing: return .waiting
                case .changed, .conflict: return .scope
                case .corrupt, .invalid: return .checksum
                default: return .unavailable
                }
            }
            let issue = error as NSError
            if issue.domain == NSURLErrorDomain { return .offline }
            if issue.domain == NSCocoaErrorDomain {
                switch issue.code {
                case NSFileReadNoPermissionError, NSFileWriteNoPermissionError: return .authority
                case NSFileReadNoSuchFileError, NSFileNoSuchFileError: return .waiting
                default: break
                }
            }
            return .unavailable
        }
    }

    private var store: VaultStore?
    private var access: Grant?
    private var folder: URL?
    private var authorized: (@Sendable () -> Bool)?
    private var sameAccount: (() -> Bool)?
    private var closed = false, busy = false

    // The host keeps its security-scoped access active until invalidate returns.
    // A closed instance can never be pointed at a new account or a new folder.
    func invalidate() async {
        closed = true
        let previous = store
        store = nil; access = nil; folder = nil; authorized = nil; sameAccount = nil
        // VaultStore.forget() owns the ledger's preference and must not run here.
        await previous?.cancel()
    }

    private func checkSession() throws {
        guard !closed else { throw Failure.disconnected }
        guard authorized?() == true else { throw Failure.authority }
        guard sameAccount?() == true else { throw Failure.account }
    }

    static func destination(_ url: URL, mode: Mode) throws -> URL {
        guard url.isFileURL, url.baseURL == nil,
              !url.pathComponents.contains(VaultStore.directory),
              !url.pathComponents.contains("..") else { throw Failure.scope }
        let root = url.standardizedFileURL
        if root.lastPathComponent == directory {
            guard case .existing = mode else { throw Failure.scope }
            return root
        }
        guard !root.pathComponents.contains(directory) else { throw Failure.scope }
        return root.appendingPathComponent(directory, isDirectory: true)
    }

    private func requirePrivateDirectory(_ url: URL) throws {
        // Don't rely on a cached resource value after an account or sharing change.
        let fresh = URL(fileURLWithPath: url.path, isDirectory: true)
        guard fresh.resolvingSymlinksInPath().path == fresh.path else { throw Failure.scope }
        let info = try PersonalDriveFacts.metadata(fresh)
        guard info.isDirectory == true, info.isSymbolicLink == false,
              info.isUbiquitousItem == true, info.ubiquitousItemIsShared == false,
              info.ubiquitousItemHasUnresolvedConflicts != true else { throw Failure.scope }
    }

    func unlock(selected: URL, mode: Mode, password: String,
                authorization: @escaping @Sendable () -> Bool) async throws -> Grant {
        guard !closed, !busy, access == nil else { throw Failure.disconnected }
        guard authorization() else { throw Failure.authority }
        busy = true
        defer { busy = false }
        do {
            let target = try Self.destination(selected, mode: mode)
            let fm = FileManager.default
            sameAccount = try PersonalDriveFacts.account()
            authorized = authorization
            try checkSession()
            try requirePrivateDirectory(selected)
            let existing: Bool, expected: String?
            switch mode {
            case .create:
                // Creation must be an explicit first-device action. An empty
                // folder on a second device may simply be waiting for iCloud.
                // A parent selection may contain unrelated personal documents.
                // Only inspect the reserved paths, never enumerate the parent.
                for name in [Self.directory, VaultStore.marker] {
                    for candidate in [name, "." + name + ".icloud"] {
                        do {
                            _ = try fm.attributesOfItem(atPath: selected.appendingPathComponent(candidate).path)
                            throw Failure.scope
                        } catch CocoaError.fileReadNoSuchFile { continue }
                    }
                }
                existing = false; expected = nil
            case .existing(let scope):
                try requirePrivateDirectory(target)
                existing = true; expected = scope
            }
            try checkSession()
            let vault = VaultStore()
            store = vault
            let unlocked = try await vault.connect(.init(folder: target, existing: existing),
                                                   password: password, remember: false)
            try checkSession()
            try requirePrivateDirectory(target)
            guard expected == nil || expected == unlocked.id else { throw Failure.scope }
            let grant = Grant(scope: unlocked.id, lease: UUID().uuidString)
            folder = target; access = grant
            return grant
        } catch {
            await invalidate()
            // Preserve the native password prompt's own error, never return it to JS.
            if case VaultFailure.password = error { throw VaultFailure.password }
            throw Failure.map(error)
        }
    }

    private struct Command: Decodable {
        let space: String, scope: String, lease: String, op: String
        let cursor: String?, force: Bool?, token: String?, index: Bool?
        let size: Int?, id: String?, part: Int?, data: String?
    }
    private struct Listing: Encodable {
        let cursor: String, reset: Bool, added: [String], removed: [String]
    }
    private struct Ticket: Encodable {
        let id: String, name: String, size: Int, chunk: Int
        init(_ t: VaultStore.Ticket) {
            id = t.id; name = t.name; size = t.size; chunk = t.chunk
        }
    }

    // The host supplies JSON from the trusted main frame only. Return a
    // JSON fragment, including for primitive values. No paths or system errors.
    func handle(_ request: Data) async -> Data {
        guard !busy else { return Data(#"{"error":"unavailable"}"#.utf8) }
        busy = true
        defer { busy = false }
        do {
            try checkSession()
            guard let session = access, let vault = store, let root = folder,
                  request.count <= 560 * 1024,
                  let command = try? JSONDecoder().decode(Command.self, from: request),
                  command.space == session.space, command.scope == session.scope,
                  command.lease == session.lease else { throw Failure.disconnected }
            if !["pull", "push", "cancel"].contains(command.op) { try requirePrivateDirectory(root) }
            let value = try await perform(command, on: vault)
            try checkSession()
            return value
        } catch {
            let reason = Failure.map(error)
            if [.authority, .account, .scope].contains(reason) { await invalidate() }
            return Data("{\"error\":\"\(reason.rawValue)\"}".utf8)
        }
    }

    private func perform(_ cmd: Command, on vault: VaultStore) async throws -> Data {
        let json = JSONEncoder()
        switch cmd.op {
        case "list":
            guard let cursor = cmd.cursor, cursor.utf8.count <= 80,
                  let force = cmd.force else { throw Failure.checksum }
            // A prior write/open reply can be lost before JS sees its ticket.
            // This session serializes passes; only an abandoned part can remain.
            await vault.cancel()
            try checkSession()
            let delta = try await vault.inventory(after: cursor, force: force)
            return try json.encode(Listing(cursor: delta.cursor, reset: delta.reset,
                                           added: delta.added, removed: delta.removed))
        case "write", "open":
            guard let token = cmd.token, let index = cmd.index else { throw Failure.checksum }
            let maximum = index ? 128 * 1024 : 32 * 1024 * 1024
            let ticket: VaultStore.Ticket
            if cmd.op == "write" {
                guard let size = cmd.size, (1...maximum).contains(size) else { throw Failure.checksum }
                ticket = try await vault.begin(sha: token, index: index, size: size)
            } else {
                ticket = try await vault.openFile(token, index: index)
                guard ticket.size <= maximum else {
                    await vault.cancel(ticket.id)
                    throw Failure.checksum
                }
            }
            return try json.encode(Ticket(ticket))
        case "push":
            guard let id = cmd.id, let part = cmd.part, let data = cmd.data else { throw Failure.checksum }
            return try json.encode(try await vault.append(id, part: part, encoded: data))
        case "pull":
            guard let id = cmd.id, let part = cmd.part else { throw Failure.checksum }
            return try json.encode(try await vault.read(id, part: part))
        case "commit":
            guard let id = cmd.id else { throw Failure.checksum }
            try await vault.commit(id)
            return try json.encode(true)
        case "cancel":
            guard let id = cmd.id else { throw Failure.checksum }
            await vault.cancel(id)
            return try json.encode(true)
        default:
            throw Failure.checksum
        }
    }
}
