#if MAC_APP_STORE && STORE_PERSONAL_TEST
import Foundation

// This CLI uses only a temporary directory and a test preference file. This actor implements
// LA-05's exact entry points with a local VaultStore. It never reads a real
// account, signs in, starts a download or simulates a successful cloud upload.
actor Probe {
    private var blocked=false,stopped=false
    private var pauseNext=false
    private var release:CheckedContinuation<Void,Never>?
    private(set) var calls=0
    private(set) var sawRevocation=false
    var waiting:Bool {blocked}
    var invalidated:Bool {stopped}
    private var problem:String?
    func failNext(_ value:String) {problem=value}
    func pause() {pauseNext=true;stopped=false}
    func response() async -> Data {
        calls+=1
        if pauseNext {
            pauseNext=false
            blocked=true
            await withCheckedContinuation {release=$0}
            blocked=false
        }
        if let value=problem {
            problem=nil
            return Data("{\"error\":\"\(value)\"}".utf8)
        }
        return Data("true".utf8)
    }
    func closed(_ authorized:Bool) {
        if blocked {sawRevocation = !authorized}
        stopped=true
    }
    func finish() {release?.resume();release=nil}
}

actor LocalEndpoint:StorePersonalEndpoint {
    let probe:Probe
    private let vault=VaultStore()
    private var valid:(@Sendable ()->Bool)?
    init(_ probe:Probe) {self.probe=probe}
    func unlock(selected:URL,mode:PersonalSyncVault.Mode,password:String,
                authorization:@escaping @Sendable ()->Bool) async throws -> PersonalSyncVault.Grant {
        guard authorization() else {throw PersonalSyncVault.Failure.authority}
        valid=authorization
        let folder=try PersonalSyncVault.destination(selected,mode:mode)
        let existing:Bool
        switch mode {
        case .create:existing=false
        case .existing:existing=true
        }
        let access:VaultStore.Access
        do { access=try await vault.connect(.init(folder:folder,existing:existing),password:password,remember:false) }
        catch {
            let failure=error as NSError
            if case VaultFailure.password=error {throw error}
            print("LA02 local vault",failure.domain,failure.code)
            throw error
        }
        // Deliberately leave the expected-scope check to the Store layer.
        return .init(scope:access.id,lease:UUID().uuidString)
    }
    func handle(_ request:Data) async -> Data {await probe.response()}
    func invalidate() async {
        await vault.cancel()
        await probe.closed(valid?() ?? false)
        valid=nil
    }
}

@main
struct StorePersonalAccessTest {
    typealias Failure=PersonalSyncVault.Failure
    typealias Grant=PersonalSyncVault.Grant
    static let localKey="StoreArchiveFolder.v1"
    static let old=Data("synthetic ledger bookmark".utf8)
    static let password="test-only-"+String(repeating:"x",count:17)
    static let file=Data(#"{"kind":"工作联系函","subject":"合成草稿","body":"不上传，不覆盖。"}"#.utf8)
    static let template=Data(#"{"title":"合成模板","items":["请复核"]}"#.utf8)
    static let attachment=Data([91,0,71,2,44,9,6,255])
    static var fs:FileManager {FileManager.default}
    static var root:URL {
        URL(fileURLWithPath:CommandLine.arguments[1],isDirectory:true).resolvingSymlinksInPath()
            .appendingPathComponent("LA02-fixture",isDirectory:true)
    }
    static var parent:URL {root.appendingPathComponent("Selected",isDirectory:true)}
    static var child:URL {parent.appendingPathComponent(PersonalSyncVault.directory,isDirectory:true)}
    static var key:String {StorePersonalBookmarks.key}
    static var record:URL {root.appendingPathComponent(key+".plist")}
    static var ledgerPreference:URL {root.appendingPathComponent(localKey+".plist")}

    // Exercise macOS bookmark location and rename behavior without starting
    // the app, opening a panel, or using the user's preferences. In a hosted
    // test container the actual app-scoped make/resolve pair can be used.
    static func storage() -> StorePersonalBookmarks {
        var store=StorePersonalBookmarks()
        store.archiveScope={
            guard let data=try? Data(contentsOf:ledgerPreference),
                  let item=try? PropertyListSerialization.propertyList(from:data,format:nil) as? [String:Any]
            else {return nil}
            return item["vault"] as? String
        }
        store.read={
            guard let bytes=try? Data(contentsOf:record) else {return nil}
            return try? PropertyListSerialization.propertyList(from:bytes,format:nil) as? [String:Any]
        }
        store.write={item in
            guard let item else {
                if fs.fileExists(atPath:record.path) {try! fs.removeItem(at:record)}
                return
            }
            let data=try! PropertyListSerialization.data(fromPropertyList:item,format:.binary,options:0)
            try! data.write(to:record,options:.atomic)
        }
        #if !STORE_SCOPED_TEST
        store.make={try $0.bookmarkData(options:.minimalBookmark,includingResourceValuesForKeys:nil,relativeTo:nil)}
        store.resolve={data in
            var stale=false
            let url=try URL(resolvingBookmarkData:data,options:[.withoutUI,.withoutMounting],
                            relativeTo:nil,bookmarkDataIsStale:&stale)
            guard !stale else {throw Failure.authority}
            return StoreFileGrant(panelURL:url)
        }
        #endif
        return store
    }

    static func expect(_ value:Bool,_ label:String) throws {
        if !value {throw Mismatch(label:label)}
    }
    struct Mismatch:Error {let label:String}
    static func denied(_ failure:Failure, _ operation:() async throws -> Void) async throws {
        do {try await operation();throw Mismatch(label:"unexpected success "+failure.rawValue)}
        catch let error as Failure {try expect(error==failure,"expected "+failure.rawValue+" got "+error.rawValue)}
    }
    static func intact(_ stage:String) throws {
        try expect(try Data(contentsOf:root.appendingPathComponent("本机.草稿.json"))==file,stage+" draft")
        try expect(try Data(contentsOf:root.appendingPathComponent("本机.模板.json"))==template,stage+" template")
        try expect(try Data(contentsOf:root.appendingPathComponent("本机附件.bin"))==attachment,stage+" attachment")
        try expect(try Data(contentsOf:ledgerPreference)==old,stage+" ledger bookmark")
        let ledger=root.appendingPathComponent(VaultStore.directory).appendingPathComponent(VaultStore.marker)
        try expect(try Data(contentsOf:ledger)==old,stage+" ledger marker")
        print("LA02 verified",stage)
    }
    static func request(_ g:Grant) throws -> Data {
        try JSONSerialization.data(withJSONObject:["op":"list","space":g.space,"scope":g.scope,
                                                 "lease":g.lease,"cursor":"","force":true] as [String:Any])
    }
    static func seed() async throws {
        try fs.createDirectory(at:root,withIntermediateDirectories:false)
        try fs.createDirectory(at:parent,withIntermediateDirectories:false)
        try file.write(to:root.appendingPathComponent("本机.草稿.json"),options:.withoutOverwriting)
        try template.write(to:root.appendingPathComponent("本机.模板.json"),options:.withoutOverwriting)
        try attachment.write(to:root.appendingPathComponent("本机附件.bin"),options:.withoutOverwriting)
        let ledger=root.appendingPathComponent(VaultStore.directory,isDirectory:true)
        try fs.createDirectory(at:ledger,withIntermediateDirectories:false)
        try old.write(to:ledger.appendingPathComponent(VaultStore.marker),options:.withoutOverwriting)
        try old.write(to:ledgerPreference,options:.withoutOverwriting)
        let probe=Probe(), folders=StorePersonalFolders(bookmarks:storage(),makeVault:{LocalEndpoint(probe)})
        try expect(!foldersRemembered(),"unexpected bookmark")
        try expect(try await folders.picked(nil,mode:.create)==nil,"picker cancellation")
        try await denied(.scope){_=try await folders.picked(ledger,mode:.create)}
        let alias=root.appendingPathComponent("alias")
        try fs.createSymbolicLink(at:alias,withDestinationURL:parent)
        try await denied(.scope){_=try await folders.picked(alias,mode:.create)}
        let cancelled=try await folders.picked(parent,mode:.create)!
        await folders.cancel(cancelled)
        try await denied(.disconnected){_=try await folders.unlock(cancelled,password:password)}
        try expect(!fs.fileExists(atPath:child.path),"created on cancellation")
        try intact("picker and password cancellation, ledger and symlink rejected")

        let prompt=try await folders.picked(parent,mode:.create)!
        let first=try await folders.unlock(prompt,password:password)
        try expect(!foldersRemembered() && !first.rememberFailed,"default opt-out")
        try expect(try await folders.handle(request(first.grant))==Data("true".utf8),"data contract")
        await folders.disconnect()
        try await denied(.disconnected){_=try await folders.handle(request(first.grant))}
        try intact("first creation, no auto remember, old request denied")
        let again=try await folders.picked(parent,mode:.existing(expectedScope:first.grant.scope))!
        let second=try await folders.unlock(again,password:password,remember:true)
        try expect(!second.rememberFailed,"bookmark creation")
        guard let saved=storage().read() else {throw Mismatch(label:"missing preference")}
        try expect(Set(saved.keys)==["bookmark","scope","location"] && saved["scope"] as? String==second.grant.scope,
                   "unexpected stored fields")
        let bytes=try PropertyListSerialization.data(fromPropertyList:saved,format:.binary,options:0)
        for secret in [password,second.grant.lease] {
            try expect(bytes.range(of:Data(secret.utf8))==nil,"persisted secret")
        }
        await folders.disconnect()
        try expect(foldersRemembered(),"persist")
        try intact("opt-in saved only a child grant without password or lease")
    }
    static func foldersRemembered()->Bool {storage().read() != nil}

    static func reopen() async throws {
        let probe=Probe()
        let folders=StorePersonalFolders(bookmarks:storage(),makeVault:{LocalEndpoint(probe)})
        guard let saved=storage().read(),let known=saved["scope"] as? String else {
            throw Mismatch(label:"no record across processes")
        }
        try expect(!(await folders.connected),"unexpected auto-connect")
        try expect(await folders.rememberedScope==known,"restore lost saved scope")
        try await denied(.scope){_=try await folders.restore(expectedScope:String(repeating:"e",count:64))}
        try expect(foldersRemembered(),"unrelated scope removed preference")
        let cancelled=try await folders.restore(expectedScope:known)!
        try expect(cancelled.remembered && !cancelled.creating && cancelled.displayPath==child.path,"wrong target")
        await folders.cancel(cancelled)
        try expect(foldersRemembered(),"cancel dropped bookmark")
        let wrong=try await folders.restore(expectedScope:nil)!
        do {
            _=try await folders.unlock(wrong,password:password+"wrong")
            throw Mismatch(label:"wrong password")
        } catch VaultFailure.password {}
        try expect(foldersRemembered(),"password error dropped bookmark")
        let prompt=try await folders.restore(expectedScope:known)!
        let opened=try await folders.unlock(prompt,password:password,remember:true)
        try expect(opened.grant.scope==known && !opened.rememberFailed,"restored wrong scope")
        let state=await folders.inspect()
        try expect(state.lease==opened.grant.lease && state.saved,"incorrect live status")
        try intact("second process, fresh password required, old identity checked")

        let request=try request(opened.grant)
        await probe.pause()
        let pending=Task {try await folders.handle(request)}
        while !(await probe.waiting) {try await Task.sleep(nanoseconds:1_000_000)}
        let disconnect=Task {await folders.disconnect(forgetFolder:true)}
        while !(await probe.invalidated) {try await Task.sleep(nanoseconds:1_000_000)}
        try expect(await probe.sawRevocation,"authorization active after revoke")
        try await denied(.unavailable){_=try await folders.picked(parent,mode:.existing(expectedScope:known))}
        await probe.finish()
        try await denied(.disconnected){_=try await pending.value}
        await disconnect.value
        try expect(!foldersRemembered(),"forgotten preference survived")
        try expect(try await folders.restore(expectedScope:nil)==nil,"forgotten grant restored")
        try await denied(.disconnected){_=try await folders.handle(request)}
        try intact("revoked while request in flight, late reply rejected")

        let picked=try await folders.picked(parent,mode:.existing(expectedScope:known))!
        let next=try await folders.unlock(picked,password:password,remember:true)
        try expect(next.grant.scope==known && next.grant.lease != opened.grant.lease,"reused lease")
        try await denied(.disconnected){_=try await folders.handle(request)}
        let newer=try Self.request(next.grant)
        try expect(try await folders.handle(newer)==Data("true".utf8),"old request disturbed new lease")
        await probe.failNext("account")
        try await denied(.account){_=try await folders.handle(newer)}
        try expect(!foldersRemembered(),"account change retained grant")
        try intact("renewed lease, old requests denied, account-change response")

        let selected=try await folders.picked(child,mode:.existing(expectedScope:known))!
        _=try await folders.unlock(selected,password:password,remember:true)
        await folders.disconnect()
        let moved=root.appendingPathComponent("Moved",isDirectory:true)
        try fs.moveItem(at:parent,to:moved)
        try await denied(.authority){_=try await folders.restore(expectedScope:known)}
        try expect(!foldersRemembered() && !fs.fileExists(atPath:parent.path),"recreated missing folder")
        let choice=try await folders.picked(moved,mode:.existing(expectedScope:known))!
        let reopened=try await folders.unlock(choice,password:password,remember:true)
        try expect(reopened.grant.scope==known && !reopened.rememberFailed,"reselect moved folder")
        try intact("moved bookmark refused, reselected folder reauthorized")

        let movedChild=moved.appendingPathComponent(PersonalSyncVault.directory,isDirectory:true)
        let untouched=root.appendingPathComponent("Prior",isDirectory:true)
        try fs.moveItem(at:movedChild,to:untouched)
        try fs.createDirectory(at:movedChild,withIntermediateDirectories:false)
        try file.write(to:movedChild.appendingPathComponent("保留.json"),options:.withoutOverwriting)
        let live=try Self.request(reopened.grant)
        let count=await probe.calls
        try await denied(.authority){_=try await folders.handle(live)}
        try expect(await probe.calls==count,"sent request to replaced folder")
        try expect(try fs.contentsOfDirectory(atPath:movedChild.path)==["保留.json"],"changed replacement")
        try expect(!foldersRemembered(),"stale grant survived")
        try intact("live replacement rejected before backend call")

        storage().write(["bookmark":Data([1]),"location":Data(count:32),"scope":known])
        var revoked=storage()
        revoked.resolve={_ in throw Failure.authority}
        let revokedSession=StorePersonalFolders(bookmarks:revoked,makeVault:{LocalEndpoint(probe)})
        try await denied(.authority){_=try await revokedSession.restore(expectedScope:nil)}
        try expect(!foldersRemembered(),"unusable bookmark survived")
        try fs.moveItem(at:movedChild,to:root.appendingPathComponent("Elsewhere"))
        try fs.moveItem(at:untouched,to:movedChild)
        var refused=storage()
        refused.make={_ in throw Failure.authority}
        let fallback=StorePersonalFolders(bookmarks:refused,makeVault:{LocalEndpoint(probe)})
        let retry=try await fallback.picked(movedChild,mode:.existing(expectedScope:known))!
        let current=try await fallback.unlock(retry,password:password,remember:true)
        try expect(current.rememberFailed && !foldersRemembered(),"failed opt-in not reported")
        try expect(try await fallback.handle(Self.request(current.grant))==Data("true".utf8),"session lost")
        await fallback.disconnect()
        try intact("invalid grant and non-persistent fallback")
    }

    static func upgrade() async throws {
        let prefs=storage(),probe=Probe()
        let folders=StorePersonalFolders(bookmarks:prefs,makeVault:{LocalEndpoint(probe)})
        guard let ledgerID=prefs.archiveScope() else {throw Mismatch(label:"missing legacy archive")}
        let ledger=parent.appendingPathComponent(VaultStore.directory,isDirectory:true)
        try expect(await folders.restore(expectedScope:nil)==nil,"upgraded by reusing archive bookmark")
        // A misfiled archive preference must not be migrated or opened.
        try Data(contentsOf:ledgerPreference).write(to:record,options:.withoutOverwriting)
        try await denied(.authority){_=try await folders.restore(expectedScope:nil)}
        try expect(!foldersRemembered(),"malformed personal preference retained")
        try await denied(.scope){_=try await folders.picked(ledger,mode:.existing(expectedScope:nil))}
        try await denied(.scope){_=try await folders.picked(ledger,mode:.create)}
        let skipped=try await folders.picked(parent,mode:.create)!
        try await denied(.unavailable){_=try await folders.picked(parent,mode:.create)}
        await folders.cancel(skipped)
        let first=try await folders.picked(parent,mode:.create)!
        await folders.cancel(skipped)
        try await denied(.disconnected){_=try await folders.unlock(skipped,password:password)}
        let opened=try await folders.unlock(first,password:password,remember:true)
        let id=opened.grant.scope
        try expect(id != ledgerID,"reused archive scope")
        try await denied(.unavailable){_=try await folders.picked(parent,mode:.existing(expectedScope:id))}
        try await denied(.disconnected){_=try await folders.unlock(first,password:password)}
        try expect(await folders.connected,"repeated request disconnected active user")
        await folders.disconnect()
        try await denied(.scope){_=try await folders.picked(child,mode:.existing(expectedScope:ledgerID))}
        let mismatch=try await folders.picked(child,mode:.existing(expectedScope:String(repeating:"0",count:64)))!
        try await denied(.scope){_=try await folders.unlock(mismatch,password:password)}
        try expect(await folders.rememberedScope==id,"other request removed valid user selection")
        print("LA02 verified upgrade, duplicate picks, late cancel and mismatched scope")

        // Copy a genuine old marker under the expected personal name. Even
        // with the right passphrase this cannot be granted to the transport.
        let impostor=root.appendingPathComponent("Copy",isDirectory:true)
            .appendingPathComponent(PersonalSyncVault.directory,isDirectory:true)
        try fs.createDirectory(at:impostor,withIntermediateDirectories:true)
        try fs.copyItem(at:ledger.appendingPathComponent(VaultStore.marker),
                        to:impostor.appendingPathComponent(VaultStore.marker))
        let copied=try await folders.picked(impostor,mode:.existing(expectedScope:nil))!
        try await denied(.scope){_=try await folders.unlock(copied,password:"synthetic-archive-only")}
        try expect(await probe.calls==0,"sent requests to archive")
        try expect(try fs.contentsOfDirectory(atPath:impostor.path)==[VaultStore.marker],"changed copied archive")
        print("LA02 verified copied archive cannot become a personal grant")

        let same=try await folders.restore(expectedScope:id)!
        let resumed=try await folders.unlock(same,password:password,remember:true)
        let moved=root.appendingPathComponent("Moved",isDirectory:true)
        try fs.createDirectory(at:moved,withIntermediateDirectories:false)
        try fs.moveItem(at:child,to:moved.appendingPathComponent(PersonalSyncVault.directory,isDirectory:true))
        let state=await folders.inspect()
        try expect(state.lease==nil && !state.saved,"moved directory still connected")
        try await denied(.disconnected){_=try await folders.handle(Self.request(resumed.grant))}
        let picked=try await folders.picked(moved,mode:.existing(expectedScope:id))!
        let renewed=try await folders.unlock(picked,password:password,remember:true)
        try await denied(.disconnected){_=try await folders.handle(Self.request(opened.grant))}
        try expect(renewed.grant.scope==id,"reselected different library")
        await folders.disconnect(forgetFolder:true)
        await folders.disconnect(forgetFolder:true)
        try expect(!foldersRemembered() && prefs.archiveScope()==ledgerID,"double revoke affected archive")
        try expect(!fs.fileExists(atPath:child.path),"restored old personal location")
        print("LA02 verified move while idle, explicit reselect, stale request and double revoke")
    }

    @MainActor static func contract() throws {
        let invalid:[[String:Any]]=[
            ["space":"other","op":"connect","mode":"resume"],
            ["space":"personal/v1","op":"connect","mode":"create","scope":String(repeating:"a",count:64)],
            ["space":"personal/v1","op":"connect","mode":"existing","path":"untrusted"],
            ["space":"personal/v1","op":"connect","mode":"existing","password":"untrusted"],
            ["space":"personal/v1","op":"forget","lease":"stale"],
            ["space":"personal/v1","op":"disconnect","scope":String(repeating:"a",count:64),"lease":String(repeating:"?",count:38)],
            ["space":"personal/v1","op":"list","cursor":"untrusted"]
        ]
        for request in invalid {
            do {_=try StorePersonalBridge.parse(request);throw Mismatch(label:"invalid command accepted")}
            catch is Failure {}
        }
        _=try StorePersonalBridge.parse(["space":"personal/v1","op":"connect","mode":"existing"])
        let value:[String:Any]=["space":"personal/v1","op":"push","scope":String(repeating:"0",count:64),
            "lease":UUID().uuidString,"id":"test","part":0,"data":String(repeating:"/",count:512*1024)]
        guard case .transfer(let data)=try StorePersonalBridge.parse(value),
              data.count<=StorePersonalFolders.maxRequest else {throw Mismatch(label:"max-sized base64 packet")}
        print("LA02 verified native control boundary and maximum packet")
    }

    static func main() async {
        do {
            guard CommandLine.arguments.count==3,CommandLine.arguments[1].hasPrefix("/"),
                  root.deletingLastPathComponent().lastPathComponent.hasPrefix("StorePersonal-")
            else {throw Mismatch(label:"test directory required")}
            try contract()
            if CommandLine.arguments[2]=="seed" {try await seed()}
            else if CommandLine.arguments[2]=="reopen" {try await reopen()}
            else if CommandLine.arguments[2]=="upgrade" {try await upgrade()}
            else if CommandLine.arguments[2]=="roles" {try await roles()}
            else if CommandLine.arguments[2]=="retained-time" {try await retainedTime()}
            else {throw Mismatch(label:"missing phase")}
        } catch {
            if let failure=error as? Mismatch {print("LA02 FAIL",failure.label)}
            else if let problem=error as? Failure {print("LA02 FAIL",problem.rawValue)}
            else {print("LA02 FAIL",String(describing:type(of:error)),(error as NSError).code)}
            exit(1)
        }
    }
}
#endif
