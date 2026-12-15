import Foundation
import CoreText

// Lightweight, single-purpose contract check. Synthetic data only.
@main struct DocumentCheck {
    static func main() async throws {
        let a = try JSONSerialization.data(withJSONObject:["version":1, "subject":"合成样稿", "blocks":[], "body":"甲稿"])
        let b = try JSONSerialization.data(withJSONObject:["format":"project-document/v1","kind":"户内整改日报"])
        try DocumentData.validate(a); try DocumentData.validate(b)
        do { try DocumentData.validate(Data(#"{"version":1}"#.utf8)); fatalError("incomplete file") }
        catch DocumentIssue.invalid {}
        var first = DocumentRevision(), second = DocumentRevision()
        first.replace(a); second.replace(b)
        precondition(first.edit(1) && first.edit(2))
        do { try first.accept(a,for:1); fatalError("stale snapshot") }
        catch DocumentIssue.changed {}
        precondition(first.pending && !second.pending && second.data == b)
        try first.accept(a,for:2)
        precondition(!first.pending && !first.edit(2))
        var saves = DocumentSaves()
        let old = try saves.begin(first.generation)
        do { _ = try saves.begin(first.generation); fatalError("parallel save") }
        catch DocumentIssue.busy {}
        precondition(first.edit(3))
        try first.accept(b,for:3)
        precondition(!first.pending && saves.finish(old,.saved))
        // Even if AppKit has reset its own flag and Duplicate has captured
        // the newer text, only the older operation has reached the disk.
        precondition(saves.status(3,edited:false,bound:true,recovered:false).contains("未保存"))
        let attempt = try saves.begin(3)
        precondition(saves.finish(attempt,.failed))
        precondition(saves.status(3,edited:false,bound:true,recovered:false).contains("重试"))
        let retry = try saves.begin(3)
        precondition(!saves.finish(attempt,.saved) && saves.active == retry)
        precondition(saves.finish(retry,.copy) && saves.written == 2)
        let recovery = try saves.begin(3)
        precondition(saves.finish(recovery,.recovery))
        precondition(saves.status(3,edited:true,bound:false,recovered:true).contains("恢复副本"))
        let latest = try saves.begin(3)
        precondition(saves.finish(latest,.saved) && !saves.finish(old,.failed))
        precondition(saves.status(3,edited:false,bound:true,recovered:false) == "已保存")
        print("PASS stale and repeated receipts, same-version retry, duplicate and recovery do not clear newer input")
        let text=String(repeating:"a",count:DocumentData.block-2) + "📄附图甲" +
            String(repeating:"文",count:DocumentData.block/3)+"乙"
        let payload=Data(text.utf8)
        var result="", offset=0, chunks=0
        while offset<payload.count {
            let (part,next)=try DocumentData.part(payload,offset:offset)
            precondition(next>offset && next-offset<=DocumentData.block)
            result+=part;offset=next;chunks+=1
        }
        precondition(result==text && chunks==3)
        let sample:[String:Any]=["text":"示例甲 A.\n第二段。","family":"Helvetica","alternate":"",
                                    "width":450.0,"indent":28.0,"points":14.0]
        let request=DocumentFonts.Request(sample)!
        let normal=await DocumentFonts.shared.measure(request)
        let missing=await DocumentFonts.shared.measure(request,substitute:"NoSuchFont-Example-0000")
        precondition(normal.matched && !missing.matched && normal.lines==2 && normal.widest>0)
        precondition(normal.ascent>0 && normal.descent>=0 && !normal.used.isEmpty)
        print("PASS 2 independent revisions, stale write rejected, 3 UTF-8 chunks, Core Text \(normal.lines) lines / \(normal.used.count) fonts, unavailable face detected")
    }
}
