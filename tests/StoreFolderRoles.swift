#if MAC_APP_STORE && STORE_PERSONAL_TEST
import Foundation

extension StorePersonalAccessTest {
    private static func archiveDenied(_ reason:VaultFailure,_ run:()async throws->Void)async throws {
        do {try await run();throw Mismatch(label:"archive accepted a wrong or changed directory")}
        catch let error as VaultFailure {try expect(error==reason,"unexpected archive failure "+String(describing:error))}
    }

    // File providers can preserve the modification date of a restored
    // encrypted marker. Neither a grant nor a waiting prompt may follow it.
    static func retainedTime() async throws {
        try fs.createDirectory(at:root,withIntermediateDirectories:false)
        try fs.createDirectory(at:parent,withIntermediateDirectories:false)
        let fixed=Date(timeIntervalSince1970:1_600_000_000)
        func setTime(_ url:URL)throws {
            try fs.setAttributes([.modificationDate:fixed],ofItemAtPath:url.path)
        }
        func replace(_ url:URL,with data:Data)throws {
            let first=try fs.attributesOfItem(atPath:url.path)
            let h=try FileHandle(forWritingTo:url)
            try h.write(contentsOf:data)
            try h.close()
            try setTime(url)
            let now=try fs.attributesOfItem(atPath:url.path)
            for key:FileAttributeKey in [.systemNumber,.systemFileNumber,.size,.modificationDate] {
                try expect((first[key] as? NSObject)?.isEqual(now[key])==true,"fixture did not retain "+key.rawValue)
            }
            try expect(try Data(contentsOf:url)==data,"failed to update marker")
        }
        let primary=VaultStore(),secondary=VaultStore()
        let original=try await primary.connect(.init(folder:child,existing:false),password:password,remember:false)
        let other=try await secondary.connect(.init(folder:parent.appendingPathComponent(VaultStore.directory),existing:false),
            password:password,remember:false)
        _=await primary.forget()
        _=await secondary.forget()
        let personalFile=child.appendingPathComponent(VaultStore.marker)
        let ledgerFile=other.url.appendingPathComponent(VaultStore.marker)
        let left=try Data(contentsOf:personalFile),right=try Data(contentsOf:ledgerFile)
        try expect(left != right && left.count==right.count,"expected two different encrypted markers")
        let draft=root.appendingPathComponent("local.草稿.json")
        try file.write(to:draft,options:.withoutOverwriting)
        try setTime(personalFile)
        try setTime(ledgerFile)
        let probe=Probe(),personal=StorePersonalFolders(bookmarks:storage(),makeVault:{LocalEndpoint(probe)})
        let archive=StoreArchiveBookmark(personalScope:{nil})
        let prompt=try await personal.picked(child,mode:.existing(expectedScope:original.id))!
        let opened=try await personal.unlock(prompt,password:password,remember:true)
        let waiting=try await archive.picked(other.url)
        try template.write(to:child.appendingPathComponent("another-template.json"),options:.withoutOverwriting)
        try attachment.write(to:other.url.appendingPathComponent("other.bin"),options:.withoutOverwriting)
        let valid=await personal.inspect()
        try expect(valid.lease==opened.grant.lease && valid.saved,"sibling edits revoked an unchanged grant")
        // In-place writes to the two temporary markers, same inode, size and date.
        try replace(personalFile,with:right)
        try replace(ledgerFile,with:left)
        var refused=false
        do {_=try await personal.handle(request(opened.grant))}
        catch Failure.authority {refused=true}
        let leftOver=await personal.inspect()
        let calls=await probe.calls
        // End the personal grant before testing the unrelated waiting archive prompt.
        await personal.disconnect(forgetFolder:true)
        var stopped=false
        do {_=try await archive.unlock(waiting,using:secondary,password:password)}
        catch VaultFailure.changed {stopped=true}
        _=await secondary.forget()
        print("LA02 same-size same-inode restored-mtime marker. Requests sent",calls,
              "personal stopped",refused,"archive prompt stopped",stopped)
        try expect(refused && stopped && leftOver.lease==nil && !leftOver.saved && calls==0,
                   "followed a replaced marker with its original modification time")
        try expect(try Data(contentsOf:draft)==file && Data(contentsOf:personalFile)==right &&
            Data(contentsOf:ledgerFile)==left && !fs.fileExists(atPath:ledgerPreference.path),"unexpected write")
        print("LA02 retained-time test left the draft and both substituted markers unchanged")
    }

    static func roles()async throws {
        try expect(StoreFolderRole.personalDirectory==PersonalSyncVault.directory,"LA-05 folder name drift")
        try expect(StoreFolderRole.archiveKey==localKey && StoreFolderRole.personalKey != localKey,"key collision")
        func directory(_ name:String,under base:URL=root)throws->URL {
            let url=base.appendingPathComponent(name,isDirectory:true)
            try fs.createDirectory(at:url,withIntermediateDirectories:false)
            return url
        }
        func marker(_ url:URL)->URL {url.appendingPathComponent(VaultStore.marker)}
        try fs.createDirectory(at:root,withIntermediateDirectories:false)
        try fs.createDirectory(at:parent,withIntermediateDirectories:false)
        let probe=Probe(), saved=storage()
        let personal=StorePersonalFolders(bookmarks:saved,makeVault:{LocalEndpoint(probe)})
        let archive=StoreArchiveBookmark(personalScope:{nil})
        let vault=VaultStore()
        let prompt=try await personal.picked(parent,mode:.create)!
        let grant=try await personal.unlock(prompt,password:password)
        try expect(!foldersRemembered(),"unexpected personal preference")
        let original=try Data(contentsOf:marker(child))
        let draft=child.appendingPathComponent("synthetic.json")
        try file.write(to:draft,options:.withoutOverwriting)
        let inner=try directory("attachments",under:child)
        let alias=root.appendingPathComponent("alias")
        try fs.createSymbolicLink(at:alias,withDestinationURL:inner)
        let renamed=try directory("renamed")
        try original.write(to:marker(renamed),options:.withoutOverwriting)
        let pending=try directory("pending")
        try Data().write(to:pending.appendingPathComponent("."+VaultStore.marker+".icloud"),options:.withoutOverwriting)
        for url in [child,inner,alias,renamed,pending] {
            try await archiveDenied(.conflict){_=try await archive.picked(url)}
            try expect(!fs.fileExists(atPath:url.appendingPathComponent(VaultStore.directory).path),"nested library")
        }
        print("LA02 rejected personal root, descendant, alias, renamed marker and cloud placeholder")
        // Two different roles may share a parent, never a marker identity.
        let picked=try await archive.picked(parent)
        try expect(picked.expectedID==nil && !picked.target.existing,"manual selection became persistent")
        let ledger=try await archive.unlock(picked,using:vault,password:password)
        try expect(ledger.id != grant.grant.scope && !ledger.remembered,"same library or persisted password")
        let ledgerBytes=try Data(contentsOf:marker(ledger.url))
        let copyAsLedger=try directory(VaultStore.directory,under:directory("wrong-archive"))
        try original.write(to:marker(copyAsLedger),options:.withoutOverwriting)
        let known=StoreArchiveBookmark(personalScope:{grant.grant.scope})
        try await archiveDenied(.conflict){_=try await known.picked(copyAsLedger)}
        let other=VaultStore()
        let transient=try await archive.picked(copyAsLedger)
        try await archiveDenied(.conflict){_=try await archive.unlock(transient,using:other,password:password)}
        let reusable=try await known.picked(ledger.url)
        let second=try await known.unlock(reusable,using:other,password:password)
        try expect(second.id==ledger.id,"rejected grant left the vault connected")
        _=await other.forget()
        print("LA02 accepted siblings, blocked remembered and live personal copies, reselected original archive")

        await personal.disconnect()
        try await denied(.scope){_=try await personal.picked(renamed,mode:.create)}
        let copyAsPersonal=try directory(PersonalSyncVault.directory,under:directory("wrong-personal"))
        try ledgerBytes.write(to:marker(copyAsPersonal),options:.withoutOverwriting)
        let wrong=try await personal.picked(copyAsPersonal,mode:.existing(expectedScope:nil))!
        try await denied(.scope){_=try await personal.unlock(wrong,password:password)}
        try expect(await probe.calls==0,"wrong role received a data request")
        let good=try await personal.picked(child,mode:.existing(expectedScope:grant.grant.scope))!
        let again=try await personal.unlock(good,password:password)
        try expect(again.grant.scope==grant.grant.scope && again.grant.lease != grant.grant.lease,"fresh session")
        await personal.disconnect()
        print("LA02 rejected live archive as personal, no backend requests, reconnected with a fresh lease")

        let switching=try directory(PersonalSyncVault.directory,under:directory("pending-personal"))
        try original.write(to:marker(switching),options:.withoutOverwriting)
        let awaiting=try await personal.picked(switching,mode:.existing(expectedScope:nil))!
        try ledgerBytes.write(to:marker(switching),options:.atomic)
        try await denied(.authority){_=try await personal.unlock(awaiting,password:password)}
        try original.write(to:marker(switching),options:.atomic)
        let selected=try await personal.picked(switching,mode:.existing(expectedScope:nil))!
        let live=try await personal.unlock(selected,password:password,remember:true)
        try expect(foldersRemembered(),"active grant not remembered in isolated storage")
        try ledgerBytes.write(to:marker(switching),options:.atomic)
        let check=await personal.inspect()
        try expect(check.lease==nil && !check.saved,"live marker substitution went unnoticed")
        try await denied(.disconnected){_=try await personal.handle(request(live.grant))}
        try expect(await probe.calls==0,"read through replaced marker")
        try expect(try Data(contentsOf:marker(switching))==ledgerBytes,"overwrote substituted marker")
        print("LA02 rejected personal marker swaps before and after unlock, no request reached backend")

        let fresh=try directory("first-selection")
        let stale=try await archive.picked(fresh)
        let moved=root.appendingPathComponent("moved",isDirectory:true)
        try fs.moveItem(at:fresh,to:moved)
        try fs.createDirectory(at:fresh,withIntermediateDirectories:false)
        try await archiveDenied(.changed){_=try await archive.unlock(stale,using:other,password:password)}
        for place in [fresh,moved] {
            try expect(try fs.contentsOfDirectory(atPath:place.path).isEmpty,"wrote under moved or replaced parent")
        }
        let switched=try directory(VaultStore.directory,under:directory("changed-marker"))
        try ledgerBytes.write(to:marker(switched),options:.withoutOverwriting)
        let staleFile=try await archive.picked(switched)
        let handle=try FileHandle(forWritingTo:marker(switched))
        try handle.write(contentsOf:original)
        try handle.close()
        try await archiveDenied(.changed){_=try await archive.unlock(staleFile,using:other,password:password)}
        try expect(try Data(contentsOf:marker(switched))==original,"wrote to changed marker")
        try expect(try Data(contentsOf:marker(ledger.url))==ledgerBytes,"changed original ledger")
        try expect(try Data(contentsOf:marker(child))==original,"changed personal library")
        try expect(try Data(contentsOf:draft)==file && !foldersRemembered(),"draft or preference changed")
        try expect(!fs.fileExists(atPath:ledgerPreference.path),"unexpected saved archive preference")
        _=await vault.forget()
        print("LA02 rejected same-path replacement and in-place marker edit, draft and both original markers unchanged")
    }
}
#endif
