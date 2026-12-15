import Foundation

// Pure admission checks. No real Apple identity, Drive, credentials or files.
@main struct GrantTest {
    typealias Vault = PersonalSyncVault
    static func main() async throws {
        let root = URL(fileURLWithPath:"/synthetic/selected",isDirectory:true)
        let child = try Vault.destination(root, mode:.create)
        let existing = Vault.Mode.existing(expectedScope:nil)
        let reused = try Vault.destination(child, mode:existing)
        precondition(child == reused && child.lastPathComponent == Vault.directory)
        for excluded in [root.appendingPathComponent(VaultStore.directory),
                         child.appendingPathComponent("nested"),
                         URL(string:"https://example.invalid")!] {
            do {
                _ = try Vault.destination(excluded, mode:existing)
                fatalError("Accepted a non-personal location")
            } catch Vault.Failure.scope {}
        }
        let session = Vault()
        do {
            // The false grant fails before any FileManager or VaultStore operation.
            _ = try await session.unlock(selected:root,mode:existing,password:"",authorization:{ false })
            fatalError("Accepted an inactive grant")
        } catch Vault.Failure.authority {}
        await session.invalidate()
        let outcome = await session.handle(Data("{}".utf8))
        precondition(String(decoding:outcome,as:UTF8.self) == #"{"error":"disconnected"}"#)
        precondition(Vault.Failure.map(VaultFailure.missing) == .waiting)
        precondition(Vault.Failure.map(VaultFailure.corrupt) == .checksum)
        precondition(Vault.Failure.map(VaultFailure.conflict) == .scope)
        precondition(Vault.Failure.map(CocoaError(.fileReadNoPermission)) == .authority)
        print("PASS • grant scope, invalidation, missing files and revoked permissions")
    }
}
