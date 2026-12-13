import Foundation
import CryptoKit
@main struct NativeFilesTest {
    static func main() async throws {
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
        print("Chunk boundaries, cancel, truncation, duplicate chunks, changed destination and atomic replacement passed")
    }
}
