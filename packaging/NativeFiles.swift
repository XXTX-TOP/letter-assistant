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
    #if MAC_APP_STORE
    // A save-panel grant covers the chosen file, not its parent. Ask the
    // system for a private replacement directory on the destination volume.
    private final class Replacement {
        let directory:URL
        init(for target:URL)throws {
            guard target.isFileURL,!target.hasDirectoryPath else {throw Failure.invalid}
            directory=try FileManager.default.url(for:.itemReplacementDirectory,in:.userDomainMask,
                                                   appropriateFor:target,create:true)
        }
        deinit { _=rmdir(directory.path) } // Only remove an empty staging directory.
    }
    #endif
    private final class Stage {
        #if MAC_APP_STORE
        let replacement:Replacement
        #endif
        let item:URL
        let destination:URL
        let identifier=UUID().uuidString
        let handle:FileHandle
        let device:dev_t, inode:ino_t
        let expected:Int
        var size=0
        var next=0
        var hash=SHA256()
        var committed=false
        var allowBinary=true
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
            #if MAC_APP_STORE
            let scratch=try Replacement(for:url)
            replacement=scratch
            item=scratch.directory.appendingPathComponent(".letter-"+identifier+".partial")
            #else
            item=url.deletingLastPathComponent().appendingPathComponent(".letter-"+identifier+".partial")
            #endif
            let fd=open(item.path,O_CREAT|O_EXCL|O_RDWR|O_NOFOLLOW|O_CLOEXEC,0o600)
            guard fd>=0 else {throw Failure.io}
            var st=stat()
            guard fstat(fd,&st)==0 else {close(fd);throw Failure.io}
            device=st.st_dev;inode=st.st_ino
            handle=FileHandle(fileDescriptor:fd,closeOnDealloc:true)
        }
        deinit {
            if !committed {
                try? handle.close()
                var st=stat()
                if lstat(item.path,&st)==0,st.st_dev==device,st.st_ino==inode {unlink(item.path)}
            }
        }
    }
    private var current:Stage?
    nonisolated static func identity(_ url:URL)throws->String {try Stage.identity(url)}
    // A PDF is already a native Data. Use slices of the existing allocation,
    // and apply the same durability and destination checks as a Word save.
    func save(_ url:URL,bytes:Data,expecting:String)throws->String {
        let id=try begin(url,count:bytes.count)
        defer {cancel(id)}
        guard current?.fingerprint==expecting else {throw Failure.changed}
        for (index,start) in stride(from:bytes.startIndex,to:bytes.endIndex,by:Self.maxChunk).enumerated() {
            let end=min(start+Self.maxChunk,bytes.endIndex)
            _=try append(id,index:index,bytes:bytes[start..<end])
        }
        return try commit(id)
    }
    func begin(_ url:URL,count:Int)throws->String {
        guard current==nil else {throw Failure.busy}
        guard count>0 && count<=Self.allowed(url.lastPathComponent) else {throw Failure.invalid}
        let stage=try Stage(url,count:count)
        current=stage
        return stage.identifier
    }
    // The same actor serializes native data and the older text bridge. Once
    // text recovery starts, no delayed binary request may append to this stage.
    func resumeText(_ id:String)throws->[String:Int] {
        guard let stage=current,stage.identifier==id else {throw Failure.invalid}
        stage.allowBinary=false
        return ["size":stage.size,"index":stage.next]
    }
    func append(_ id:String,index:Int,encoded:String)throws->Int {
        guard encoded.utf8.count<=Self.maxChunk*4/3,let data=Data(base64Encoded:encoded) else {
            cancel(id);throw Failure.invalid
        }
        return try append(id,index:index,bytes:data,binary:false)
    }
    func append(_ id:String,index:Int,bytes:Data,binary:Bool=true)throws->Int {
        guard let stage=current,stage.identifier==id,!binary || stage.allowBinary else {throw Failure.invalid}
        do {
            guard stage.next==index,!bytes.isEmpty,
                  bytes.count<=Self.maxChunk,stage.size+bytes.count<=stage.expected else {throw Failure.invalid}
            try stage.handle.write(contentsOf:bytes)
            stage.hash.update(data:bytes)
            stage.next+=1;stage.size+=bytes.count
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
        var opened=stat(),named=stat()
        guard fstat(stage.handle.fileDescriptor,&opened)==0,lstat(stage.item.path,&named)==0,
              opened.st_ino==named.st_ino,opened.st_dev==named.st_dev,named.st_size==total,
              try Stage.identity(stage.destination)==stage.fingerprint else {throw Failure.changed}
        try stage.handle.close()
        // A newly chosen name must still be vacant at the instant of rename.
        let moved=stage.fingerprint=="new" ?
            renamex_np(stage.item.path,stage.destination.path,UInt32(RENAME_EXCL)):
            rename(stage.item.path,stage.destination.path)
        guard moved==0 else {throw Failure.io}
        stage.committed=true
        return digest.map{String(format:"%02x",$0)}.joined()
    }
    func cancel(_ id:String){if current?.identifier==id {current=nil}}
}

// A UTType alone cannot distinguish a template from another JSON document.
// Validate the chosen URL in the panel. Never rewrite it after overwrite approval.
@MainActor
final class NativeSaveName:NSObject,NSOpenSavePanelDelegate {
    private let name:String
    private let suffix:String
    init(_ name:String) {
        self.name=name
        suffix=name.lowercased().hasSuffix(".模板.json") ? ".模板.json" : "."+(name as NSString).pathExtension.lowercased()
    }
    func issue(_ filename:String)->String? {
        #if MAC_APP_STORE
        guard [".模板.json",".json",".dotx",".docx",".letterpack",".pdf",".csv",".txt",".zip"].contains(suffix),
              filename.utf8.count<=255,!filename.hasPrefix("."),
              !filename.unicodeScalars.contains(where:{$0.value<32 || "/:\\".unicodeScalars.contains($0)})
        else {return "请检查文件名及保存格式。"}
        #else
        guard [".模板.json",".json",".dotx",".docx",".letterpack"].contains(suffix) else {return nil}
        #endif
        let lower=filename.lowercased()
        if suffix==".json" && lower.hasSuffix(".模板.json") {return "普通文件不能使用 .模板.json 后缀，请换一个文件名。"}
        guard lower.hasSuffix(suffix) else {return "请保留文件名末尾的 \(suffix)。"}
        let stem=String(filename.dropLast(suffix.count)).precomposedStringWithCanonicalMapping
        guard !stem.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else {return "请填写文件名。"}
        if suffix==".模板.json" || suffix==".dotx" {
            // Keep renamed files importable by templatePreset.validateName.
            guard stem.utf16.count<=52,stem==stem.trimmingCharacters(in:.whitespacesAndNewlines),
                  !stem.hasPrefix("."),!stem.hasSuffix("."),
                  !stem.unicodeScalars.contains(where:{$0.value<32 || "\\/:*?\"<>|".unicodeScalars.contains($0)})
            else {return "模板名称限 52 个字符，不能含特殊符号或以空格、句点开头或结尾。"}
        }
        return nil
    }
    func panel(_ sender:Any,validate url:URL)throws {
        if let message=issue(url.lastPathComponent) {
            throw NSError(domain:"NativeSaveName",code:1,userInfo:[NSLocalizedDescriptionKey:message])
        }
    }
    func begin(_ panel:NSSavePanel,for window:NSWindow,completion:@escaping (URL?)->Void) {
        #if MAC_APP_STORE
        guard name==(name as NSString).lastPathComponent,
              !name.unicodeScalars.contains(where:{$0.value<32 || "/:\\".unicodeScalars.contains($0)})
        else {completion(nil);return}
        #endif
        panel.nameFieldStringValue=name;panel.isExtensionHidden=false;panel.canCreateDirectories=true
        if let type=UTType(filenameExtension:(name as NSString).pathExtension){panel.allowedContentTypes=[type]}
        if suffix==".模板.json" {panel.message="改名时请保留 .模板.json 后缀，方便再次导入。"}
        panel.delegate=self
        // The panel's delegate is weak. Keep it alive through the final check.
        panel.beginSheetModal(for:window){ [self] result in
            guard result == .OK,let url=panel.url else {completion(nil);return}
            guard issue(url.lastPathComponent)==nil else {
                #if MAC_APP_STORE
                url.stopAccessingSecurityScopedResource()
                #endif
                completion(nil);return
            }
            completion(url)
        }
    }
}

@MainActor
final class NativeFiles:NSObject,WKScriptMessageHandlerWithReply,WKURLSchemeHandler {
    private let trustedPage:URL
    private let writer=NativeWriter()
    private var active=false
    #if MAC_APP_STORE
    private var saveGrant:StoreFileGrant?
    #endif
    private var proof:LayoutProof?
    private var startingProof:LayoutProof.Activity?
    #if !MAC_APP_STORE
    private weak var scratchPanel:NSOpenPanel?
    #endif
    private var runningProof:(id:String,trial:LayoutProof)?
    private var proofSize=0
    var proofInProgress:Bool { startingProof != nil || proof != nil || runningProof != nil }
    func cancelProof(){
        forgetPages()
        runningProof?.trial.activity.cancel()
        startingProof?.cancel()
        #if !MAC_APP_STORE
        scratchPanel?.cancel(nil)
        #endif
        guard let trial=proof,!identifier.isEmpty else {return}
        trial.activity.cancel()
        let id=identifier
        Task {
            await writer.cancel(id)
            if proof===trial,identifier==id {finished()}
        }
    }
    private var proofPDF:(String,Data)?
    private var proofPages:(String,Data)?
    private var pageImage:(String,Data)?
    private var drawingPage=false
    private var pageTimeout:Task<Void,Never>?
    private var expires:Task<Void,Never>?
    private var identifier=""
    private var name=""
    typealias Choose = @MainActor (String,NSWindow) async -> URL?
    private let destination:Choose
    // Pin only the app page. Resolve the live WebView URL on every message,
    // including each chunk, so a redirected link cannot inherit permission.
    init(_ page:URL,choose:Choose?=nil){
        trustedPage=page.resolvingSymlinksInPath()
        destination=choose ?? Self.requestDestination
    }
    func acceptsPage(_ url:URL?)->Bool {
        guard let url=url,url.isFileURL else {return false}
        return url.resolvingSymlinksInPath()==trustedPage
    }
    // Capabilities exist only for the active native panel or the PDF just
    // written. There is no location on disk or LAN address in the request.
    private var requests=[ObjectIdentifier:Task<Void,Never>]()
    private var receipt:(String,Data)?
    func offer(_ data:Data)->String {
        let token=UUID().uuidString
        receipt=(token,data)
        return token
    }
    func release(_ token:String){
        if receipt?.0==token {receipt=nil}
    }
    func webView(_ view:WKWebView,stop task:WKURLSchemeTask){
        requests.removeValue(forKey:ObjectIdentifier(task as AnyObject))?.cancel()
    }
    func webView(_ view:WKWebView,start task:WKURLSchemeTask){
        let request=task.request
        guard let url=request.url,acceptsPage(view.url) else {
            task.didFailWithError(URLError(.badURL));return
        }
        func send(_ data:Data,_ type:String){
            let headers=["Access-Control-Allow-Origin":"null","Cache-Control":"no-store","Content-Type":type,
                         "Content-Length":String(data.count)]
            task.didReceive(HTTPURLResponse(url:url,statusCode:200,httpVersion:nil,headerFields:headers)!)
            task.didReceive(data)
            task.didFinish()
        }
        if request.httpMethod=="GET",let (token,pdf)=receipt,
           url.absoluteString=="letterfile://local/pdf/"+token {
            receipt=nil
            send(pdf,"application/pdf")
            return
        }
        if request.httpMethod=="GET",let (token,png)=pageImage,
           url.absoluteString=="letterfile://local/preview/"+token {
            pageImage=nil;send(png,"image/png");return
        }
        if request.httpMethod=="GET",let (token,pdf)=proofPDF,
           url.absoluteString=="letterfile://local/proof/"+token {
            proofPDF=nil;send(pdf,"application/pdf");return
        }
        let id=identifier
        guard request.httpMethod=="POST",active,!id.isEmpty,let n=Int(url.lastPathComponent),n>=0,
              url.absoluteString=="letterfile://local/write/"+id+"/"+String(n),
              let data=request.httpBody,!data.isEmpty,data.count<=NativeWriter.maxChunk else {
            task.didFailWithError(URLError(.badURL));return
        }
        let key=ObjectIdentifier(task as AnyObject)
        requests[key]=Task { @MainActor [weak self] in
            guard let self=self else {return}
            do {
                let wrote=try await self.writer.append(id,index:n,bytes:data)
                guard !Task.isCancelled,self.requests.removeValue(forKey:key) != nil else {return}
                guard self.identifier==id else {task.didFailWithError(URLError(.cancelled));return}
                self.proof?.activity.advance(.upload,wrote,self.proofSize)
                self.idle(id)
                send(Data(String(wrote).utf8),"text/plain")
            } catch {
                guard !Task.isCancelled,self.requests.removeValue(forKey:key) != nil else {return}
                task.didFailWithError(URLError(.cannotWriteToFile))
            }
        }
    }
    private func finished(){
        #if MAC_APP_STORE
        saveGrant=nil
        #endif
        expires?.cancel();expires=nil
        identifier="";name="";active=false;proof=nil;proofSize=0
    }
    private func idle(_ id:String){
        expires?.cancel()
        expires=Task { [weak self] in
            try? await Task.sleep(nanoseconds:120_000_000_000)
            guard !Task.isCancelled,let self=self,id==self.identifier else {return}
            await self.writer.cancel(id)
            if self.identifier==id {self.finished()}
        }
    }
    private static func requestDestination(_ name:String,window:NSWindow)async->URL? {
        let panel=NSSavePanel()
        return await withCheckedContinuation { continuation in
            NativeSaveName(name).begin(panel,for:window){continuation.resume(returning:$0)}
        }
    }
    #if !MAC_APP_STORE
    private func scratch(_ window:NSWindow)async->URL? {
        let panel=NSOpenPanel()
        scratchPanel=panel
        defer {scratchPanel=nil}
        panel.canChooseDirectories=true;panel.canChooseFiles=false
        panel.allowsMultipleSelection=false;panel.prompt="使用此文件夹"
        panel.directoryURL=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask).first
        panel.message="请选择 WPS 可读写的本地临时目录，避开同步盘。只在新建子目录中转换本次副本，核对后删除。"
        return await withCheckedContinuation { c in
            panel.beginSheetModal(for:window){c.resume(returning:$0 == .OK ? panel.url:nil)}
        }
    }
    #endif
    private func forgetPages() {
        pageTimeout?.cancel();pageTimeout=nil
        proofPages=nil;pageImage=nil;proofPDF=nil
    }
    private func viewTimeout(_ id:String) {
        pageTimeout?.cancel()
        pageTimeout=Task { [weak self] in
            try? await Task.sleep(nanoseconds:300_000_000_000)
            if !Task.isCancelled,self?.proofPages?.0==id {self?.forgetPages()}
        }
    }
    private func viewProof(_ args:[String:Any],release:Bool)async throws->[String:String] {
        guard let id=args["id"] as? String,let (saved,data)=proofPages,id==saved else {throw LayoutProof.Failure.changed}
        if release {forgetPages();return [:]}
        guard let number=args["number"] as? Int,(1...250).contains(number),!drawingPage else {throw LayoutProof.Failure.invalid}
        drawingPage=true;defer{drawingPage=false}
        viewTimeout(id)
        let png=try await Task.detached(priority:.userInitiated){try LayoutProof.thumbnail(data,number:number)}.value
        guard proofPages?.0==id else {throw LayoutProof.Failure.changed}
        let token=UUID().uuidString
        pageImage=(token,png)
        return ["token":token]
    }
    private func beginProof(_ args:[String:Any],window:NSWindow)async throws->[String:Any] {
        guard let value=args["engine"] as? String,let engine=LayoutProof.Engine(rawValue:value),
              let size=args["size"] as? Int,size>4,size<=LayoutProof.limit else {throw LayoutProof.Failure.large}
        forgetPages()
        let starting=LayoutProof.Activity()
        active=true;startingProof=starting
        defer {startingProof=nil}
        #if MAC_APP_STORE
        guard engine == .pdf else {throw LayoutProof.Failure.invalid}
        let root:URL?=nil
        #else
        var root:URL?
        if engine == .wps {
            guard let dir=await scratch(window) else{finished();return ["cancelled":true]}
            root=dir
        }
        #endif
        try starting.check()
        let trial=try LayoutProof(engine,workingRoot:root,activity:starting)
        identifier=try await writer.begin(trial.input,count:size)
        if starting.cancelled {await writer.cancel(identifier);throw LayoutProof.Failure.cancelled}
        proof=trial;proofSize=size;trial.activity.advance(.upload,0,size);idle(identifier)
        return ["id":identifier,"chunk":NativeWriter.maxChunk,"binary":true,"progress":true]
    }
    private func readProof(_ session:LayoutProof,_ digest:String)async throws->[String:Any] {
        let data=try await Task.detached(priority:.userInitiated) {
            let result=Result{try session.run(expected:digest)}
            try session.discard()
            return try result.get()
        }.value
        try session.activity.check()
        if session.engine.microsoft {return ["report":data.report]}
        let viewID=UUID().uuidString
        proofPages=(viewID,data.bytes)
        viewTimeout(viewID)
        var result=["report":data.report,"viewID":viewID]
        if let pdf=data.pdf {
            let token=UUID().uuidString
            proofPDF=(token,pdf)
            result["token"]=token
            Task { [weak self] in
                try? await Task.sleep(nanoseconds:30_000_000_000)
                if self?.proofPDF?.0==token { self?.proofPDF=nil }
            }
        }
        return result
    }
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,
                               replyHandler:@escaping @MainActor @Sendable (Any?,String?)->Void) {
        guard message.frameInfo.isMainFrame,acceptsPage(message.webView?.url),
              let window=message.webView?.window,let args=message.body as? [String:Any],let op=args["op"] as? String else {
            replyHandler(nil,"Invalid source");return
        }
        #if MAC_APP_STORE
        guard message.name=="fileStream" || message.name=="layoutProof" else {
            replyHandler(nil,"Invalid source");return
        }
        #endif
        Task {
            let isProof=message.name=="layoutProof"
            if isProof,let id=args["id"] as? String,!id.isEmpty {
                if let job=runningProof,job.id==id {
                    if op=="cancel" {job.trial.activity.cancel();replyHandler(true,nil);return}
                    if op=="progress" {replyHandler(job.trial.activity.snapshot(),nil);return}
                }
                if op=="progress" {
                    guard id==identifier,let trial=proof else {replyHandler(nil,"本次校验已结束。");return}
                    replyHandler(trial.activity.snapshot(),nil);return
                }
            }
            if isProof && (op=="page" || op=="release") {
                do {replyHandler(try await viewProof(args,release:op=="release"),nil)}
                catch {replyHandler(nil,"本页无法显示，或本次核对已过期。请重新校验。")}
                return
            }
            if isProof && op=="begin" {
                guard !active,!proofInProgress else {replyHandler(nil,"正在保存或校验其他稿件，请稍后再试。");return}
                do {replyHandler(try await beginProof(args,window:window),nil)}
                catch let error as LayoutProof.Failure {finished();replyHandler(nil,error.rawValue)}
                catch {finished();replyHandler(nil,"无法创建临时副本，请核对可用空间和目录权限。")}
                return
            }
            if op=="begin" {
                guard !active,let filename=args["name"] as? String,filename==(filename as NSString).lastPathComponent,
                      filename.utf8.count<=255,!filename.hasPrefix("."),!filename.contains(":"),
                      ["json","docx","dotx","pdf","csv","txt","zip","letterpack"].contains((filename as NSString).pathExtension.lowercased()),
                      let size=args["size"] as? Int,size>0,size<=NativeWriter.allowed(filename) else {
                    replyHandler(nil,"请检查文件名、文件大小或其他保存任务。");return
                }
                active=true
                guard let target=await destination(filename,window) else {
                    finished();replyHandler(["cancelled":true],nil);return
                }
                #if MAC_APP_STORE
                saveGrant=StoreFileGrant(panelURL:target)
                #endif
                do {
                    identifier=try await writer.begin(target,count:size)
                    name=target.lastPathComponent
                    idle(identifier)
                    replyHandler(["id":identifier,"chunk":NativeWriter.maxChunk,"binary":true],nil)
                }catch {finished();replyHandler(nil,"无法在所选位置创建文件。")}
                return
            }
            guard active,(proof != nil)==isProof,let id=args["id"] as? String,!id.isEmpty,id==identifier else {
                replyHandler(nil,"当前保存任务已结束。");return
            }
            expires?.cancel()
            do {
                switch op {
                case "resumeText":
                    let state=try await writer.resumeText(id)
                    guard identifier==id else {throw NativeWriter.Failure.invalid}
                    idle(id);replyHandler(state,nil)
                case "part":
                    guard let index=args["index"] as? Int,let data=args["data"] as? String else {throw NativeWriter.Failure.invalid}
                    let n=try await writer.append(id,index:index,encoded:data)
                    guard identifier==id else {throw NativeWriter.Failure.invalid}
                    proof?.activity.advance(.upload,n,proofSize)
                    idle(id);replyHandler(n,nil)
                case "commit":
                    if let trial=proof {
                        // Retire the upload token before crossing an await. Only
                        // cancel and progress can address this task from now on.
                        identifier="";runningProof=(id,trial)
                        defer {runningProof=nil}
                        let sha:String
                        do {sha=try await writer.commit(id)} catch {finished();throw error}
                        finished()
                        // The ordinary writer is free during Office rendering.
                        // Never finish or cancel a newer save in this catch.
                        do {replyHandler(try await readProof(trial,sha),nil)}
                        catch let error as LayoutProof.Failure {replyHandler(nil,error.rawValue)}
                        catch {replyHandler(nil,"未能读取办公软件生成的文件。请用该软件导出的 PDF 进行核对。")}
                        return
                    }
                    let sha=try await writer.commit(id)
                    let result=["sha":sha,"name":name];finished();replyHandler(result,nil)
                case "cancel":
                    proof?.activity.cancel()
                    await writer.cancel(id)
                    if id==identifier {finished()}
                    replyHandler(true,nil)
                default: throw NativeWriter.Failure.invalid
                }
            } catch {
                await writer.cancel(id)
                if identifier==id {finished()}
                if isProof {replyHandler(nil,"未能读取办公软件生成的文件。请用该软件导出的 PDF 进行核对。");return}
                replyHandler(nil,"保存中断，请检查可用空间和原文件状态，重新另存。")
            }
        }
    }
}
