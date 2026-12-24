import AppKit
import Foundation
import CoreSpotlight
import Darwin

enum CheckFailure:Error {case query, deletion, unavailable}
@main
struct NativeSpotlightTest {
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
        let e=error as NSError
        let known=["CSIndexErrorDomain","CSSearchQueryErrorDomain","NSCocoaErrorDomain","NSPOSIXErrorDomain","NSMachErrorDomain","NSOSStatusErrorDomain"]
        let domain=known.contains(e.domain) ? e.domain:"other"
        mark("FAIL: "+stage+" domain="+domain+" code="+String(e.code))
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
            mark("INDEX_CATEGORY: "+category)
        }
        if let nested=e.userInfo[NSUnderlyingErrorKey] as? NSError {
            let nestedDomain=known.contains(nested.domain) ? nested.domain:"other"
            mark("UNDERLYING: domain="+nestedDomain+" code="+String(nested.code))
        }
    }
    @MainActor private final class LaunchState {var began=false}
    @MainActor static func main() {
        // Match the production AppKit lifecycle rather than merely creating
        // NSApplication in a command-line async main. The protected index
        // belongs to an application; all actual index assertions are unchanged.
        let app=NSApplication.shared
        app.setActivationPolicy(.accessory)
        let state=LaunchState()
        let observer=NotificationCenter.default.addObserver(forName:NSApplication.didFinishLaunchingNotification,object:app,queue:.main) { _ in
            Task { @MainActor in
                guard !state.began else{return}
                state.began=true
                mark("BEGIN: AppKit launch finished")
                do {try await exercise();exit(0)}
                catch {failure("Spotlight fixture",error);exit(1)}
            }
        }
        DispatchQueue.main.asyncAfter(deadline:.now()+20) {
            if !state.began {
                mark("UNVERIFIED: AppKit launch did not finish")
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
        let sheet=SpotlightSheet(registry:registry,index:index)
        precondition(sheet.fixtureCount==1)
        try registry.clear()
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
            do {try await index.clear();mark("PASS: cleanup of synthetic domain")}
            catch {failure("cleanup of synthetic domain",error)}
            throw error
        }
    }
}
