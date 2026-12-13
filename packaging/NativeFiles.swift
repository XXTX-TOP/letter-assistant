import Cocoa
import UniformTypeIdentifiers
import CryptoKit
import WebKit
import Darwin

// One file, one in-order stream. The destination always retains either the
// previous complete file or the new complete file, never an intermediate copy.
actor NativeWriter {
    enum Failure:Error { case invalid, busy, incomplete, changed, io }
    static let maxChunk=384*1024
    static let maximum=300*1024*1024
    static let backupMaximum=2*1024*1024*1024
    static func allowed(_ file:String)->Int {
        (file as NSString).pathExtension.lowercased()=="letterpack" ? backupMaximum:maximum
    }
    private final class Stage {
        let item:URL
        let destination:URL
        let identifier=UUID().uuidString
        let handle:FileHandle
        let expected:Int
        var size=0
        var next=0
        var hash=SHA256()
        var committed=false
        let fingerprint:String
        static func identity(_ file:URL)throws->String {
            var info=stat()
            guard lstat(file.path,&info)==0 else {
                guard errno==ENOENT else {throw Failure.io}
                return "new"
            }
            guard (info.st_mode & S_IFMT)==S_IFREG else {throw Failure.invalid}
            return "\(info.st_dev)-\(info.st_ino)-\(info.st_size)-\(info.st_mtimespec.tv_sec)-\(info.st_mtimespec.tv_nsec)"
        }
        init(_ url:URL,count:Int)throws {
            destination=url
            expected=count
            fingerprint=try Self.identity(url)
            item=url.deletingLastPathComponent().appendingPathComponent(".letter-"+identifier+".partial")
            let fd=open(item.path,O_CREAT|O_EXCL|O_RDWR|O_NOFOLLOW|O_CLOEXEC,0o600)
            guard fd>=0 else {throw Failure.io}
            handle=FileHandle(fileDescriptor:fd,closeOnDealloc:true)
        }
        deinit {
            if !committed {
                try? handle.close()
                try? FileManager.default.removeItem(at:item)
            }
        }
    }
    private var current:Stage?
    func begin(_ url:URL,count:Int)throws->String {
        guard current==nil else {throw Failure.busy}
        guard count>0 && count<=Self.allowed(url.lastPathComponent) else {throw Failure.invalid}
        let stage=try Stage(url,count:count)
        current=stage
        return stage.identifier
    }
    func append(_ id:String,index:Int,encoded:String)throws->Int {
        guard let stage=current,stage.identifier==id else {throw Failure.invalid}
        do {
            guard stage.next==index,encoded.utf8.count<=Self.maxChunk*4/3,
                  let data=Data(base64Encoded:encoded),!data.isEmpty,
                  data.count<=Self.maxChunk,stage.size+data.count<=stage.expected else {throw Failure.invalid}
            try stage.handle.write(contentsOf:data)
            stage.hash.update(data:data)
            stage.next+=1;stage.size+=data.count
            return stage.size
        } catch { current=nil;throw error }
    }
    func commit(_ id:String)throws->String {
        guard let stage=current,stage.identifier==id else {throw Failure.invalid}
        defer { current=nil }
        guard stage.size==stage.expected else {throw Failure.incomplete}
        try stage.handle.synchronize()
        try stage.handle.seek(toOffset:0)
        var readback=SHA256(),total=0
        while let bytes=try stage.handle.read(upToCount:Self.maxChunk),!bytes.isEmpty {
            readback.update(data:bytes);total+=bytes.count
            guard total<=stage.expected else {throw Failure.incomplete}
        }
        let digest=stage.hash.finalize()
        guard total==stage.expected,digest==readback.finalize() else {throw Failure.incomplete}
        try stage.handle.close()
        guard try Stage.identity(stage.destination)==stage.fingerprint else {throw Failure.changed}
        guard rename(stage.item.path,stage.destination.path)==0 else {throw Failure.io}
        stage.committed=true
        return digest.map{String(format:"%02x",$0)}.joined()
    }
    func cancel(_ id:String){if current?.identifier==id {current=nil}}
}

@MainActor
final class NativeFiles:NSObject,WKScriptMessageHandlerWithReply {
    private let page:URL
    private let writer=NativeWriter()
    private var active=false
    private var expires:Task<Void,Never>?
    private var identifier=""
    private var name=""
    init(_ page:URL){self.page=page}
    private func finished(){
        expires?.cancel();expires=nil
        identifier="";name="";active=false
    }
    private func idle(_ id:String){
        expires?.cancel()
        expires=Task { [weak self] in
            try? await Task.sleep(nanoseconds:120_000_000_000)
            guard !Task.isCancelled,let self=self,id==self.identifier else {return}
            await self.writer.cancel(id)
            self.finished()
        }
    }
    private func destination(_ name:String,window:NSWindow)async->URL? {
        let panel=NSSavePanel()
        panel.nameFieldStringValue=name;panel.isExtensionHidden=false;panel.canCreateDirectories=true
        let ext=(name as NSString).pathExtension
        if let type=UTType(filenameExtension:ext){panel.allowedContentTypes=[type]}
        return await withCheckedContinuation { continuation in
            panel.beginSheetModal(for:window){result in continuation.resume(returning:result == .OK ? panel.url:nil)}
        }
    }
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,
                               replyHandler:@escaping @MainActor @Sendable (Any?,String?)->Void) {
        guard message.frameInfo.isMainFrame,message.webView?.url?.resolvingSymlinksInPath()==page.resolvingSymlinksInPath(),
              let window=message.webView?.window,let args=message.body as? [String:Any],let op=args["op"] as? String else {
            replyHandler(nil,"Invalid source");return
        }
        Task {
            if op=="begin" {
                guard !active,let filename=args["name"] as? String,filename==(filename as NSString).lastPathComponent,
                      filename.utf8.count<=255,!filename.hasPrefix("."),!filename.contains(":"),
                      ["json","docx","pdf","csv","txt","zip","letterpack"].contains((filename as NSString).pathExtension.lowercased()),
                      let size=args["size"] as? Int,size>0,size<=NativeWriter.allowed(filename) else {
                    replyHandler(nil,"请检查文件名、文件大小或其他保存任务。");return
                }
                active=true
                guard let target=await destination(filename,window:window) else {
                    finished();replyHandler(["cancelled":true],nil);return
                }
                do {
                    identifier=try await writer.begin(target,count:size)
                    name=target.lastPathComponent
                    idle(identifier)
                    replyHandler(["id":identifier,"chunk":NativeWriter.maxChunk],nil)
                }catch {finished();replyHandler(nil,"无法在所选位置创建文件。")}
                return
            }
            guard active,let id=args["id"] as? String,!id.isEmpty,id==identifier else {
                replyHandler(nil,"当前保存任务已结束。");return
            }
            expires?.cancel()
            do {
                switch op {
                case "part":
                    guard let index=args["index"] as? Int,let data=args["data"] as? String else {throw NativeWriter.Failure.invalid}
                    let n=try await writer.append(id,index:index,encoded:data)
                    idle(id);replyHandler(n,nil)
                case "commit":
                    let sha=try await writer.commit(id)
                    let result=["sha":sha,"name":name];finished();replyHandler(result,nil)
                case "cancel":
                    await writer.cancel(id);finished();replyHandler(true,nil)
                default: throw NativeWriter.Failure.invalid
                }
            } catch {
                await writer.cancel(id);finished()
                replyHandler(nil,"保存中断，请检查可用空间和原文件状态，重新另存。")
            }
        }
    }
}
