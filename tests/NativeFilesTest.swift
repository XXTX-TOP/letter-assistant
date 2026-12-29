import Foundation
import CryptoKit
@main struct NativeFilesTest {
    static func main() async throws {
        let preset=NativeSaveName("原稿.模板.json")
        precondition(preset.issue("月度 会议通知.模板.JSON")==nil)
        for name in ["会议通知.json","会议通知.草稿.json",".模板.json","   .模板.json","通知*.模板.json"] {
            precondition(preset.issue(name) != nil)
        }
        let draft=NativeSaveName("原稿.草稿.json")
        precondition(draft.issue("月度 草稿.json")==nil)
        precondition(draft.issue("月度 通知.模板.JSON") != nil)
        precondition(draft.issue("通知.Region.JSON") != nil)
        let region=NativeSaveName("公函.region.json")
        precondition(region.issue("公函 cópia.REGION.JSON")==nil)
        for name in ["公函.json","通知.草稿.json","通知.模板.JSON",".region.json","   .region.json","草稿.region.json.docx"] {
            precondition(region.issue(name) != nil)
        }
        let dotx=NativeSaveName("原稿.dotx")
        precondition(dotx.issue("会议 通知.DOTX")==nil)
        precondition(dotx.issue("会议 通知.docx") != nil)
        precondition(dotx.issue(String(repeating:"甲",count:53)+".dotx") != nil)
        precondition(NativeSaveName("填报件.docx").issue("会议 通知.dotx") != nil)
        let backup=NativeSaveName("档案.letterpack")
        precondition(backup.issue("备份 甲.letterpack")==nil && backup.issue("备份 甲.模板.json") != nil)
        precondition(NativeWriter.allowed("备份.letterpack")==NativeWriter.backupMaximum)
        precondition(NativeWriter.allowed("备份.dotx")==NativeWriter.maximum)
        let fm=FileManager.default
        let folder=fm.temporaryDirectory.appendingPathComponent("writer-"+UUID().uuidString)
        try fm.createDirectory(at:folder,withIntermediateDirectories:true)
        defer {try? fm.removeItem(at:folder)}
        let target=folder.appendingPathComponent("文书样本.docx")
        let old=Data("previous output".utf8)
        try old.write(to:target)
        let writer=NativeWriter()
        let bytes=Data((0..<1_346_213).map{UInt8(truncatingIfNeeded:$0*73+41)})
        let size=NativeWriter.maxChunk
        func assertRetained(_ data:Data)throws {
            let read=try Data(contentsOf:target)
            precondition(read==data)
            let entries=try fm.contentsOfDirectory(atPath:folder.path)
            precondition(entries==[target.lastPathComponent])
        }
        // Exercise the panel delegate without presenting a window or writing a file.
        try preset.panel(preset,validate:folder.appendingPathComponent("中文 模板.模板.json"))
        do {
            try dotx.panel(dotx,validate:target)
            preconditionFailure("A DOTX must not overwrite the existing DOCX")
        } catch let error as NSError {
            precondition(error.domain=="NativeSaveName" && error.localizedDescription.contains(".dotx"))
        }
        try assertRetained(old)
        for action in ["cancel","wrong-index","short","duplicate","changed"] {
            let id=try await writer.begin(target,count:bytes.count)
            do {
                let n=try await writer.append(id,index:action=="wrong-index" ? 1:0,encoded:bytes[0..<size].base64EncodedString())
                precondition(n==size)
                if action=="cancel" {await writer.cancel(id)}
                else {
                    if action=="duplicate" {_=try await writer.append(id,index:0,encoded:"YQ==")}
                    if action=="changed" {
                        var at=size,index=1
                        while at<bytes.count{
                            let end=min(bytes.count,at+size)
                            _=try await writer.append(id,index:index,encoded:bytes[at..<end].base64EncodedString())
                            index+=1;at=end
                        }
                        try Data("later revision".utf8).write(to:target,options:.atomic)
                    }
                    _=try await writer.commit(id);fatalError("accepted incomplete or conflicting output")
                }
            }catch NativeWriter.Failure.invalid {precondition(["duplicate","wrong-index"].contains(action))}
             catch NativeWriter.Failure.incomplete {precondition(action=="short")}
             catch NativeWriter.Failure.changed {precondition(action=="changed")}
            if action=="changed" {try assertRetained(Data("later revision".utf8))}
            else {try assertRetained(old)}
        }
        let id=try await writer.begin(target,count:bytes.count)
        for (index,start) in stride(from:0,to:bytes.count,by:size).enumerated(){
            let end=min(bytes.count,start+size)
            let result=try await writer.append(id,index:index,encoded:bytes[start..<end].base64EncodedString())
            precondition(result==end)
        }
        let got=try await writer.commit(id)
        let expected=SHA256.hash(data:bytes).map{String(format:"%02x",$0)}.joined()
        precondition(got==expected)
        try assertRetained(bytes)
        let expectedBefore=try NativeWriter.identity(target)
        let changed=Data("another edit while rendering a PDF".utf8)
        try changed.write(to:target,options:.atomic)
        do {
            _=try await writer.save(target,bytes:bytes,expecting:expectedBefore)
            fatalError("PDF destination changed")
        }catch NativeWriter.Failure.changed {}
        try assertRetained(changed)
        let result=try await writer.save(target,bytes:bytes,expecting:NativeWriter.identity(target))
        precondition(result==expected)
        try assertRetained(bytes)
        let retirement=try await writer.begin(target,count:1)
        let progress=try await writer.resumeText(retirement)
        precondition(progress["index"]==0 && progress["size"]==0)
        do {
            _=try await writer.append(retirement,index:0,bytes:Data([7]))
            fatalError("late request appended")
        } catch NativeWriter.Failure.invalid {}
        _=try await writer.append(retirement,index:0,encoded:"YQ==")
        _=try await writer.commit(retirement)
        try assertRetained(Data([97]))
        let page=folder.appendingPathComponent("工作 页面.html")
        let link=folder.appendingPathComponent("编辑器.html")
        let other=folder.appendingPathComponent("其他页面.html")
        try Data("editor".utf8).write(to:page)
        try Data("other".utf8).write(to:other)
        try fm.createSymbolicLink(at:link,withDestinationURL:page)
        let bridge=NativeFiles(link)
        precondition(bridge.acceptsPage(link) && bridge.acceptsPage(page))
        precondition(!bridge.acceptsPage(nil) && !bridge.acceptsPage(other))
        precondition(!bridge.acceptsPage(URL(string:"https://example.invalid/editor.html")))
        // Reusing the same path must not authorize a new target between chunks.
        try fm.removeItem(at:link)
        try fm.createSymbolicLink(at:link,withDestinationURL:other)
        precondition(!bridge.acceptsPage(link) && !bridge.acceptsPage(other))
        precondition(bridge.acceptsPage(page))
        print("Chunk boundaries, cancel, truncation, duplicate chunks, changed destination and atomic replacement passed")
    }
}
