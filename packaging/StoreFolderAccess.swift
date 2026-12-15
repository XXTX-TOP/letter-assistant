#if MAC_APP_STORE
import Foundation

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
    deinit {url.stopAccessingSecurityScopedResource()}
}

// User-initiated reconnect only. This saves neither a passphrase nor a key.
// Neither the bookmark bytes nor the folder URL ever enter the editor.
actor StoreArchiveBookmark {
    private let preferences=UserDefaults.standard
    private let key="StoreArchiveFolder.v1"
    struct Choice:Sendable {
        let grant:StoreFileGrant
        let target:VaultStore.Target
        let expectedID:String?
    }

    func forget() {
        preferences.removeObject(forKey:key)
    }

    func picked(_ url:URL)throws->Choice {
        let grant=StoreFileGrant(panelURL:url)
        return Choice(grant:grant,target:try VaultStore.target(url),expectedID:nil)
    }

    // Never create a new vault from an old bookmark. Also check the ID again
    // after authentication in case the directory changed while prompting.
    func resolve()throws->Choice? {
        guard preferences.object(forKey:key) != nil else {return nil}
        do {
            guard let record=preferences.dictionary(forKey:key),
                  let data=record["bookmark"] as? Data,!data.isEmpty,data.count<=1024*1024,
                  let id=record["vault"] as? String,id.utf8.count==64 else {throw VaultFailure.invalid}
            var stale=false
            let url=try URL(resolvingBookmarkData:data,options:[.withSecurityScope,.withoutUI,.withoutMounting],
                            relativeTo:nil,bookmarkDataIsStale:&stale)
            // When stale, require explicit re-selection, even if a same-name
            // replacement exists. Do not follow aliases into another vault.
            guard !stale else {throw VaultFailure.changed}
            let grant=try StoreFileGrant(resolvedURL:url)
            let target=try VaultStore.previouslyChosen(url,expectedID:id)
            return Choice(grant:grant,target:target,expectedID:id)
        } catch {
            forget()
            throw error
        }
    }

    func remember(_ access:VaultStore.Access)throws {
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
