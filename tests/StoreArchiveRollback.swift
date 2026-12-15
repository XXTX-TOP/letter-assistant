#if MAC_APP_STORE && STORE_LEDGER_ROLLBACK
import Foundation
import CryptoKit

// Compile separately with the pre-bridge VaultStore. This process does not
// include personal sync code, a WebView, iCloud or real user preferences.
@main
private struct StoreArchiveRollback {
    static let passphrase="synthetic-archive-only"
    static let index=Data(#"{"kind":"发文","number":"TEST-001","subject":"合成记录"}"#.utf8)
    static let object=Data([0,1,4,5,0,255,6])
    static func digest(_ bytes:Data) -> String {
        SHA256.hash(data:bytes).map {String(format:"%02x",$0)}.joined()
    }
    static func check(_ value:Bool) throws {if !value {throw VaultFailure.invalid}}

    static func exercise() async throws {
        let args=CommandLine.arguments
        guard args.count==3,args[1].hasPrefix("/") else {throw VaultFailure.invalid}
        let base=URL(fileURLWithPath:args[1],isDirectory:true).resolvingSymlinksInPath()
        guard base.lastPathComponent.hasPrefix("StorePersonal-") else {throw VaultFailure.invalid}
        let root=base.appendingPathComponent("LA02-fixture",isDirectory:true)
        let parent=root.appendingPathComponent("Selected",isDirectory:true)
        let record=root.appendingPathComponent("StoreArchiveFolder.v1.plist")
        let fs=FileManager.default,vault=VaultStore()
        if args[2]=="legacy" {
            try fs.createDirectory(at:root,withIntermediateDirectories:false)
            try fs.createDirectory(at:parent,withIntermediateDirectories:false)
            let target=try VaultStore.target(parent)
            try check(!target.existing)
            let opened=try await vault.connect(target,password:passphrase,remember:false)
            let saved=try opened.url.bookmarkData(options:.minimalBookmark,includingResourceValuesForKeys:nil,relativeTo:nil)
            let data=try PropertyListSerialization.data(fromPropertyList:["vault":opened.id,"bookmark":saved] as [String:Any],
                                                       format:.binary,options:0)
            try data.write(to:record,options:.withoutOverwriting)
            for (isIndex,bytes) in [(true,index),(false,object)] {
                let request=try await vault.begin(sha:digest(bytes),index:isIndex,size:bytes.count)
                try check(try await vault.append(request.id,part:0,encoded:bytes.base64EncodedString())==bytes.count)
                try await vault.commit(request.id)
            }
            print("LA02 legacy writer created a synthetic archive, index and attachment")
        } else if args[2]=="rollback" {
            let entry=try PropertyListSerialization.propertyList(from:Data(contentsOf:record),format:nil)
            guard let prefs=entry as? [String:Any],let id=prefs["vault"] as? String,
                  let bytes=prefs["bookmark"] as? Data else {throw VaultFailure.invalid}
            var stale=false
            let folder=try URL(resolvingBookmarkData:bytes,options:[.withoutUI,.withoutMounting],
                               relativeTo:nil,bookmarkDataIsStale:&stale)
            try check(!stale)
            let target=try VaultStore.previouslyChosen(folder,expectedID:id)
            let access=try await vault.connect(target,password:passphrase,remember:false)
            try check(access.id==id && !access.remembered)
            let list=try await vault.listing()
            try check(list.count==1)
            for (isIndex,bytes) in [(true,index),(false,object)] {
                let token=isIndex ? list[0]:digest(bytes)
                let ticket=try await vault.openFile(token,index:isIndex)
                let loaded=try await vault.read(ticket.id,part:0)
                try check(Data(base64Encoded:loaded)==bytes)
            }
            print("LA02 legacy reader reopened the original bookmark, decrypted index and attachment")
        } else {throw VaultFailure.invalid}
    }

    static func main() async {
        do {try await exercise()}
        catch {print("LA02 ledger probe failed",(error as NSError).domain,(error as NSError).code);exit(1)}
    }
}
#endif
