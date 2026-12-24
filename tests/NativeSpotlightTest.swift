import AppKit
import Foundation
import CoreSpotlight

enum CheckFailure:Error {case query, deletion}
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
    @MainActor static func main() async throws {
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
        print("Registry, explicit title privacy, UUID bookmark and UI list PASS")
        guard CommandLine.arguments.contains("--real") else {return}
        guard CSSearchableIndex.isIndexingAvailable() else {
            print("UNVERIFIED: system Spotlight indexing unavailable on this hosted runner")
            return
        }
        do {
            try await index.submit(record)
            try await expect(record,present:true)
            try await index.remove(record.id)
            try await expect(record,present:false)
            record=try SpotlightRegistry.make(file,title:"SyntheticSpotlight-"+UUID().uuidString)
            try await index.submit(record)
            try await expect(record,present:true)
            try await index.clear()
            try await expect(record,present:false)
            print("Real protected Spotlight indexing, query, individual deletion and domain deletion PASS")
        }catch{
            try? await index.clear()
            throw error
        }
    }
}
