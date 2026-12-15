#if MAC_APP_STORE
import Foundation
import CryptoKit

// LA-05 owns the encrypted files and the iCloud account checks. The Store
// host owns the OS permission, the native prompt, and the lifetime of a lease.
// One new endpoint per attempt, never the ledger's VaultStore instance.
protocol StorePersonalEndpoint: Actor {
    func unlock(selected: URL, mode: PersonalSyncVault.Mode, password: String,
                authorization: @escaping @Sendable () -> Bool) async throws -> PersonalSyncVault.Grant
    func handle(_ request: Data) async -> Data
    func invalidate() async
}
extension PersonalSyncVault: StorePersonalEndpoint {}

struct StorePersonalBookmarks: Sendable {
    static let key=StoreFolderRole.personalKey
    // Read just the known archive identity so renaming or copying that
    // archive cannot turn it into a personal library. Never resolve its grant.
    var archiveScope: @Sendable () -> String? = {
        UserDefaults.standard.dictionary(forKey:StoreFolderRole.archiveKey)?["vault"] as? String
    }
    var read: @Sendable () -> [String:Any]? = {UserDefaults.standard.dictionary(forKey:key)}
    var write: @Sendable ([String:Any]?) -> Void = { record in
        if let record {UserDefaults.standard.set(record,forKey:key)}
        else {UserDefaults.standard.removeObject(forKey:key)}
    }
    var make: @Sendable (URL) throws -> Data = {
        try $0.bookmarkData(options:.withSecurityScope, includingResourceValuesForKeys:nil, relativeTo:nil)
    }
    var resolve: @Sendable (Data) throws -> StoreFileGrant = { bytes in
        var stale = false
        let url = try URL(resolvingBookmarkData:bytes, options:[.withSecurityScope,.withoutUI,.withoutMounting],
                          relativeTo:nil, bookmarkDataIsStale:&stale)
        guard !stale else {throw PersonalSyncVault.Failure.authority}
        return try StoreFileGrant(resolvedURL:url)
    }
}

// A security-scoped bookmark can follow a rename. Require a new explicit
// selection for a move, even if the folder still holds the same identity.
// Do not persist a path, password, Apple identity, or session token.
private struct FolderIdentity: Sendable, Equatable {
    let path: String
    let directory:StoreFolderNode
    let marker:StoreFolderNode?

    init(_ url:URL) throws {
        guard PersonalSyncVault.directory==StoreFolderRole.personalDirectory,
              StoreFolderRole.personal.accepts(url) else {
            throw PersonalSyncVault.Failure.scope
        }
        let resolved=url.resolvingSymlinksInPath().path
        // Darwin can spell the same system directory /tmp in the panel
        // and /private/tmp when resolving a bookmark. Do not canonicalize
        // arbitrary user-created aliases or permit an extra linked component.
        guard resolved==url.path || (url.path=="/private"+resolved &&
                (resolved.hasPrefix("/tmp/") || resolved.hasPrefix("/var/"))) else {
            throw PersonalSyncVault.Failure.scope
        }
        do {
            guard let node=try StoreFolderNode(url) else {throw VaultFailure.missing}
            directory=node
            marker=url.lastPathComponent==StoreFolderRole.personalDirectory
                ? try StoreFolderNode(url.appendingPathComponent(VaultStore.marker),folder:false):nil
        } catch VaultFailure.changed {throw PersonalSyncVault.Failure.scope}
        catch {throw PersonalSyncVault.Failure.authority}
        path=resolved
    }

    var location: Data {
        // A device number may change on remount. Require the stored path and
        // file ID here, and require LA-05 to verify the marker on every unlock.
        Data(SHA256.hash(data:Data("\(directory.inode)\0\(path.precomposedStringWithCanonicalMapping)".utf8)))
    }
}

// The synchronous authorization callback is called from LA-05's actor.
// Only a gate, never a scoped URL, is retained by that callback.
private final class PersonalGate: @unchecked Sendable {
    private let lock=NSLock()
    private var identity:FolderIdentity?
    init(_ identity:FolderIdentity) {self.identity=identity}
    func revoke() {lock.lock();identity=nil;lock.unlock()}
    func narrow(to folder:FolderIdentity) throws {
        lock.lock();defer {lock.unlock()}
        guard identity != nil else {throw PersonalSyncVault.Failure.disconnected}
        identity=folder
    }
    func valid() -> Bool {
        lock.lock();let before=identity;lock.unlock()
        guard let before else {return false}
        let current=try? FolderIdentity(URL(fileURLWithPath:before.path,isDirectory:true))
        lock.lock();defer {lock.unlock()}
        return identity == before && current == before
    }
}

actor StorePersonalFolders {
    typealias Failure = PersonalSyncVault.Failure
    typealias Mode = PersonalSyncVault.Mode
    typealias Grant = PersonalSyncVault.Grant
    static let maxRequest=560*1024
    private let bookmarks:StorePersonalBookmarks
    private let makeVault:@Sendable () -> any StorePersonalEndpoint

    struct Prompt:Sendable {
        fileprivate let id=UUID()
        let creating:Bool
        let remembered:Bool
        let displayPath:String   // Only for the native dialog. Never send this to WebKit.
    }
    struct Opened:Sendable {
        let grant:Grant
        let rememberFailed:Bool
    }
    private struct Candidate {
        let prompt:Prompt
        let access:StoreFileGrant
        let source:URL
        let destination:URL
        let mode:Mode
        let gate:PersonalGate
    }
    private var selected:Candidate?
    private var endpoint:(any StorePersonalEndpoint)?
    private var active:Grant?
    private var busy=false
    private var closing=false
    private var drained:CheckedContinuation<Void,Never>?
    private var retired=[CheckedContinuation<Void,Never>]()

    init(bookmarks:StorePersonalBookmarks = .init(),
         makeVault:@escaping @Sendable () -> any StorePersonalEndpoint = {PersonalSyncVault()}) {
        self.bookmarks=bookmarks
        self.makeVault=makeVault
    }

    static func validScope(_ scope:String) -> Bool {
        StoreFolderRole.validID(scope)
    }

    static func validLease(_ lease:String) -> Bool {
        (16...80).contains(lease.utf8.count) && lease.utf8.allSatisfy {
            $0==45 || (48...57).contains($0) || (65...90).contains($0) || (97...122).contains($0)
        }
    }

    var remembered:Bool {bookmarks.read() != nil}
    var rememberedScope:String? {
        guard let value=bookmarks.read()?["scope"] as? String,Self.validScope(value) else {return nil}
        return value
    }
    var connected:Bool {active != nil && !closing}

    func inspect() async -> (lease:String?,saved:Bool) {
        if let active,selected?.gate.valid() != true || active.scope==bookmarks.archiveScope() {
            await disconnect(forgetFolder:true)
        }
        return (active?.lease,remembered)
    }
    private func forget() {bookmarks.write(nil)}

    private func requireIdle() throws {
        guard !closing,!busy,endpoint==nil,selected==nil else {throw Failure.unavailable}
    }

    // The panel's grant stays live until cancellation or the end of the session.
    // Creating a new folder is never a fallback for a missing bookmark.
    func picked(_ panelURL:URL?, mode:Mode) throws -> Prompt? {
        let access=panelURL.map(StoreFileGrant.init(panelURL:))
        try requireIdle()
        guard let access else {return nil}
        return try prepare(access,mode:mode,location:nil)
    }

    private func prepare(_ access:StoreFileGrant, mode:Mode, location:Data?) throws -> Prompt {
        let root=try FolderIdentity(access.url)
        let url=root.path==access.url.path ? access.url:URL(fileURLWithPath:root.path,isDirectory:true)
        do {try StoreFolderRole.personal.checkParent(url)}
        catch VaultFailure.conflict {throw Failure.scope}
        catch {throw Failure.authority}
        let target=try PersonalSyncVault.destination(url,mode:mode)
        let creating:Bool
        let identity:FolderIdentity
        switch mode {
        case .create:
            creating=true
            identity=root
        case .existing(let expected):
            if let expected,(!Self.validScope(expected) || expected==bookmarks.archiveScope()) {throw Failure.scope}
            creating=false
            identity=try FolderIdentity(target)
        }
        if let location {
            guard target.path == url.path, location == identity.location else {throw Failure.authority}
        }
        let prompt=Prompt(creating:creating,remembered:location != nil,displayPath:target.path)
        selected=Candidate(prompt:prompt,access:access,source:url,destination:target,mode:mode,gate:PersonalGate(identity))
        return prompt
    }

    func restore(expectedScope:String?) throws -> Prompt? {
        try requireIdle()
        guard remembered else {return nil}
        guard let record=bookmarks.read(),
              let data=record["bookmark"] as? Data,!data.isEmpty,data.count<=1024*1024,
              let scope=record["scope"] as? String,Self.validScope(scope),
              let location=record["location"] as? Data,location.count==32 else {
            forget();throw Failure.authority
        }
        // A request targeting a different local journal must not erase a
        // perfectly usable authorization for the user's previous selection.
        guard expectedScope==nil || expectedScope==scope else {throw Failure.scope}
        do {
            return try prepare(bookmarks.resolve(data),mode:.existing(expectedScope:scope),location:location)
        } catch {
            forget()
            throw Failure.authority
        }
    }

    func cancel(_ prompt:Prompt) {
        guard !busy,!closing,endpoint==nil,selected?.prompt.id==prompt.id else {return}
        selected?.gate.revoke()
        selected=nil
    }

    private func finishRequest() {
        busy=false
        drained?.resume()
        drained=nil
    }

    // Reject further callbacks before asking the vault to stop. Its actor may
    // still be awaiting disk I/O, so retain the grant until BOTH calls return.
    func disconnect(forgetFolder:Bool=false) async {
        if forgetFolder {forget()}
        if closing {
            await withCheckedContinuation {retired.append($0)}
            return
        }
        closing=true
        active=nil
        selected?.gate.revoke()
        await endpoint?.invalidate()
        if busy {await withCheckedContinuation {drained=$0}}
        endpoint=nil
        selected=nil
        closing=false
        let completed=retired
        retired.removeAll()
        for waiter in completed {waiter.resume()}
    }

    func unlock(_ prompt:Prompt, password:String, remember:Bool=false) async throws -> Opened {
        guard !busy,!closing,endpoint==nil,let candidate=selected,
              candidate.prompt.id==prompt.id else {throw Failure.disconnected}
        guard password.count>=10,password.utf8.count<=1024 else {
            cancel(prompt)
            throw VaultFailure.password
        }
        let vault=makeVault()
        let gate=candidate.gate
        endpoint=vault
        busy=true
        do {
            guard gate.valid() else {throw Failure.authority}
            let grant=try await vault.unlock(selected:candidate.source,mode:candidate.mode,
                                             password:password,authorization:{gate.valid()})
            guard !closing else {throw Failure.disconnected}
            guard gate.valid() else {throw Failure.authority}
            guard Self.validScope(grant.scope),grant.scope != bookmarks.archiveScope(),
                  grant.space=="personal/v1",grant.authorized,
                  Self.validLease(grant.lease) else {throw Failure.scope}
            if case .existing(let expected?)=candidate.mode,grant.scope != expected {throw Failure.scope}
            let identity=try FolderIdentity(candidate.destination)
            try gate.narrow(to:identity)
            do {try candidate.access.reserve(.personal,id:grant.scope)}
            catch {throw Failure.scope}
            var failed=false
            forget()
            if remember {
                do {
                    // Even when a parent was selected, only the dedicated
                    // child may ever be opened again from a stored bookmark.
                    let bookmark=try bookmarks.make(candidate.destination)
                    guard !bookmark.isEmpty,bookmark.count<=1024*1024,gate.valid() else {throw Failure.authority}
                    bookmarks.write(["bookmark":bookmark,"scope":grant.scope,"location":identity.location])
                } catch {failed=true}
            }
            guard gate.valid() else {forget();throw Failure.authority}
            active=grant
            finishRequest()
            return Opened(grant:grant,rememberFailed:failed)
        } catch {
            finishRequest()
            if closing {throw Failure.disconnected}
            let reason=Failure.map(error)
            await disconnect(forgetFolder:prompt.remembered && [.account,.authority,.scope].contains(reason))
            if case VaultFailure.password=error {throw VaultFailure.password}
            throw reason
        }
    }

    // Only the authenticated grant leaves the native layer. No path, password,
    // scope hint or bookmark is inferred from a data-plane request.
    private struct Envelope: Decodable {
        let space:String,scope:String,lease:String,op:String
    }
    private struct Problem: Decodable {let error:String}
    private static let commands:Set<String>=["list","write","open","push","pull","commit","cancel"]

    func handle(_ request:Data) async throws -> Data {
        guard !closing,let grant=active,let gate=selected?.gate,let vault=endpoint else {throw Failure.disconnected}
        guard !busy else {throw Failure.unavailable}
        guard request.count<=Self.maxRequest,let cmd=try? JSONDecoder().decode(Envelope.self,from:request),
              cmd.space==grant.space,cmd.scope==grant.scope,cmd.lease==grant.lease,
              Self.commands.contains(cmd.op) else {throw Failure.disconnected}
        guard gate.valid() else {
            await disconnect(forgetFolder:true)
            throw Failure.authority
        }
        if grant.scope==bookmarks.archiveScope() {
            await disconnect(forgetFolder:true)
            throw Failure.scope
        }
        busy=true
        let result=await vault.handle(request)
        finishRequest()
        guard !closing,active?.lease==grant.lease else {throw Failure.disconnected}
        guard gate.valid() else {
            await disconnect(forgetFolder:true)
            throw Failure.authority
        }
        if let problem=try? JSONDecoder().decode(Problem.self,from:result) {
            let reason=Failure(rawValue:problem.error) ?? .unavailable
            if [.authority,.account,.scope].contains(reason) {await disconnect(forgetFolder:true)}
            else if reason == .disconnected {await disconnect()}
            throw reason
        }
        return result
    }
}
#endif
