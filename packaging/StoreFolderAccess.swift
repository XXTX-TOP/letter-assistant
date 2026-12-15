#if MAC_APP_STORE
import Foundation
import Darwin

// Both folders currently contain VaultStore markers. Only compare a known
// marker ID. A folder name by itself cannot authenticate an encrypted copy.
enum StoreFolderRole: Sendable {
    case archive, personal
    static let personalDirectory="文书助手个人资料"
    static let archiveKey="StoreArchiveFolder.v1"
    static let personalKey="StorePersonalFolder.v1"

    static func validID(_ value:String)->Bool {
        value.utf8.count==64 && value.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
    }
    func accepts(_ url:URL)->Bool {
        guard url.isFileURL,url.baseURL==nil,
              url.host==nil || url.host=="" || url.host=="localhost" else {return false}
        let other=self == .personal ? VaultStore.directory:Self.personalDirectory
        let own=self == .personal ? Self.personalDirectory:VaultStore.directory
        let parts=url.pathComponents
        return !parts.contains("..") && !parts.contains(other) && !parts.dropLast().contains(own)
    }
    // A renamed library must not become a parent for a new one. Inspect
    // only the reserved entries, never enumerate an unrelated directory.
    func checkParent(_ url:URL)throws {
        let name=self == .personal ? Self.personalDirectory:VaultStore.directory
        guard url.lastPathComponent != name else {return}
        for entry in [VaultStore.marker,"."+VaultStore.marker+".icloud","."+name+".icloud"] {
            var info=stat()
            guard lstat(url.appendingPathComponent(entry).path,&info) != 0 else {throw VaultFailure.conflict}
            guard errno==ENOENT else {throw VaultFailure.unavailable}
        }
    }
}

// A sheet can remain open after the selected folder has moved. Compare
// existing nodes again before creating anything or accepting the key.
struct StoreFolderNode:Sendable,Equatable {
    let device:dev_t,inode:ino_t
    let modified:Int,modifiedNanos:Int,changed:Int,changedNanos:Int
    let bytes:off_t
    init?(_ url:URL,folder:Bool=true)throws {
        var s=stat()
        guard lstat(url.path,&s)==0 else {
            if errno==ENOENT {return nil}
            throw VaultFailure.unavailable
        }
        guard s.st_mode & S_IFMT == (folder ? S_IFDIR:S_IFREG),folder || s.st_nlink==1
            else {throw VaultFailure.changed}
        device=s.st_dev;inode=s.st_ino
        // A restored file can retain its inode, size and modification date.
        // Also require the status change time observed at selection. Keep
        // folder timestamps out of the comparison so normal edits to
        // siblings do not invalidate the grant. No extra filesystem calls.
        bytes=folder ? 0:s.st_size
        modified=folder ? 0:s.st_mtimespec.tv_sec
        modifiedNanos=folder ? 0:s.st_mtimespec.tv_nsec
        changed=folder ? 0:s.st_ctimespec.tv_sec
        changedNanos=folder ? 0:s.st_ctimespec.tv_nsec
    }
}
// The lifetime is that of the grant. Do not remember a new preference
// when the user chose a one-time connection. A claim is atomic even when
// the ledger and personal actors finish unlocking at the same instant.
private final class StoreFolderClaims: @unchecked Sendable {
    static let shared=StoreFolderClaims()
    private let lock=NSLock()
    private var active=[ObjectIdentifier:(StoreFolderRole,String)]()

    func reserve(_ owner:StoreFileGrant,role:StoreFolderRole,id:String)throws {
        let key=ObjectIdentifier(owner)
        lock.lock();defer {lock.unlock()}
        guard StoreFolderRole.validID(id), active[key]==nil,
              !active.values.contains(where:{$0.0 != role && $0.1==id}) else {throw VaultFailure.conflict}
        active[key]=(role,id)
    }
    func release(_ owner:StoreFileGrant) {
        lock.lock();defer {lock.unlock()}
        active[ObjectIdentifier(owner)]=nil
    }
}

// Open/save panels already start access. Bookmarks need one explicit start.
// Keep the original URL alive and relinquish exactly one grant on every exit.
final class StoreFileGrant:Sendable {
    let url:URL
    init(panelURL:URL) {url=panelURL}
    init(resolvedURL:URL)throws {
        guard resolvedURL.isFileURL,resolvedURL.startAccessingSecurityScopedResource() else {
            throw VaultFailure.unavailable
        }
        url=resolvedURL
    }
    func reserve(_ role:StoreFolderRole,id:String)throws {
        try StoreFolderClaims.shared.reserve(self,role:role,id:id)
    }
    deinit {
        StoreFolderClaims.shared.release(self)
        url.stopAccessingSecurityScopedResource()
    }
}

// User-initiated reconnect only. This saves neither a passphrase nor a key.
// Neither the bookmark bytes nor the folder URL ever enter the editor.
actor StoreArchiveBookmark {
    private let preferences=UserDefaults.standard
    private let key=StoreFolderRole.archiveKey
    private let personalScope:@Sendable ()->String?

    init(personalScope:@escaping @Sendable ()->String?={
        UserDefaults.standard.dictionary(forKey:StoreFolderRole.personalKey)?["scope"] as? String
    }) {self.personalScope=personalScope}

    fileprivate typealias Node=StoreFolderNode
    struct Choice:Sendable {
        let grant:StoreFileGrant
        let target:VaultStore.Target
        let expectedID:String?
        fileprivate let source:Node
        fileprivate let path:String
        fileprivate let folder:Node?
        fileprivate let marker:Node?
        fileprivate init(_ access:StoreFileGrant,_ destination:VaultStore.Target,_ id:String?)throws {
            guard let node=try Node(access.url) else {throw VaultFailure.missing}
            source=node
            path=access.url.standardizedFileURL.resolvingSymlinksInPath().path
            let root=destination.folder
            guard root.path==path || root.deletingLastPathComponent().path==path else {throw VaultFailure.changed}
            folder=try Node(destination.folder)
            marker=try Node(destination.folder.appendingPathComponent(VaultStore.marker),folder:false)
            guard destination.existing == (marker != nil) else {throw VaultFailure.changed}
            grant=access;target=destination;expectedID=id
        }
        fileprivate func check(after:Bool)throws {
            let url=grant.url
            let resolved=url.standardizedFileURL.resolvingSymlinksInPath()
            guard StoreFolderRole.archive.accepts(resolved),try Node(url)==source,
                  resolved.path==path
                else {throw VaultFailure.changed}
            try StoreFolderRole.archive.checkParent(resolved)
            let current=try Node(target.folder)
            let file=try Node(target.folder.appendingPathComponent(VaultStore.marker),folder:false)
            if after && !target.existing {
                guard current != nil,file != nil,folder==nil || folder==current else {throw VaultFailure.changed}
            } else if current != folder || file != marker {throw VaultFailure.changed}
        }
    }

    func forget() {
        preferences.removeObject(forKey:key)
    }

    func picked(_ url:URL)throws->Choice {
        let grant=StoreFileGrant(panelURL:url)
        try checkPath(url)
        let target=try VaultStore.target(url)
        if target.existing,let other=personalScope() {
            guard StoreFolderRole.validID(other) else {throw VaultFailure.invalid}
            do {
                _=try VaultStore.previouslyChosen(target.folder,expectedID:other)
                throw VaultFailure.conflict
            } catch VaultFailure.changed {
                // A different marker is expected. Check the authenticated
                // ID again in unlock before returning any access to the host.
            }
        }
        return try Choice(grant,target,nil)
    }

    private func checkPath(_ url:URL)throws {
        guard StoreFolderRole.archive.accepts(url) else {throw VaultFailure.conflict}
        let resolved=url.standardizedFileURL.resolvingSymlinksInPath()
        guard StoreFolderRole.archive.accepts(resolved) else {throw VaultFailure.conflict}
        try StoreFolderRole.archive.checkParent(resolved)
    }

    func unlock(_ choice:Choice,using store:VaultStore,password:String)async throws->VaultStore.Access {
        try choice.check(after:false)
        let joined=try await store.connect(choice.target,password:password,remember:false)
        do {
            try choice.check(after:true)
            guard choice.expectedID==nil || choice.expectedID==joined.id else {throw VaultFailure.changed}
            guard joined.id != personalScope() else {throw VaultFailure.conflict}
            try choice.grant.reserve(.archive,id:joined.id)
            return joined
        } catch {
            _=await store.forget()
            throw error
        }
    }

    // Never create a new vault from an old bookmark. Also check the ID again
    // after authentication in case the directory changed while prompting.
    func resolve()throws->Choice? {
        guard preferences.object(forKey:key) != nil else {return nil}
        do {
            guard let record=preferences.dictionary(forKey:key),
                  let data=record["bookmark"] as? Data,!data.isEmpty,data.count<=1024*1024,
                  let id=record["vault"] as? String,StoreFolderRole.validID(id),id != personalScope() else {throw VaultFailure.invalid}
            var stale=false
            let url=try URL(resolvingBookmarkData:data,options:[.withSecurityScope,.withoutUI,.withoutMounting],
                            relativeTo:nil,bookmarkDataIsStale:&stale)
            // When stale, require explicit re-selection, even if a same-name
            // replacement exists. Do not follow aliases into another vault.
            guard !stale else {throw VaultFailure.changed}
            let grant=try StoreFileGrant(resolvedURL:url)
            try checkPath(url)
            let target=try VaultStore.previouslyChosen(url,expectedID:id)
            return try Choice(grant,target,id)
        } catch {
            forget()
            throw error
        }
    }

    func remember(_ access:VaultStore.Access)throws {
        guard access.id != personalScope() else {throw VaultFailure.conflict}
        try checkPath(access.url)
        forget()
        // A parent may have been selected when creating an archive. Persist
        // authorization only to the actual archive, never its siblings.
        _=try VaultStore.previouslyChosen(access.url,expectedID:access.id)
        let data=try access.url.bookmarkData(options:.withSecurityScope,includingResourceValuesForKeys:nil,relativeTo:nil)
        guard !data.isEmpty,data.count<=1024*1024 else {throw VaultFailure.invalid}
        preferences.set(["bookmark":data,"vault":access.id] as [String:Any],forKey:key)
    }
}
#endif
