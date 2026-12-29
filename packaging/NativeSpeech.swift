import AppKit
import Foundation
import UniformTypeIdentifiers
import AVFoundation
#if compiler(>=6.2) && canImport(Speech)
import Speech
#endif

// Deliberately independent of the web editor, drafts, archive, networking,
// logging, and microphone. A local, explicitly selected audio file only.
enum SpeechFileLimits {
    static let maximumBytes = 200 * 1024 * 1024
    static let maximumSeconds: Double = 30 * 60
    static let extensions: Set<String> = ["wav","aif","aiff","m4a","mp3","caf"]
    static func accepted(bytes: Int, frames: Int64, rate: Double, channels: UInt32) -> Bool {
        bytes > 0 && bytes <= maximumBytes && frames > 0 && rate.isFinite &&
        rate >= 8000 && rate <= 96000 && (1...2).contains(channels) &&
        Double(frames) / rate <= maximumSeconds
    }
    static func inspect(_ url: URL) throws -> AVAudioFile {
        guard url.isFileURL, extensions.contains(url.pathExtension.lowercased()) else { throw LocalSpeechError.invalid }
        let values = try url.resourceValues(forKeys: [.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey,.volumeIsLocalKey,.isUbiquitousItemKey])
        guard values.isRegularFile == true, values.isSymbolicLink == false,
              values.volumeIsLocal == true, values.isUbiquitousItem != true,
              let size = values.fileSize, size > 0, size <= maximumBytes else { throw LocalSpeechError.invalid }
        let file = try AVAudioFile(forReading: url)
        guard accepted(bytes:size,frames:file.length,rate:file.processingFormat.sampleRate,channels:file.processingFormat.channelCount)
        else { throw LocalSpeechError.invalid }
        return file
    }
}
enum LocalSpeechError: Error {
    case invalid, unavailable, locale, asset, assetPreparation, outputTooLong
    var explanation: String {
        switch self {
        case .invalid: return "请选择本机已下载的普通音频文件（最多30分钟、200MiB、单/双声道、8–96kHz）。"
        case .unavailable: return "当前设备或系统不支持本地录音转文字。"
        case .locale: return "当前设备不支持所选语种。"
        case .asset: return "该语种的本地系统语音模型尚未就绪。可点击「启用本机语音模型…」确认准备，或刷新模型状态。"
        case .assetPreparation: return "本机语音模型尚未准备完成。系统可能继续已授权的下载；请刷新状态或稍后重试。不会改用云端识别。"
        case .outputTooLong: return "识别文字超过实验版上限，请将录音分段。"
        }
    }
}

enum SpeechAssetState:Equatable,Sendable {
    case ready,needsPreparation,downloading,unavailable,unsupported
}
enum SpeechAssetProgress:Sendable {
    case checking,requesting,downloading(Double?),verifying
}

#if compiler(>=6.2) && canImport(Speech)
@available(macOS 26.0, *)
enum NativeSpeechEngine {
    // Read-only status checks never reserve or initiate an asset download.
    @MainActor static func assetReadiness(_ language:String)async->SpeechAssetState{
        guard SpeechTranscriber.isAvailable else{return .unavailable}
        guard ["zh-CN","en-US"].contains(language),
              let locale=await SpeechTranscriber.supportedLocale(equivalentTo:Locale(identifier:language))
        else{return .unsupported}
        let module=SpeechTranscriber(locale:locale,transcriptionOptions:[],reportingOptions:[],attributeOptions:[])
        let installed=await SpeechTranscriber.installedLocales
        let status=await AssetInventory.status(forModules:[module])
        if status == .installed && installed.contains(where:{$0.identifier(.bcp47)==locale.identifier(.bcp47)}) {return .ready}
        if status == .unsupported{return .unsupported}
        if status == .downloading{return .downloading}
        return .needsPreparation
    }

    // Called ONLY from the confirmed explicit enable button. The official
    // request can reserve the chosen locale for this app even when another
    // app downloaded it already. It never receives an audio file.
    @MainActor static func prepare(_ language:String,report:@escaping @MainActor (SpeechAssetProgress)->Void)async throws{
        try Task.checkCancellation()
        report(.checking)
        guard SpeechTranscriber.isAvailable else{throw LocalSpeechError.unavailable}
        guard ["zh-CN","en-US"].contains(language),
              let locale=await SpeechTranscriber.supportedLocale(equivalentTo:Locale(identifier:language))
        else{throw LocalSpeechError.locale}
        let module=SpeechTranscriber(locale:locale,transcriptionOptions:[],reportingOptions:[],attributeOptions:[])
        let status=await AssetInventory.status(forModules:[module])
        if status == .unsupported{throw LocalSpeechError.locale}
        try Task.checkCancellation()
        if status != .installed {
            report(.requesting)
            do{
                if let request=try await AssetInventory.assetInstallationRequest(supporting:[module]){
                    try Task.checkCancellation()
                    if await AssetInventory.status(forModules:[module]) != .installed {
                        try Task.checkCancellation()
                        let monitor=Task { @MainActor in
                            while !Task.isCancelled {
                                let p=request.progress
                                let fraction=p.fractionCompleted
                                report(.downloading(!p.isIndeterminate && p.totalUnitCount>0 && fraction.isFinite ?
                                    min(1,max(0,fraction)):nil))
                                do{try await Task.sleep(nanoseconds:250_000_000)}catch{return}
                            }
                        }
                        // Cancelling this waiter stops UI observation, not a
                        // promised cancellation of Apple's system asset work.
                        defer{monitor.cancel()}
                        try await withTaskCancellationHandler(operation:{
                            try await request.downloadAndInstall()
                        },onCancel:{monitor.cancel()})
                    }
                }
            }catch{
                try Task.checkCancellation()
                throw LocalSpeechError.assetPreparation
            }
        }
        try Task.checkCancellation()
        report(.verifying)
        guard await assetReadiness(language) == .ready else{throw LocalSpeechError.assetPreparation}
        try Task.checkCancellation()
    }

    // SpeechTranscriber is an on-device engine. No SFSpeechRecognizer,
    // capture APIs or server fallback. Asset preparation is a separate
    // user-confirmed operation, never initiated by transcription.
    static func transcribe(_ url: URL, language: String) async throws -> String {
        guard SpeechTranscriber.isAvailable else { throw LocalSpeechError.unavailable }
        guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: Locale(identifier:language))
        else { throw LocalSpeechError.locale }
        let module = SpeechTranscriber(locale:locale,transcriptionOptions:[],reportingOptions:[],attributeOptions:[])
        let installed = await SpeechTranscriber.installedLocales
        guard installed.contains(where:{$0.identifier(.bcp47) == locale.identifier(.bcp47)}),
              await AssetInventory.status(forModules:[module]) == .installed else { throw LocalSpeechError.asset }
        try Task.checkCancellation()
        let file = try SpeechFileLimits.inspect(url)
        let analyzer = SpeechAnalyzer(modules:[module])
        return try await withTaskCancellationHandler(operation: {
            async let text = collect(module)
            do {
                try Task.checkCancellation()
                guard let end = try await analyzer.analyzeSequence(from:file) else { throw LocalSpeechError.invalid }
                try await analyzer.finalizeAndFinish(through:end)
                let result = try await text
                try Task.checkCancellation()
                return result
            } catch {
                await analyzer.cancelAndFinishNow()
                throw error
            }
        }, onCancel: {
            Task { await analyzer.cancelAndFinishNow() }
        })
    }
    private static func collect(_ module: SpeechTranscriber) async throws -> String {
        var result = ""
        for try await segment in module.results {
            try Task.checkCancellation()
            guard segment.isFinal else { continue }
            let text = String(segment.text.characters)
            guard result.utf8.count + text.utf8.count <= 1_000_000 else { throw LocalSpeechError.outputTooLong }
            result += text
        }
        return result
    }
}
#endif

@MainActor
final class NativeSpeechTool: NSObject {
    var diagnostic: ((StaticString)->Void)?
    var assetDiagnostic: ((StaticString)->Void)?
    private var session: SpeechSheet?
    func open(for parent: NSWindow) {
        guard parent.attachedSheet == nil, session == nil else { return }
#if compiler(>=6.2) && canImport(Speech)
        if #available(macOS 26.0, *), SpeechTranscriber.isAvailable {
            let next = SpeechSheet(run:NativeSpeechEngine.transcribe,
                checkAssets:NativeSpeechEngine.assetReadiness,prepareAssets:NativeSpeechEngine.prepare)
            session=next
            next.diagnostic=diagnostic
            next.assetDiagnostic=assetDiagnostic
            next.present(for:parent) { [weak self] in self?.session=nil }
            return
        }
#endif
        let alert=NSAlert()
        diagnostic?("start");diagnostic?("unavailable")
        alert.messageText="本地录音转文字不可用"
        alert.informativeText="需要 macOS 26 或更新版本和系统支持的硬件。可用时再由您确认启用本机语音模型；本助手不会改用云端识别。"
        alert.beginSheetModal(for:parent,completionHandler:nil)
    }
}

// A small native sheet with injectable recognition for testing UI semantics.
// Text is never handed to WebKit or persisted; copying requires its own click.
@MainActor
final class SpeechSheet: NSObject {
    var diagnostic: ((StaticString)->Void)?
    var assetDiagnostic: ((StaticString)->Void)?
    typealias Run = (URL,String) async throws -> String
    typealias CheckAssets = @MainActor (String) async -> SpeechAssetState
    typealias AssetReporter = @MainActor (SpeechAssetProgress)->Void
    typealias PrepareAssets = @MainActor (String,@escaping AssetReporter) async throws -> Void
    typealias ConfirmAssets = @MainActor (String)->Bool
    private let run: Run
    private let checkAssets:CheckAssets?
    private let prepareAssets:PrepareAssets?
    private let confirmAssets:ConfirmAssets
    private let panel=NSPanel(contentRect:NSRect(x:0,y:0,width:660,height:560),styleMask:[.titled],backing:.buffered,defer:false)
    private let chooser=NSButton(title:"选择本机录音…",target:nil,action:nil)
    private let filename=NSTextField(labelWithString:"尚未选择文件")
    private let language=NSPopUpButton(frame:.zero,pullsDown:false)
    private let assetLabel=NSTextField(wrappingLabelWithString:"仅检查所选语种的本机模型状态。")
    private let enableButton=NSButton(title:"启用本机语音模型…",target:nil,action:nil)
    private let refreshButton=NSButton(title:"刷新模型状态",target:nil,action:nil)
    private let status=NSTextField(wrappingLabelWithString:"仅使用本地语音模型；不会上传录音或自动下载模型。")
    private let progress=NSProgressIndicator()
    private let transcript=NSTextView()
    private let startButton=NSButton(title:"开始识别",target:nil,action:nil)
    private let cancelButton=NSButton(title:"取消识别",target:nil,action:nil)
    private let copyButton=NSButton(title:"复制文字",target:nil,action:nil)
    private let closeButton=NSButton(title:"关闭",target:nil,action:nil)
    private var file: URL?
    private var task: Task<Void,Never>?
    private var assetTask:Task<Void,Never>?
    private var checkTask:Task<Void,Never>?
    private var assetTicket=UUID(),checkTicket=UUID()
    private var assetState:SpeechAssetState?
    private weak var parent: NSWindow?
    private var done: (() -> Void)?
    init(run:@escaping Run,checkAssets:CheckAssets?=nil,prepareAssets:PrepareAssets?=nil,confirmAssets:ConfirmAssets?=nil){
        self.run=run;self.checkAssets=checkAssets;self.prepareAssets=prepareAssets
        self.confirmAssets=confirmAssets ?? Self.confirmEnable
        super.init()
        panel.title="本地录音转文字"
        panel.isReleasedWhenClosed=false
        let root=NSStackView()
        root.orientation = .vertical;root.alignment = .leading;root.spacing=10
        root.edgeInsets=NSEdgeInsets(top:18,left:20,bottom:18,right:20)
        let hint=NSTextField(wrappingLabelWithString:"录音请确认有权处理。识别结果仅供整理参考，复制前请检查人名、数字、日期和关键事项。")
        hint.textColor = .secondaryLabelColor
        filename.lineBreakMode = .byTruncatingMiddle
        language.addItems(withTitles:["普通话（中国大陆）","英语（美国）"])
        language.setAccessibilityLabel("识别语言")
        language.target=self;language.action=#selector(languageChanged)
        let controls=NSStackView(views:[chooser,language]);controls.spacing=12
        assetLabel.textColor = .secondaryLabelColor
        let assetControls=NSStackView(views:[enableButton,refreshButton]);assetControls.spacing=10
        assetLabel.isHidden=checkAssets==nil;assetControls.isHidden=checkAssets==nil
        let scroll=NSScrollView();scroll.hasVerticalScroller=true;scroll.borderType = .bezelBorder
        transcript.isEditable=false;transcript.isRichText=false;transcript.isSelectable=true
        transcript.font=NSFont.systemFont(ofSize:14)
        transcript.autoresizingMask = [.width];transcript.isVerticallyResizable=true
        transcript.textContainer?.widthTracksTextView=true
        scroll.documentView=transcript
        progress.style = .spinning;progress.controlSize = .small;progress.isDisplayedWhenStopped=false
        let options=NSStackView(views:[startButton,cancelButton,progress,copyButton,closeButton]);options.spacing=10
        for view in [hint,controls,filename,assetLabel,assetControls,status,scroll,options] { root.addArrangedSubview(view) }
        panel.contentView=root
        NSLayoutConstraint.activate([
            hint.widthAnchor.constraint(equalTo:root.widthAnchor,constant:-40),
            filename.widthAnchor.constraint(equalTo:root.widthAnchor,constant:-40),
            assetLabel.widthAnchor.constraint(equalTo:root.widthAnchor,constant:-40),
            status.widthAnchor.constraint(equalTo:root.widthAnchor,constant:-40),
            scroll.widthAnchor.constraint(equalTo:root.widthAnchor,constant:-40),
            scroll.heightAnchor.constraint(greaterThanOrEqualToConstant:200)
        ])
        configure(chooser,#selector(choose));configure(startButton,#selector(start))
        configure(enableButton,#selector(enableAsset));configure(refreshButton,#selector(refreshButtonPressed))
        configure(cancelButton,#selector(cancel));configure(copyButton,#selector(copyText))
        configure(closeButton,#selector(close))
        update()
    }
    private func configure(_ button:NSButton,_ action:Selector) {button.target=self;button.action=action}
    func present(for parent:NSWindow, completion:@escaping () -> Void) {
        self.parent=parent;done=completion
        parent.beginSheet(panel) { [weak self] _ in self?.clear() }
        refreshAssets()
    }
    private func clear() {
        if task != nil {diagnostic?("cancel")}
        if assetTask != nil {assetDiagnostic?("cancel")}
        diagnostic=nil;assetDiagnostic=nil
        task?.cancel();assetTask?.cancel();checkTask?.cancel();assetTicket=UUID();checkTicket=UUID()
        assetTask=nil;checkTask=nil;assetState=nil
        file=nil;filename.stringValue="";transcript.string="";status.stringValue=""
        let callback=done;done=nil;callback?()
    }
    private func update() {
        let busy=task != nil || assetTask != nil
        chooser.isEnabled = !busy;language.isEnabled = !busy
        startButton.isEnabled = !busy && file != nil && (checkAssets==nil || assetState == .ready)
        enableButton.isEnabled = !busy && prepareAssets != nil && (assetState == .needsPreparation || assetState == .downloading)
        refreshButton.isEnabled = !busy && checkAssets != nil && checkTask==nil
        cancelButton.title=assetTask != nil ? "停止等待模型":"取消识别"
        cancelButton.isEnabled=busy;closeButton.isEnabled = !busy
        copyButton.isEnabled = !busy && !transcript.string.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty
        if busy { progress.startAnimation(nil) } else { progress.stopAnimation(nil) }
    }
    private var selectedLanguage:String{language.indexOfSelectedItem==1 ? "en-US":"zh-CN"}
    private static func confirmEnable(_ language:String)->Bool{
        let alert=NSAlert()
        alert.messageText=language=="en-US" ? "启用英语本机语音模型？":"启用普通话本机语音模型？"
        alert.informativeText="将向 Apple 请求所选语种的本机模型（可能仅需为本应用保留已下载资源，也可能需要联网下载）。不会读取录音、上传音频或打开麦克风。取消只停止本应用等待，系统可能继续已授权的下载。"
        alert.addButton(withTitle:"启用");alert.addButton(withTitle:"暂不")
        return alert.runModal() == .alertFirstButtonReturn
    }
    private func showAssetState(_ state:SpeechAssetState){
        assetState=state
        switch state {
        case .ready:assetLabel.stringValue="所选语种的本机模型已就绪。"
        case .needsPreparation:assetLabel.stringValue="所选语种尚未为本应用准备就绪；确认启用后才请求 Apple 模型。"
        case .downloading:assetLabel.stringValue="Apple 系统正在准备该语种资源。可刷新状态；系统可能继续已授权下载。"
        case .unavailable:assetLabel.stringValue="当前系统或硬件不支持本机语音模型。"
        case .unsupported:assetLabel.stringValue="本机暂不支持该语种的语音模型。"
        }
    }
    private func refreshAssets(){
        guard let checkAssets,task==nil,assetTask==nil else{return}
        checkTask?.cancel();let token=UUID();checkTicket=token
        let locale=selectedLanguage
        assetState=nil;assetLabel.stringValue="正在检查所选语种本机模型状态…"
        checkTask=Task{[weak self] in
            let state=await checkAssets(locale)
            guard let self,self.checkTicket==token,!Task.isCancelled,self.assetTask==nil, self.task==nil else{return}
            self.checkTask=nil;self.showAssetState(state);self.update()
        }
        update()
    }
    @objc private func refreshButtonPressed(){refreshAssets()}
    @objc private func languageChanged(){
        guard task==nil,assetTask==nil else{return}
        transcript.string="";status.stringValue="已选择语种，请先确认本机模型就绪。"
        refreshAssets()
    }
    private func showAssetProgress(_ progress:SpeechAssetProgress){
        switch progress{
        case .checking:assetLabel.stringValue="正在核查已安装资源…"
        case .requesting:assetLabel.stringValue="正在向 Apple 请求所选语种的模型资源…"
        case .downloading(let fraction):
            if let fraction,fraction.isFinite{
                assetLabel.stringValue="Apple 正在准备模型（系统报告进度：\(Int(min(1,max(0,fraction))*100))%）。"
            }else{assetLabel.stringValue="Apple 正在准备模型，系统暂未提供确定进度…"}
        case .verifying:assetLabel.stringValue="正在核对模型是否已为本应用就绪…"
        }
    }
    @objc private func enableAsset(){
        guard let prepareAssets,task==nil,assetTask==nil,
              assetState == .needsPreparation || assetState == .downloading else{return}
        let locale=selectedLanguage
        guard confirmAssets(locale) else{
            assetDiagnostic?("picker")
            status.stringValue="未启用模型；没有请求下载。";return
        }
        checkTask?.cancel();checkTask=nil;checkTicket=UUID()
        let token=UUID();assetTicket=token
        assetDiagnostic?("start")
        assetState=nil;assetLabel.stringValue="正在准备所选语种…"
        status.stringValue="只准备本机模型，不读取任何录音。"
        assetTask=Task{[weak self] in
            let failure:String?
            do{
                try await prepareAssets(locale){[weak self] progress in
                    guard let self,self.assetTicket==token,!Task.isCancelled else{return}
                    self.showAssetProgress(progress)
                }
                try Task.checkCancellation()
                failure=nil
            }catch{
                failure=(error as? LocalSpeechError)?.explanation ?? LocalSpeechError.assetPreparation.explanation
            }
            // Never retain the sheet (or apply a stale result) while the
            // system may continue preparation after the user closes it.
            guard let self,self.assetTicket==token else{return}
            self.assetDiagnostic?(failure==nil ? "ok":"resource")
            if let failure{
                self.showAssetState(.needsPreparation)
                self.status.stringValue=failure
            }else{
                self.showAssetState(.ready)
                self.status.stringValue="本机模型已就绪，可选择录音并开始识别。"
            }
            self.assetTask=nil;self.update()
        }
        update()
    }
    @objc private func choose() {
        guard task==nil,assetTask==nil else { return }
        let selection=NSOpenPanel()
        selection.allowedContentTypes=SpeechFileLimits.extensions.sorted().compactMap{UTType(filenameExtension:$0)}
        selection.allowsMultipleSelection=false;selection.canChooseDirectories=false;selection.canChooseFiles=true
        selection.message="选择已存于本机的录音；不会启动麦克风。"
        guard selection.runModal() == .OK,let url=selection.url else { diagnostic?("picker");return }
        select(url)
    }
    private func select(_ url:URL) {
        file=url;filename.stringValue=url.lastPathComponent;transcript.string=""
        status.stringValue="已选择文件。点击开始识别后，才会读取录音。"
        if checkAssets != nil{refreshAssets()}else{update()}
    }
    @objc private func start() {
        guard task==nil,assetTask==nil,let file,
              checkAssets==nil || assetState == .ready else { return }
        diagnostic?("start")
        transcript.string="";status.stringValue="正在本机核对模型、读取并识别录音…"
        let locale=selectedLanguage
        task=Task { [weak self] in
            guard let self else { return }
            do {
                let text=try await run(file,locale)
                try Task.checkCancellation()
                transcript.string=text
                let empty=text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty
                diagnostic?(empty ? "empty":"ok")
                status.stringValue=empty ?
                    "未识别到可用文字，请核对录音及语言。" : "识别完成。请核对后自行复制或粘贴到文稿。"
            } catch {
                transcript.string=""
                if Task.isCancelled {diagnostic?("cancel")}
                else {
                    switch error as? LocalSpeechError {
                    case .invalid: diagnostic?("read")
                    case .unavailable,.locale: diagnostic?("unavailable")
                    case .asset,.assetPreparation: diagnostic?("resource")
                    case .outputTooLong: diagnostic?("limit")
                    case nil: diagnostic?("recognize")
                    }
                }
                status.stringValue=Task.isCancelled ? "已取消识别，未保留文字。" :
                    ((error as? LocalSpeechError)?.explanation ?? "无法读取或识别该音频；请核对本机文件及模型。")
            }
            task=nil;update()
            if checkAssets != nil{refreshAssets()}
        }
        update()
    }
    @objc private func cancel() {
        if let assetTask{
            // Stop waiting immediately, invalidate stale progress/completion.
            // Apple may continue the expressly authorized asset operation.
            assetDiagnostic?("cancel")
            assetTicket=UUID();assetTask.cancel();self.assetTask=nil
            status.stringValue="已取消本应用等待；系统可能继续已授权的下载。可稍后刷新模型状态。"
            update();refreshAssets();return
        }
        guard let task,!task.isCancelled else { return }
        status.stringValue="正在取消…";task.cancel();cancelButton.isEnabled=false
    }
    @objc private func copyText() {
        guard task==nil,assetTask==nil,!transcript.string.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else { return }
        let board=NSPasteboard.general;board.clearContents()
        if board.setString(transcript.string,forType:.string) {
            status.stringValue="已复制到系统剪贴板，请注意敏感内容及系统剪贴板同步设置。"
        }
    }
    @objc private func close() {
        guard task==nil,assetTask==nil else { return }
        parent?.endSheet(panel);panel.orderOut(nil)
    }
#if LETTER_TEST_FIXTURES
    // Only synthetic UI inputs are injected in a test executable.
    func fixtureSelect(_ url:URL){select(url)}
    func fixtureStart(){start()}
    func fixtureCancel(){cancel()}
    var fixtureText:String { transcript.string }
    var fixtureStatus:String { status.stringValue }
    var fixtureBusy:Bool { task != nil || assetTask != nil }
    var fixtureCopyEnabled:Bool { copyButton.isEnabled }
    func fixtureRefreshAssets(){refreshAssets()}
    func fixtureLanguage(_ index:Int){language.selectItem(at:index);languageChanged()}
    func fixtureEnableAsset(){enableAsset()}
    var fixtureAssetChecking:Bool{checkTask != nil}
    var fixtureAssetLabel:String{assetLabel.stringValue}
    var fixtureAssetState:SpeechAssetState?{assetState}
    var fixtureEnableAssetEnabled:Bool{enableButton.isEnabled}
    var fixtureStartEnabled:Bool{startButton.isEnabled}
#endif
}
