import AppKit
import Foundation
import CoreSpotlight
import Darwin
import CoreGraphics

enum CheckFailure:Error {case query, deletion, unavailable}
@main
struct NativeSpotlightTest {
    @MainActor private final class SyntheticIndex:SpotlightWriting {
        var reject=true
        var calls=[String]()
        var live=Set<UUID>()
        var onSubmit:(()throws->Void)?
        private func check(_ key:String)throws {
            calls.append(key)
            if reject {throw NSError(domain:CSIndexErrorDomain,code:-1000,
                userInfo:[NSLocalizedDescriptionKey:"synthetic-private-title"])}
        }
        func submit(_ record:SpotlightRecord) async throws {
            try check(record.id.uuidString)
            live.insert(record.id)
            try onSubmit?()
        }
        func remove(_ id:UUID) async throws {
            try check("remove")
            live.remove(id)
        }
        func clear() async throws {
            try check("clear")
            live.removeAll()
        }
    }
    @MainActor private static func journalChecks() async throws {
        let root=FileManager.default.temporaryDirectory.resolvingSymlinksInPath()
            .appendingPathComponent("spotlight-journal-"+UUID().uuidString)
        try FileManager.default.createDirectory(at:root,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        defer {try? FileManager.default.removeItem(at:root)}
        let a=root.appendingPathComponent("A.草稿.json"), b=root.appendingPathComponent("B.草稿.json")
        let bytes=Data("{\"body\":\"synthetic-private-body\"}".utf8)
        for file in [a,b] {try bytes.write(to:file)}
        let registry=SpotlightRegistry(root:root.appendingPathComponent("journal"))
        let secret="synthetic-private-title"
        let nested=NSError(domain:secret,code:7,userInfo:[NSFilePathErrorKey:a.path])
        let problem=NSError(domain:CSIndexErrorDomain,code:-1000,
                            userInfo:[NSUnderlyingErrorKey:nested,NSLocalizedDescriptionKey:secret])
        precondition(diagnostics("submit",problem)==["FAIL: submit domain=CSIndexErrorDomain code=-1000",
            "INDEX_CATEGORY: index-unavailable","UNDERLYING: domain=other code=7"])
        precondition(diagnostics("submit",nested)==["FAIL: submit domain=other code=7"])
        let index=SyntheticIndex()
        let first=SpotlightRegistry.Change.add(a,"Alias")
        let second=SpotlightRegistry.Change.add(b,"Alias")
        func run(_ op:SpotlightRegistry.Change,_ consent:Bool=true) async throws {
            let result=try await registry.apply(op,confirmed:consent,using:index)
            precondition((result != nil)==consent)
        }
        func denied(_ op:SpotlightRegistry.Change) async throws {
            index.reject=true
            defer {index.reject=false}
            do {try await run(op);throw CheckFailure.unavailable}
            catch let e as NSError where e.domain==CSIndexErrorDomain && e.code == -1000 {
                precondition(SpotlightFeedback.failure(e)==SpotlightFeedback.failure(LocalSpotlightError.unavailable))
            }
        }
        try await run(first,false)
        let initial=try registry.load()
        precondition(initial.isEmpty && index.calls.isEmpty)
        try await denied(first)
        let pending=try registry.load()
        precondition(pending.count==1 && !pending[0].submitted && index.live.isEmpty)
        let id=pending[0].id
        try await run(first)
        try await run(first)
        try await run(second,false)
        let one=try registry.load()
        precondition(one.count==1 && one[0].id==id && one[0].submitted && index.calls==[id.uuidString,id.uuidString])
        let attrs=LocalSpotlightIndex.item(one[0],domain:"synthetic").attributeSet
        precondition(attrs.title=="Alias" && attrs.displayName=="Alias" && attrs.contentURL==nil &&
                     attrs.path==nil && attrs.contentDescription==nil && attrs.textContent==nil &&
                     attrs.thumbnailData==nil && attrs.thumbnailURL==nil && attrs.authorNames==nil && attrs.keywords==nil)
        try await run(second)
        let both=try registry.load()
        precondition(both.count==2 && both[1].id != id && index.live.count==2)
        try await run(.remove(id),false)
        try await run(.clear,false)
        precondition(index.calls.count==3)
        try await denied(.remove(id))
        let removing=try registry.load()
        precondition(removing[0].removalPending==true && removing[1].removalPending != true)
        try await run(first)
        precondition(index.calls.count==4)
        try await run(.remove(id))
        let remaining=try registry.load()
        precondition(remaining.map(\.id)==[both[1].id] && index.live==[both[1].id])
        try await run(first)
        try await denied(.clear)
        let clearing=try registry.load()
        precondition(clearing.count==2 && clearing.allSatisfy{$0.removalPending==true})
        try await run(.clear)
        let empty=try registry.load()
        precondition(empty.isEmpty && index.live.isEmpty)
        index.onSubmit={try registry.clear()}
        do {try await run(first);throw CheckFailure.unavailable}
        catch LocalSpotlightError.unsafeRegistry {}
        let afterLateReply=try registry.load()
        precondition(afterLateReply.isEmpty && index.live.isEmpty)
        try await run(.clear)
        for file in [a,b] {let data=try Data(contentsOf:file);precondition(data==bytes)}
        mark("PASS: synthetic consent, title only, retry, revocation, late reply; no system index")
    }
    @MainActor static func matching(_ title:String,id:UUID) async throws -> Bool {
        // Only controlled ASCII synthetic title is used in this query.
        let query=CSSearchQuery(queryString:"title == \"\(title)\"",attributes:["title","displayName"])
        query.protectionClasses=[.complete]
        let matched=try await withCheckedThrowingContinuation { (continuation:CheckedContinuation<Bool,Error>) in
            let lock=NSLock()
            var found=false
            query.foundItemsHandler={ batch in
                lock.lock();defer {lock.unlock()}
                if batch.contains(where:{$0.uniqueIdentifier==id.uuidString && $0.attributeSet.title==title}) {found=true}
            }
            query.completionHandler={error in
                lock.lock();let match=found;lock.unlock()
                if let error {continuation.resume(throwing:error)}else{continuation.resume(returning:match)}
            }
            query.start()
        }
        withExtendedLifetime(query) {}
        return matched
    }
    @MainActor static func expect(_ record:SpotlightRecord,present:Bool)async throws {
        for _ in 0..<12 {
            if try await matching(record.title,id:record.id)==present {return}
            try await Task.sleep(nanoseconds:1_000_000_000)
        }
        throw present ? CheckFailure.query:CheckFailure.deletion
    }
    // A static stage marker is flushed even if an OS service fails, and
    // no synthetic document text, identifier, path or NSError userInfo is logged.
    static func mark(_ value:String) {
        try? FileHandle.standardOutput.write(contentsOf:Data((value+"\n").utf8))
    }
    static func failure(_ stage:String,_ error:Error) {
        diagnostics(stage,error).forEach(mark)
    }
    static func diagnostics(_ stage:String,_ error:Error)->[String] {
        let e=error as NSError
        let known=["CSIndexErrorDomain","CSSearchQueryErrorDomain","NSCocoaErrorDomain","NSPOSIXErrorDomain","NSMachErrorDomain","NSOSStatusErrorDomain"]
        let domain=known.contains(e.domain) ? e.domain:"other"
        var lines=["FAIL: "+stage+" domain="+domain+" code="+String(e.code)]
        if e.domain==CSIndexErrorDomain {
            let code=CSIndexError.Code(rawValue:e.code)
            let category:String
            switch code {
            case .unknownError?:category="unknown"
            case .indexUnavailableError?:category="index-unavailable"
            case .indexingUnsupported?:category="unsupported"
            case .invalidItemError?:category="invalid-item"
            case .remoteConnectionError?:category="remote-connection"
            default:category="other"
            }
            lines.append("INDEX_CATEGORY: "+category)
        }
        if let nested=e.userInfo[NSUnderlyingErrorKey] as? NSError {
            let nestedDomain=known.contains(nested.domain) ? nested.domain:"other"
            lines.append("UNDERLYING: domain="+nestedDomain+" code="+String(nested.code))
        }
        return lines
    }
    // LaunchServices does not expose the application's real exit status.
    // The hosted watcher arms a kernel exit observation before this test
    // touches Core Spotlight. Direct/Intel execution remains unchanged.
    private static func launchProofDirectory() throws -> URL? {
        let args=CommandLine.arguments
        guard let position=args.firstIndex(of:"--launch-proof-dir") else {
            guard !args.contains("--watch-exit-probe") else {throw CheckFailure.unavailable}
            return nil
        }
        guard position+1<args.count else {throw CheckFailure.unavailable}
        let path=args[position+1]
        let directory=URL(fileURLWithPath:path,isDirectory:true)
        var info=stat()
        guard directory.resolvingSymlinksInPath().path==path,
              path.withCString({Darwin.lstat($0,&info)})==0,
              info.st_mode & mode_t(S_IFMT)==mode_t(S_IFDIR),
              info.st_uid==getuid(),info.st_mode & 0o077==0 else {throw CheckFailure.unavailable}
        let logfile=directory.appendingPathComponent("stages.log").path
        let fd=logfile.withCString {Darwin.open($0,O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW,mode_t(0o600))}
        guard fd>=0 else {throw CheckFailure.unavailable}
        let redirected=dup2(fd,STDOUT_FILENO)
        if fd != STDOUT_FILENO {Darwin.close(fd)}
        guard redirected==STDOUT_FILENO else {throw CheckFailure.unavailable}
        return directory
    }
    @MainActor private static func awaitLaunchGate(_ directory:URL) async throws {
        let gate=directory.appendingPathComponent("begin").path
        for _ in 0..<200 {
            var info=stat()
            if gate.withCString({Darwin.lstat($0,&info)})==0 {
                guard info.st_mode & mode_t(S_IFMT)==mode_t(S_IFREG),info.st_uid==getuid(),
                      info.st_mode & 0o077==0,info.st_size==0 else {throw CheckFailure.unavailable}
                mark("BEGIN: kernel exit watch armed")
                return
            }
            try await Task.sleep(nanoseconds:100_000_000)
        }
        mark("UNVERIFIED: kernel exit watch was not armed")
        throw CheckFailure.unavailable
    }
    private static func markSession() throws {
        let session=CGSessionCopyCurrentDictionary() as? [String:Any]
        let console=session?[kCGSessionOnConsoleKey as String] as? Bool
        let same=(session?[kCGSessionUserIDKey as String] as? NSNumber).map{$0.uint32Value==getuid()}
        let gui=session==nil ? "no":"yes"
        let onConsole=console.map{$0 ? "yes":"no"} ?? "unknown"
        let uidMatch=same.map{$0 ? "yes":"no"} ?? "unknown"
        mark("SESSION: gui=\(gui) on-console=\(onConsole) uid-match=\(uidMatch)")
        // The two hosted LaunchServices legs must prove their own session
        // before the real fixture can construct or write a protected index.
        guard session != nil, console == true, same == true else {
            mark("UNVERIFIED: matching GUI console session required")
            throw CheckFailure.unavailable
        }
    }
    @MainActor private final class LaunchState {var began=false}
    @MainActor static func main() {
        if CommandLine.arguments.contains("--journal-only") {
            guard CommandLine.arguments.count==2 else {exit(2)}
            Task { @MainActor in
                do {try await journalChecks();exit(0)}
                catch {failure("synthetic authorization journal",error);exit(1)}
            }
            dispatchMain()
        }
        // Match the production AppKit lifecycle rather than merely creating
        // NSApplication in a command-line async main. The protected index
        // belongs to an application; all actual index assertions are unchanged.
        let proof:URL?
        do {proof=try launchProofDirectory()}
        catch {mark("UNVERIFIED: invalid private launch proof directory");exit(2)}
        let app=NSApplication.shared
        app.setActivationPolicy(.accessory)
        let state=LaunchState()
        let observer=NotificationCenter.default.addObserver(forName:NSApplication.didFinishLaunchingNotification,object:app,queue:.main) { _ in
            Task { @MainActor in
                guard !state.began else{return}
                state.began=true
                mark("BEGIN: AppKit launch finished")
                do {
                    if let proof {
                        try markSession()
                        try await awaitLaunchGate(proof)
                        if CommandLine.arguments.contains("--watch-exit-probe") {
                            mark("PROBE: expected normal exit 7");exit(7)
                        }
                    }
                    try await exercise();exit(0)
                }
                catch {failure("Spotlight fixture",error);exit(1)}
            }
        }
        DispatchQueue.main.asyncAfter(deadline:.now()+20) {
            if !state.began {
                mark("UNVERIFIED: AppKit launch did not finish")
                exit(2)
            }
        }
        if proof != nil {
            DispatchQueue.main.asyncAfter(deadline:.now()+110) {
                mark("UNVERIFIED: synthetic fixture total timeout")
                exit(2)
            }
        }
        app.run()
        NotificationCenter.default.removeObserver(observer)
        mark("UNVERIFIED: application event loop ended before proof")
        exit(2)
    }
    @MainActor static func exercise() async throws {
        mark("BEGIN: synthetic registry fixture")
        try await journalChecks()
        let unavailable=SpotlightFeedback.failure(LocalSpotlightError.unavailable)
        let payload=[NSLocalizedDescriptionKey:"synthetic-private-title"]
        let refused=NSError(domain:CSIndexErrorDomain,code:-1000,userInfo:payload)
        precondition(SpotlightFeedback.failure(refused)==unavailable && !unavailable.contains("synthetic-private-title"))
        let unsupported=SpotlightFeedback.failure(NSError(domain:CSIndexErrorDomain,code:-1005))
        let other=SpotlightFeedback.failure(NSError(domain:NSURLErrorDomain,code:-1000))
        precondition(Set([unavailable,unsupported,other]).count==3)
        precondition(SpotlightFeedback.failure(NSError(domain:CSIndexErrorDomain,code:-1001))==other)
        for id in ["com.xxtx.letter-assistant","com.xxtx.letter-assistant.preview"] {
            precondition(NativeSpotlightTool.registryID(id)==id)
        }
        precondition(NativeSpotlightTool.registryID(nil)==nil)
        precondition(NativeSpotlightTool.registryID("com.xxtx.letter-assistant.intents-preview")==nil)
        precondition(NativeSpotlightTool.registryID("com.xxtx.letter-spotlight-test")==nil)
        let root=FileManager.default.temporaryDirectory.resolvingSymlinksInPath().appendingPathComponent("spotlight-proof-"+UUID().uuidString)
        try FileManager.default.createDirectory(at:root,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
        defer {try? FileManager.default.removeItem(at:root)}
        let file=root.appendingPathComponent("Synthetic.草稿.json")
        try Data("{\"body\":\"synthetic-private-body-not-indexed\"}".utf8).write(to:file)
        let registry=SpotlightRegistry(root:root.appendingPathComponent("registry"))
        let initial=try registry.load();precondition(initial.isEmpty)
        precondition(!SpotlightRegistry.eligible(URL(string:"https://example.invalid/x.docx")!))
        precondition(!SpotlightRegistry.validTitle("/private/path/file.docx"))
        precondition(!SpotlightRegistry.validTitle(String(repeating:"x",count:121)))
        precondition(!SpotlightRegistry.validTitle(" \n"))
        let symlink=root.appendingPathComponent("link.docx")
        try FileManager.default.createSymbolicLink(at:symlink,withDestinationURL:file)
        precondition(!SpotlightRegistry.eligible(symlink))
        var record=try SpotlightRegistry.make(file,title:"SyntheticSpotlight-"+UUID().uuidString)
        try registry.save([record])
        let loaded=try registry.load();precondition(loaded.first?.id==record.id)
        let resolved=try SpotlightRegistry.resolve(record);precondition(resolved.standardizedFileURL==file.standardizedFileURL)
        let domain="spotlight-proof-"+UUID().uuidString
        let item=LocalSpotlightIndex.item(record,domain:domain)
        precondition(item.uniqueIdentifier==record.id.uuidString && item.domainIdentifier==domain)
        precondition(item.attributeSet.title==record.title && item.attributeSet.displayName==record.title)
        precondition(item.attributeSet.contentURL==nil && item.attributeSet.contentDescription==nil && item.attributeSet.path==nil)
        precondition(item.attributeSet.keywords==nil && item.attributeSet.authorNames==nil)
        _=NSApplication.shared
        let index=LocalSpotlightIndex(name:domain,domain:domain)
        let duplicate=SpotlightRecord(id:UUID(),title:record.title,bookmark:record.bookmark,submitted:false)
        try registry.save([record,duplicate])
        let sheet=SpotlightSheet(registry:registry,index:index)
        precondition(sheet.fixtureCount==2)
        precondition(!sheet.focus(record.id) && !sheet.fixtureCanReveal && sheet.fixtureCanRemove)
        var accepted=duplicate
        accepted.submitted=true
        try registry.save([record,accepted])
        let live=SpotlightSheet(registry:registry,index:index)
        precondition(live.focus(accepted.id) && live.fixtureCanReveal)
        precondition(!live.focus(UUID()) && live.fixtureSelectedID==accepted.id)
        precondition(!live.focus(record.id) && live.fixtureSelectedID==accepted.id)
        accepted.removalPending=true
        try registry.save([record,accepted])
        precondition(!live.focus(accepted.id))
        let revoked=SpotlightSheet(registry:registry,index:index)
        precondition(!revoked.focus(accepted.id))
        try registry.clear()
        precondition(!live.focus(duplicate.id))
        let remaining=try registry.load();precondition(remaining.isEmpty && FileManager.default.fileExists(atPath:file.path))
        mark("Registry, explicit title privacy, UUID bookmark and UI list PASS")
        guard CommandLine.arguments.contains("--real") else {return}
        guard CSSearchableIndex.isIndexingAvailable() else {
            mark("UNVERIFIED: system Spotlight indexing unavailable on this hosted runner")
            throw CheckFailure.unavailable
        }
        var stage="first protected index submission"
        do {
            mark("BEGIN: "+stage)
            try await index.submit(record)
            mark("PASS: "+stage)
            stage="first protected index search"
            mark("BEGIN: "+stage)
            try await expect(record,present:true)
            mark("PASS: "+stage)
            stage="individual deletion"
            mark("BEGIN: "+stage)
            try await index.remove(record.id)
            mark("PASS: "+stage)
            stage="search after individual deletion"
            mark("BEGIN: "+stage)
            try await expect(record,present:false)
            mark("PASS: "+stage)
            stage="second protected index submission"
            mark("BEGIN: "+stage)
            record=try SpotlightRegistry.make(file,title:"SyntheticSpotlight-"+UUID().uuidString)
            try await index.submit(record)
            mark("PASS: "+stage)
            stage="second protected index search"
            mark("BEGIN: "+stage)
            try await expect(record,present:true)
            mark("PASS: "+stage)
            stage="domain deletion"
            mark("BEGIN: "+stage)
            try await index.clear()
            mark("PASS: "+stage)
            stage="search after domain deletion"
            mark("BEGIN: "+stage)
            try await expect(record,present:false)
            mark("PASS: "+stage)
            mark("Real protected Spotlight indexing, query, individual deletion and domain deletion PASS")
        }catch{
            failure(stage,error)
            if stage=="first protected index submission" {
                // Both capability checks passed if the write callback delivered -1000.
                // Record the post-failure signal without another write or a new index.
                mark("SESSION: after-first-submit-error indexing-available=" +
                     (CSSearchableIndex.isIndexingAvailable() ? "yes":"no"))
            }
            do {try await index.clear();mark("PASS: cleanup of synthetic domain")}
            catch {failure("cleanup of synthetic domain",error)}
            throw error
        }
    }
}
