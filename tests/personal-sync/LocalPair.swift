import Foundation
import Darwin

// The host (LA-02) owns the folder grant and its lifetime. Model only the
// choices the personal bridge consumes. No bookmarks, account APIs or real
// user-selected paths. The actual personal destination rules still apply.
private struct FolderChoice {
    let target: VaultStore.Target
    let expectedID: String?

    init(root: URL, side: String, action: String?, expectedID: String?, known: String?) throws {
        let selected = root.appendingPathComponent(side, isDirectory: true)
        let fm = FileManager.default
        guard try fm.attributesOfItem(atPath: selected.path)[.type] as? FileAttributeType == .typeDirectory
            else { exit(4) }
        let mode: PersonalSyncVault.Mode
        switch action {
        case "create" where side == "A" && expectedID == nil && known == nil:
            mode = .create
        case "existing" where known == nil || expectedID == known:
            mode = .existing(expectedScope: expectedID)
        default: throw PersonalSyncVault.Failure.scope
        }
        let folder = try PersonalSyncVault.destination(selected, mode: mode)
        // URL resolution on macOS can spell /private/tmp as /tmp for existing
        // files. Inspect each component without following a symlink instead.
        do {
            guard try fm.attributesOfItem(atPath: folder.path)[.type] as? FileAttributeType == .typeDirectory,
                  action == "existing" else { throw PersonalSyncVault.Failure.scope }
        } catch CocoaError.fileReadNoSuchFile {
            guard action == "create" else { throw PersonalSyncVault.Failure.waiting }
        }
        target = .init(folder: folder, existing: action == "existing")
        self.expectedID = expectedID
    }
}

// A real, reproducible write error inside this single-purpose child. The
// soft file-size limit is process-local and restored before sending a reply.
// Never touch the shell, the parent or the machine's disk space.
private func writeFailure(_ vault: VaultStore, id: String, encoded: String) async -> PersonalSyncVault.Failure {
    var saved = rlimit()
    guard getrlimit(RLIMIT_FSIZE, &saved) == 0 else { exit(10) }
    var limit = saved
    limit.rlim_cur = 384 * 1024 + 28 // first sealed block, including nonce and tag
    guard limit.rlim_cur < saved.rlim_cur else { exit(11) }
    let prior = signal(SIGXFSZ, SIG_IGN)
    guard setrlimit(RLIMIT_FSIZE, &limit) == 0 else { exit(12) }
    defer {
        guard setrlimit(RLIMIT_FSIZE, &saved) == 0 else { exit(13) }
        signal(SIGXFSZ, prior)
    }
    do {
        _ = try await vault.append(id, part: 1, encoded: encoded)
        exit(14) // The fault must be observed, not assumed.
    } catch {
        let issue = error as NSError
        let cause = (issue.userInfo[NSUnderlyingErrorKey] as? NSError) ?? issue
        guard cause.domain == NSPOSIXErrorDomain, cause.code == EFBIG else {
            fputs("Unexpected write fault \(issue.domain) \(issue.code) \(cause.code)\n", stderr)
            exit(15)
        }
        return PersonalSyncVault.Failure.map(error)
    }
}

// Only a test fixture. The two directory replicas are never connected to an
// Apple identity. The transport and ciphertext implementation is VaultStore.
@main struct LocalPair {
    static func emit(_ value: Any) throws {
        var line = try JSONSerialization.data(withJSONObject: value,
                                              options: [.fragmentsAllowed, .withoutEscapingSlashes])
        line.append(10)
        try FileHandle.standardOutput.write(contentsOf: line)
    }

    static func main() async throws {
        let path = FileManager.default.currentDirectoryPath
        guard path.hasPrefix("/private/tmp/letter-la05-test-"),
              URL(fileURLWithPath:path).deletingLastPathComponent().path == "/private/tmp",
              ProcessInfo.processInfo.environment["LA05_FIXTURE"] == path else { exit(2) }
        let root = URL(fileURLWithPath:path,isDirectory:true)
        let password = UUID().uuidString
        var connections = [String: (VaultStore, PersonalSyncVault.Grant)]()
        var scopes = [String: String]()
        var revoked = [String: PersonalSyncVault.Failure]()
        while let line = readLine() {
            guard let message = try JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any],
                  let side = message["side"] as? String, ["A","B"].contains(side),
                  let op = message["op"] as? String else { exit(3) }
            do {
                if op == "mount" {
                    let choice = try FolderChoice(root: root, side: side, action: message["action"] as? String,
                        expectedID: message["expectedID"] as? String, known: scopes[side])
                    let vault = VaultStore(suite:"test.la05." + UUID().uuidString)
                    let access = try await vault.connect(choice.target, password: password, remember: false)
                    guard !access.cloud, !access.remembered else { exit(5) }
                    guard choice.expectedID == nil || choice.expectedID == access.id else {
                        throw PersonalSyncVault.Failure.scope
                    }
                    let grant = PersonalSyncVault.Grant(scope: access.id, lease: UUID().uuidString)
                    if let (previous, _) = connections[side] { await previous.cancel() }
                    scopes[side] = access.id
                    revoked[side] = nil
                    connections[side] = (vault, grant)
                    try emit(try JSONSerialization.jsonObject(with: JSONEncoder().encode(grant)))
                    continue
                }
                guard let (vault, grant) = connections[side],
                      message["space"] as? String == grant.space,
                      message["scope"] as? String == grant.scope,
                      message["lease"] as? String == grant.lease else {
                    throw PersonalSyncVault.Failure.disconnected
                }
                if let reason = revoked[side] {
                    connections[side] = nil
                    throw reason
                }
                let token = message["token"] as? String ?? ""
                let index = message["index"] as? Bool ?? false
                let id = message["id"] as? String ?? ""
                let part = message["part"] as? Int ?? -1
                switch op {
                case "revoke", "signOut":
                    await vault.cancel()
                    revoked[side] = op == "revoke" ? .authority : .account
                    try emit(true)
                case "list":
                    await vault.cancel()
                    let delta = try await vault.inventory(after: message["cursor"] as? String ?? "",
                                                          force: message["force"] as? Bool ?? false)
                    try emit(["cursor":delta.cursor, "reset":delta.reset,
                              "added":delta.added, "removed":delta.removed] as [String: Any])
                case "write", "open":
                    let t: VaultStore.Ticket
                    if op == "write" {
                        t = try await vault.begin(sha:token, index:index, size:message["size"] as? Int ?? 0)
                    } else {
                        t = try await vault.openFile(token, index:index)
                    }
                    try emit(["id":t.id, "size":t.size, "name":t.name, "chunk":t.chunk] as [String: Any])
                case "push":
                    let raw = message["data"] as? String ?? ""
                    if message["failWrite"] as? Bool == true {
                        guard part == 1, side == "A" else { exit(7) }
                        let failure = await writeFailure(vault, id: id, encoded: raw)
                        try emit(["error": failure.rawValue, "testFault": "EFBIG"])
                        continue
                    }
                    try emit(try await vault.append(id, part:part, encoded:raw))
                case "pull": try emit(try await vault.read(id, part:part))
                case "commit": try await vault.commit(id); try emit(true)
                case "cancel": await vault.cancel(id); try emit(true)
                default: exit(6)
                }
            } catch {
                let reason = PersonalSyncVault.Failure.map(error)
                if reason == .unavailable {
                    let issue = error as NSError
                    try FileHandle.standardError.write(contentsOf:Data("\(op) \(issue.domain) \(issue.code)\n".utf8))
                }
                try emit(["error":reason.rawValue])
            }
        }
        for (vault, _) in connections.values { await vault.cancel() }
    }
}
