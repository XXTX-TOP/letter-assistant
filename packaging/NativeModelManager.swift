import Cocoa
import Darwin
import CryptoKit

private struct ModelInstallEvent: Decodable, Sendable {
    let phase: String
    let done: Int64?
    let total: Int64?
    let code: String?
}

private enum ModelInstallFailure: Error { case unavailable, unsafe, integrity, process, exists, disk }

// Fixed commands only; no document data, shell or arbitrary script. This
// worker is deliberately separate from the network-denied inference process.
private final class ModelInstallProcess: @unchecked Sendable {
    private let lock=NSLock()
    private var child: Process?
    private var stopped=false
    func stop() {
        lock.lock()
        stopped=true
        let running=child
        if let running, running.isRunning {running.terminate()}
        lock.unlock()
        DispatchQueue.global(qos:.utility).asyncAfter(deadline:.now()+6) { [weak self] in
            guard let self else{return}
            self.lock.lock()
            defer {self.lock.unlock()}
            if let child=self.child,child.isRunning {_ = Darwin.kill(child.processIdentifier,SIGKILL)}
        }
    }

    func execute(_ executable:URL,args:[String],home:URL,events:(@Sendable (ModelInstallEvent)->Void)?) throws -> Data {
        let process=Process(),pipe=Pipe()
        process.executableURL=executable
        process.arguments=args
        process.environment=["HOME":home.path,"PATH":"/usr/bin:/bin","PYTHONNOUSERSITE":"1",
                             "HF_HUB_DISABLE_TELEMETRY":"1","DO_NOT_TRACK":"1"]
        process.currentDirectoryURL=home
        process.standardInput=FileHandle.nullDevice
        process.standardOutput=pipe
        process.standardError=FileHandle.nullDevice
        lock.lock()
        if stopped {lock.unlock();throw CancellationError()}
        do {try process.run()}catch{lock.unlock();throw ModelInstallFailure.process}
        child=process
        lock.unlock()
        try? pipe.fileHandleForWriting.close()
        defer {
            try? pipe.fileHandleForReading.close()
            lock.lock();child=nil;lock.unlock()
        }
        do{
            var output=Data(),pending=Data()
            while let chunk=try pipe.fileHandleForReading.read(upToCount:4096),!chunk.isEmpty {
                if let events {
                    pending.append(chunk)
                    while let newline=pending.firstIndex(of:10) {
                        let line=Data(pending[..<newline])
                        pending.removeSubrange(pending.startIndex...newline)
                        guard line.count<=1024,let event=try? JSONDecoder().decode(ModelInstallEvent.self,from:line) else{throw ModelInstallFailure.process}
                        events(event)
                    }
                    guard pending.count<=1024 else{throw ModelInstallFailure.process}
                }else{
                    guard output.count+chunk.count<=1024*1024 else{throw ModelInstallFailure.process}
                    output.append(chunk)
                }
            }
            process.waitUntilExit()
            lock.lock();let cancelled=stopped;lock.unlock()
            guard !cancelled else{throw CancellationError()}
            guard process.terminationStatus==0,pending.isEmpty else{throw ModelInstallFailure.process}
            return output
        }catch{
            stop();process.waitUntilExit();throw error
        }
    }

    static func run(_ executable:URL,args:[String],home:URL,events:(@Sendable (ModelInstallEvent)->Void)?=nil) async throws->Data {
        let job=ModelInstallProcess()
        return try await withTaskCancellationHandler(operation:{
            try await withCheckedThrowingContinuation { (continuation:CheckedContinuation<Data,Error>) in
                DispatchQueue.global(qos:.userInitiated).async {
                    do{continuation.resume(returning:try job.execute(executable,args:args,home:home,events:events))}
                    catch{continuation.resume(throwing:error)}
                }
            }
        },onCancel:{job.stop()})
    }
}

@MainActor
final class NativeModelManager:NSObject {
    // Re-check at execution, but never broaden the permission captured at confirmation.
    static func resolveRuntime(current:URL?,allowRuntimeDownload:Bool,
                               prepare:() async throws -> URL) async throws -> URL? {
        try Task.checkCancellation()
        if let current {return current}
        guard allowRuntimeDownload else{return nil}
        let prepared=try await prepare()
        try Task.checkCancellation()
        return prepared
    }

    private weak var owner:NSWindow?
    var isBusy:Bool {panel != nil || task != nil}
    private var panel:NSPanel?
    private var modelCards:[NSButton]=[]
    private var selected:LocalAIBackend = .qwen3
    private var explicitlySelected=false
    private weak var status:NSTextField?
    private weak var progress:NSProgressIndicator?
    private weak var install:NSButton?
    private weak var verify:NSButton?
    private weak var importButton:NSButton?
    private weak var remove:NSButton?
    private weak var close:NSButton?
    private weak var cleanRuntime:NSButton?
    private weak var discardResume:NSButton?
    private var task:Task<Void,Never>?
    private var epoch:UUID?
    private var lastError:String?
    private let home=FileManager.default.homeDirectoryForCurrentUser
    private var resources:URL? { Bundle.main.resourceURL }
    private var supported:Bool {
#if arch(arm64)
        if #available(macOS 14.0,*) {return FileManager.default.isExecutableFile(atPath:QwenConfiguration.sandbox.path)}
#endif
        return false
    }

    func show(in window:NSWindow) {
        guard !isBusy,window.attachedSheet==nil else{return}
        if !explicitlySelected {
            selected=LocalAIBackend.preferredManagedReady(LocalAIProvider.readyBackends(LocalAIBackend.managedModels))
        }
        let p=NSPanel(contentRect:NSRect(x:0,y:0,width:820,height:480),styleMask:[.titled],backing:.buffered,defer:false)
        p.title="本地 AI 模型管理";p.isReleasedWhenClosed=false
        let note=NSTextField(wrappingLabelWithString:"模型和运行环境均为可选组件。只有明确点击安装并确认后才联网下载；不会修改系统 Python 或自动切换模型。")
        let cards=LocalAIBackend.managedModels.enumerated().map { index,backend in
            let button=NSButton(radioButtonWithTitle:backend.label+" · "+backend.downloadLabel,target:self,action:#selector(selectionChanged(_:)))
            button.tag=index
            return button
        }
        let choices=NSStackView(views:cards);choices.orientation = .vertical;choices.alignment = .leading;choices.spacing=10
        let state=NSTextField(wrappingLabelWithString:"")
        let meter=NSProgressIndicator();meter.minValue=0;meter.maxValue=100;meter.isIndeterminate=false;meter.doubleValue=0
        let add=NSButton(title:"下载所选模型",target:self,action:#selector(installSelected))
        let local=NSButton(title:"导入本地目录",target:self,action:#selector(importSelected))
        let check=NSButton(title:"校验",target:self,action:#selector(verifySelected))
        let delete=NSButton(title:"删除所选模型",target:self,action:#selector(deleteSelected))
        let done=NSButton(title:"关闭",target:self,action:#selector(closeOrCancel))
        let row=NSStackView(views:[add,local,check,delete,done]);row.orientation = .horizontal;row.spacing=12
        for button in [add,local,check,delete,done] {button.setContentCompressionResistancePriority(.required,for:.horizontal)}
        let cleanup=NSButton(title:"移除独立运行环境（保留模型）",target:self,action:#selector(deleteRuntime))
        let discard=NSButton(title:"清除 Kimi 未完成下载（不影响已安装模型）",target:self,action:#selector(discardKimiResume))
        let stack=NSStackView(views:[note,choices,state,meter,row,cleanup,discard]);stack.orientation = .vertical;stack.alignment = .leading
        stack.edgeInsets=NSEdgeInsets(top:18,left:18,bottom:18,right:18);stack.spacing=12
        p.contentView=stack
        for v in [note,state,meter] {v.widthAnchor.constraint(equalTo:stack.widthAnchor,constant:-36).isActive=true}
        owner=window;panel=p;modelCards=cards;status=state;progress=meter;install=add;importButton=local;verify=check;remove=delete;close=done;cleanRuntime=cleanup;discardResume=discard
        refresh()
        window.beginSheet(p){[weak self,weak p] _ in
            guard let self,self.panel===p else{return}
            self.task?.cancel();self.epoch=nil;self.panel=nil;self.owner=nil;self.modelCards=[]
        }
    }

    private func modelDirectory(_ backend:LocalAIBackend)->URL? {
        backend.modelID.map{home.appendingPathComponent(".letter-"+$0+"-model",isDirectory:true)}
    }
    private func python()->URL? {
        guard let resources else{return nil}
        return LocalQwen.runtimePython(home:home,resources:resources)
    }
    private func hasKimiResume()->Bool {
        guard let resources,let data=try? Data(contentsOf:resources.appendingPathComponent("qwen_manifest.json")),
              let manifest=(try? JSONSerialization.jsonObject(with:data)) as? [String:Any],
              let kimi=manifest["kimilinear"] as? [String:Any],let revision=kimi["revision"] as? String,
              revision.range(of:"^[0-9a-f]{40}$",options:.regularExpression) != nil else{return false}
        let root=home.appendingPathComponent(".letter-kimilinear-resume-"+revision,isDirectory:true)
        return ["parts","assets"].contains{FileManager.default.fileExists(atPath:root.appendingPathComponent($0).path)}
    }
    private func refresh() {
        guard task==nil else{return}
        let exists=modelDirectory(selected).map{FileManager.default.fileExists(atPath:$0.path)} ?? false
        for (index,button) in modelCards.enumerated() {
            let backend=LocalAIBackend.managedModels[index]
            let found=modelDirectory(backend).map{FileManager.default.fileExists(atPath:$0.path)} ?? false
            let availability=found ? "已安装目录 · 使用前校验" : (backend.hasRequiredMemory ? "可下载" : "内存不足")
            button.title=backend.label+" · "+backend.downloadLabel+" · "+availability
            button.state = backend == selected ? .on:.off
            button.isEnabled=true
        }
        let resumed=selected == .kimilinear && hasKimiResume()
        install?.title=exists ? (python()==nil ? "准备运行环境" : "已安装目录") : (resumed ? "继续下载所选模型" : "下载所选模型")
        discardResume?.isEnabled=supported && resumed && python() != nil
        install?.isEnabled=supported && selected.hasRequiredMemory && (!exists || python()==nil)
        importButton?.isEnabled=supported && selected.hasRequiredMemory && !exists
        verify?.isEnabled=supported && exists && python() != nil
        remove?.isEnabled=supported && exists
        close?.title="关闭"
        cleanRuntime?.isEnabled=supported && (managedRuntimeDirectory().map{FileManager.default.fileExists(atPath:$0.path)} ?? false)
        if !supported {status?.stringValue="此机需要 Apple 芯片、macOS 14+ 及系统网络隔离工具；原有功能正常使用。";return}
        if !selected.hasRequiredMemory {status?.stringValue="\(selected.label) 要求至少 \(selected.memoryRequirementGiB) GiB 物理内存；已安装模型仍可校验或删除。";return}
        status?.stringValue=(python() == nil ? "运行环境未安装。" : "已检测本地运行环境。") +
            (exists ? " 已发现所选模型目录；使用前仍需校验。" : (resumed ? " 检测到当前Kimi版本暂存；再次确认下载会复核并续传。" : " 尚未安装所选模型。"))
    }

    @objc private func selectionChanged(_ sender:NSButton){
        guard task==nil,LocalAIBackend.managedModels.indices.contains(sender.tag) else{return}
        explicitlySelected=true
        selected=LocalAIBackend.managedModels[sender.tag];progress?.doubleValue=0;refresh()
    }

    private func confirm(_ title:String,_ message:String,_ button:String)->Bool {
        let ask=NSAlert();ask.messageText=title;ask.informativeText=message;ask.addButton(withTitle:"取消");ask.addButton(withTitle:button)
        return ask.runModal() == .alertSecondButtonReturn
    }
    @objc private func installSelected(){
        guard task==nil,supported,selected.hasRequiredMemory,let dir=modelDirectory(selected) else{return}
        let exists=FileManager.default.fileExists(atPath:dir.path)
        if exists && python() != nil {status?.stringValue="所选模型已存在。请先校验；若需重装，请明确删除该型号后再安装。";return}
        let label=selected.label
        let download=selected == .kimilinear ? "约27.65 GB模型，最低64 GiB内存；首次建议至少32 GB空闲磁盘。断网或取消后仅保留本版本私有暂存；再次确认下载可自动复核并续传，或手动清除。请不要与其他大模型下载、推理并行。" : selected == .deepseek14 ? "约8.32 GB模型，首次另需约105 MB运行环境；建议至少10.5 GB空闲磁盘。较慢，请使用稳定网络。" : "预计约1 GB网络流量，建议使用稳定网络。"
        let text=exists ? "已发现模型目录，只准备独立运行环境并校验模型；不会覆盖模型。"
            : "将下载 "+label+" 的固定版本文件，以及所需的独立 Python/MLX 运行环境（若未安装）。"+download+"不会修改系统 Python。"
        guard confirm("联网安装 "+label,text,"开始安装") else{return}
        start(backend:selected,verifyOnly:exists,allowRuntimeDownload:true)
    }
    @objc private func importSelected(){
        guard task==nil,supported,selected.hasRequiredMemory,let dest=modelDirectory(selected),!FileManager.default.fileExists(atPath:dest.path) else{return}
        let dialog=NSOpenPanel()
        dialog.canChooseDirectories=true;dialog.canChooseFiles=false;dialog.allowsMultipleSelection=false
        dialog.message="请选择与所选模型固定版本对应的本地文件目录。仅导入清单内文件。"
        guard dialog.runModal() == .OK,let source=dialog.url else{return}
        let allowRuntimeDownload=python()==nil
        let message=allowRuntimeDownload ? "将核对并复制本地模型文件，同时联网准备独立 Python/MLX 环境；不从网络下载模型。" :
            "将逐文件核对并复制所选本地模型，不联网下载模型、不覆盖任何文稿。"
        guard confirm("导入 "+selected.label,message,"开始导入") else{return}
        start(backend:selected,verifyOnly:false,allowRuntimeDownload:allowRuntimeDownload,source:source)
    }

    @objc private func verifySelected(){
        guard task==nil,supported,python() != nil else{return}
        start(backend:selected,verifyOnly:true,allowRuntimeDownload:false)
    }
    @objc private func deleteSelected(){
        guard task==nil,supported,let dir=modelDirectory(selected),let id=selected.modelID,
              let resources,let data=try? Data(contentsOf:resources.appendingPathComponent("qwen_manifest.json")),
              let registry=try? JSONDecoder().decode([String:LocalQwen.ModelEntry].self,from:data),
              let entry=registry[id],let names=try? FileManager.default.contentsOfDirectory(atPath:dir.path),
              Set(names).isSubset(of:Set(entry.files.keys)),
              dir.standardizedFileURL.path==dir.resolvingSymlinksInPath().path,
              (try? dir.resourceValues(forKeys:[.isSymbolicLinkKey]).isSymbolicLink)==false,
              names.allSatisfy({(try? dir.appendingPathComponent($0).resourceValues(forKeys:[.isSymbolicLinkKey]).isSymbolicLink)==false}) else{
            status?.stringValue="目录结构异常，未删除任何内容。";return
        }
        guard confirm("删除 "+selected.label+"？","只删除已确认的所选模型目录，保留其他模型、运行环境及所有文稿。此操作不可撤销。","删除所选模型") else{return}
        do{
            let trash=home.appendingPathComponent(".letter-qwen-delete-"+UUID().uuidString)
            try FileManager.default.moveItem(at:dir,to:trash)
            try FileManager.default.removeItem(at:trash)
            refresh();status?.stringValue="已删除所选模型；其他模型及文稿保留。"
        }catch{status?.stringValue="未能完成删除，请检查文件权限。"}
    }

    private func managedRuntimeDirectory()->URL? {
        QwenRuntimeSpec.load(resources).map{home.appendingPathComponent($0.directory,isDirectory:true)}
    }

    @objc private func deleteRuntime(){
        guard task==nil,supported,let dir=managedRuntimeDirectory(),
              dir.standardizedFileURL.path==dir.resolvingSymlinksInPath().path,
              let names=try? FileManager.default.contentsOfDirectory(atPath:dir.path),
              Set(names).isSubset(of:Set(["python",".letter-runtime-ready"])) else{
            status?.stringValue="独立运行环境目录结构异常，未删除任何内容。";return
        }
        guard confirm("移除独立 Python/MLX 环境？","只删除本应用专用环境，系统 Python、用户手动安装的环境、所有模型与文稿均保留。下次可重新安装。","确认移除") else{return}
        do{let trash=home.appendingPathComponent(".letter-qwen-runtime-delete-"+UUID().uuidString)
            try FileManager.default.moveItem(at:dir,to:trash);try FileManager.default.removeItem(at:trash)
            refresh();status?.stringValue="独立运行环境已移除，模型和文稿保留。"
        }catch{status?.stringValue="未能完成运行环境移除，请检查权限。"}
    }

    @objc private func discardKimiResume(){
        guard task==nil,supported,selected == .kimilinear,hasKimiResume(),python() != nil else{return}
        guard confirm("清除 Kimi 未完成的下载？","仅清除当前固定版本的下载暂存，不删除已安装模型、其他模型或任何文稿；此操作不可撤销。","清除下载暂存") else{return}
        start(backend:.kimilinear,verifyOnly:false,allowRuntimeDownload:false,discard:true)
    }
    private func start(backend:LocalAIBackend,verifyOnly:Bool,allowRuntimeDownload:Bool,source:URL?=nil,discard:Bool=false) {
        guard let id=backend.modelID,let resources else{return}
        let token=UUID();epoch=token;lastError=nil;modelCards.forEach{$0.isEnabled=false};install?.isEnabled=false;importButton?.isEnabled=false;verify?.isEnabled=false;remove?.isEnabled=false;cleanRuntime?.isEnabled=false;discardResume?.isEnabled=false
        close?.title="取消任务";progress?.doubleValue=0
        let handler:@Sendable(ModelInstallEvent)->Void = { [weak self] event in
            Task{@MainActor [weak self] in
                guard let self,self.epoch==token else{return}
                self.display(event)
            }
        }
        task=Task{[weak self] in
            guard let self else{return}
            // If the sheet was closed externally, retain the slot until cleanup.
            defer {if self.epoch == nil {self.task=nil}}
            do{
                try Task.checkCancellation()
                guard let executable=try await Self.resolveRuntime(current:self.python(),allowRuntimeDownload:allowRuntimeDownload,prepare:{
                    try await self.prepareRuntime(resources:resources,token:token,events:handler)
                }) else{
                    self.lastError="本地运行环境已不可用，未联网。请确认运行环境后重试。"
                    throw ModelInstallFailure.unavailable
                }
                try Task.checkCancellation()
                let command=discard ? "discard-kimi-resume" : (verifyOnly ? "verify-model":(source==nil ? "install-model":"import-model"))
                var arguments=["-I","-B",resources.appendingPathComponent("model_manager.py").path,command]
                if !discard {arguments+=["--model",id]}
                let staging=(verifyOnly || discard) ? nil:self.home.appendingPathComponent(".letter-qwen-model-session-"+UUID().uuidString,isDirectory:true)
                if let staging {
                    try FileManager.default.createDirectory(at:staging,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
                    arguments+=["--staging",staging.path]
                }
                defer {if let staging {try? FileManager.default.removeItem(at:staging)}}
                if let source {arguments+=["--source",source.path]}
                if verifyOnly || source != nil || discard {
                    _ = try await ModelInstallProcess.run(QwenConfiguration.sandbox,
                        args:["-p",QwenConfiguration.sandboxProfile,executable.path]+arguments,
                        home:self.home,events:handler)
                }else{
                    _ = try await ModelInstallProcess.run(executable,args:arguments,home:self.home,events:handler)
                }
                guard self.epoch==token else{return}
                self.task=nil;self.epoch=nil;self.refresh();self.progress?.doubleValue=100
                self.status?.stringValue=discard ? "已清除Kimi未完成下载；其他模型和文稿保留。" : (verifyOnly ? "所选模型完整性校验通过。":"安装完成，模型完整性校验通过；可在本地 AI 审阅中选择。")
            }catch{
                guard self.epoch==token else{return}
                let cancelled=Task.isCancelled
                self.task=nil;self.epoch=nil;self.refresh()
                self.status?.stringValue=cancelled ? (backend == .kimilinear && !verifyOnly && source == nil && !discard ? "任务已取消；未完成模型未发布，已完成的分段将保留供下次确认续传。" : "任务已取消；未完成文件未发布。"):(self.lastError ?? "任务未完成。请检查网络、磁盘空间、模型完整性或运行环境，现有文稿及模型未覆盖。")
            }
        }
    }

    private func display(_ event:ModelInstallEvent){
        if let done=event.done,let total=event.total,total>0,done>=0,done<=total{
            progress?.doubleValue=Double(done)/Double(total)*100
        }
        switch event.phase{
        case "download":status?.stringValue="正在下载并校验所选模型…"
        case "import":status?.stringValue="正在导入并校验本地模型…"
        case "verify":status?.stringValue="正在逐文件核对模型哈希…"
        case "dependencies":status?.stringValue="正在安装固定版本的 MLX 运行依赖…"
        case "verify_runtime":status?.stringValue="正在检查独立 Python/MLX 运行环境…"
        case "error":
            let messages=["model_digest_mismatch":"模型文件哈希不符，不会安装或覆盖。",
                          "model_size_mismatch":"模型文件大小不符，不会安装或覆盖。",
                          "insufficient_disk":"磁盘可用空间不足，未安装模型。",
                          "dependency_install_failed":"固定依赖下载安装未通过，请检查网络后重试。",
                          "dependency_check_failed":"运行依赖校验不通过，未发布环境。",
                          "destination_exists":"模型目录已存在，不会覆盖，请先确认删除。",
                          "local_asset_or_network_error":"网络或本地文件读取失败；未安装未验证文件。",
                          "download_paused":"网络异常，已暂停。已完成分段保留；再次确认下载可续传。",
                          "download_already_active":"已有同版本下载或清除任务在运行，未启动重复任务。",
                          "invalid_segment_range":"下载服务器未返回精确字节范围，未发布模型。",
                          "invalid_resume_state":"暂存结构或清单异常；未发布模型。请明确清除暂存后重试。",
                          "resume_digest_mismatch":"暂存分段哈希不符；未发布模型。请明确清除暂存后重试。"]
            let message=messages[event.code ?? ""] ?? "安装或校验未通过，未发布未验证文件。"
            lastError=message
            status?.stringValue=message
        default:break
        }
    }

    private func prepareRuntime(resources:URL,token:UUID,events:@escaping @Sendable(ModelInstallEvent)->Void) async throws->URL {
        guard let spec=QwenRuntimeSpec.load(resources) else{throw ModelInstallFailure.integrity}
        let fm=FileManager.default
        let final=home.appendingPathComponent(spec.directory,isDirectory:true)
        guard !fm.fileExists(atPath:final.path), (try? final.resourceValues(forKeys:[.isSymbolicLinkKey]).isSymbolicLink) != true else{throw ModelInstallFailure.exists}
        let space=try fm.attributesOfFileSystem(forPath:home.path)[.systemFreeSize] as? NSNumber
        guard (space?.int64Value ?? 0)>2*1024*1024*1024 else{throw ModelInstallFailure.disk}
        let stage=home.appendingPathComponent(".letter-qwen-runtime-install-"+UUID().uuidString,isDirectory:true)
        try fm.createDirectory(at:stage,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        defer{try? fm.removeItem(at:stage)}
        let archive=stage.appendingPathComponent("python.tar.gz")
        let extract=stage.appendingPathComponent("runtime",isDirectory:true)
        try fm.createDirectory(at:extract,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        status?.stringValue="正在下载独立 Python 运行时（约23 MB）…"
        let watcher=Task{[weak self] in
            while !Task.isCancelled{
                if self?.epoch==token,let bytes=(try? fm.attributesOfItem(atPath:archive.path)[.size]) as? NSNumber{
                    self?.progress?.doubleValue=min(100,Double(bytes.int64Value)/Double(spec.size)*100)
                }
                try? await Task.sleep(nanoseconds:300_000_000)
            }
        }
        defer{watcher.cancel()}
        _ = try await ModelInstallProcess.run(URL(fileURLWithPath:"/usr/bin/curl"),args:["-q","--fail","--silent","--location","--max-redirs","5","--proto","=https","--proto-redir","=https","--no-netrc","--connect-timeout","30","--max-time","600","--max-filesize",String(spec.size),"--output",archive.path,spec.url],home:home)
        watcher.cancel()
        let bytes=try Data(contentsOf:archive,options:.mappedIfSafe)
        guard bytes.count==Int(spec.size),QwenRuntimeSpec.digest(bytes)==spec.sha256 else{throw ModelInstallFailure.integrity}
        // Archive digest is pinned and was independently reviewed: only
        // python/ regular files/directories/relative contained symlinks.
        let listing=try await ModelInstallProcess.run(URL(fileURLWithPath:"/usr/bin/tar"),args:["-tzf",archive.path],home:home)
        guard let list=String(data:listing,encoding:.utf8) else{throw ModelInstallFailure.integrity}
        guard !list.isEmpty,list.split(separator:"\n").allSatisfy({$0.hasPrefix("python/") && !$0.split(separator:"/").contains("..")}) else{throw ModelInstallFailure.unsafe}
        status?.stringValue="正在解包已验证的独立运行时…"
        _ = try await ModelInstallProcess.run(URL(fileURLWithPath:"/usr/bin/tar"),args:["-xzf",archive.path,"-C",extract.path],home:home)
        let python=extract.appendingPathComponent("python/bin/python3.12")
        guard fm.isExecutableFile(atPath:python.path),python.standardizedFileURL.path==python.resolvingSymlinksInPath().path else{throw ModelInstallFailure.integrity}
        _ = try await ModelInstallProcess.run(python,args:["-I","-B",resources.appendingPathComponent("model_manager.py").path,"prepare-runtime"],home:home,events:events)
        try Task.checkCancellation()
        guard spec.validatedPython(root:extract,resources:resources) != nil else{throw ModelInstallFailure.integrity}
        guard !fm.fileExists(atPath:final.path) else{throw ModelInstallFailure.exists}
        try fm.moveItem(at:extract,to:final)
        guard let ready=spec.portablePython(home:home,resources:resources) else{
            try? fm.removeItem(at:final)
            throw ModelInstallFailure.integrity
        }
        progress?.doubleValue=0
        return ready
    }

    @objc private func closeOrCancel(){
        if let task {status?.stringValue="正在取消任务；Kimi已完成分段将保留，其他临时内容将清理…";task.cancel();close?.isEnabled=false
            Task{[weak self] in await task.value;self?.close?.isEnabled=true}
            return
        }
        if let panel,let owner{owner.endSheet(panel)}
    }
}
