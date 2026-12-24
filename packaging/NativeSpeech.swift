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
    case invalid, unavailable, locale, asset, outputTooLong
    var explanation: String {
        switch self {
        case .invalid: return "请选择本机已下载的普通音频文件（最多30分钟、200MiB、单/双声道、8–96kHz）。"
        case .unavailable: return "当前设备或系统不支持本地录音转文字。"
        case .locale: return "当前设备不支持所选语种。"
        case .asset: return "该语种的本地系统语音模型尚未就绪。请先通过系统支持的方式准备语言模型，再重新尝试。本助手不会自行下载。"
        case .outputTooLong: return "识别文字超过实验版上限，请将录音分段。"
        }
    }
}

#if compiler(>=6.2) && canImport(Speech)
@available(macOS 26.0, *)
enum NativeSpeechEngine {
    // SpeechTranscriber is an on-device engine. No SFSpeechRecognizer,
    // asset installation requests, capture APIs or server fallback.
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
    private var session: SpeechSheet?
    func open(for parent: NSWindow) {
        guard parent.attachedSheet == nil, session == nil else { return }
#if compiler(>=6.2) && canImport(Speech)
        if #available(macOS 26.0, *), SpeechTranscriber.isAvailable {
            let next = SpeechSheet(run:NativeSpeechEngine.transcribe)
            session=next
            next.present(for:parent) { [weak self] in self?.session=nil }
            return
        }
#endif
        let alert=NSAlert()
        alert.messageText="本地录音转文字不可用"
        alert.informativeText="需要 macOS 26 或更新版本、系统支持的硬件和已经安装的语音模型。本助手不会改用云端识别。"
        alert.beginSheetModal(for:parent,completionHandler:nil)
    }
}

// A small native sheet with injectable recognition for testing UI semantics.
// Text is never handed to WebKit or persisted; copying requires its own click.
@MainActor
final class SpeechSheet: NSObject {
    typealias Run = (URL,String) async throws -> String
    private let run: Run
    private let panel=NSPanel(contentRect:NSRect(x:0,y:0,width:620,height:470),styleMask:[.titled],backing:.buffered,defer:false)
    private let chooser=NSButton(title:"选择本机录音…",target:nil,action:nil)
    private let filename=NSTextField(labelWithString:"尚未选择文件")
    private let language=NSPopUpButton(frame:.zero,pullsDown:false)
    private let status=NSTextField(wrappingLabelWithString:"只使用已安装的本地语音模型；不会上传录音或自动下载模型。")
    private let progress=NSProgressIndicator()
    private let transcript=NSTextView()
    private let startButton=NSButton(title:"开始识别",target:nil,action:nil)
    private let cancelButton=NSButton(title:"取消识别",target:nil,action:nil)
    private let copyButton=NSButton(title:"复制文字",target:nil,action:nil)
    private let closeButton=NSButton(title:"关闭",target:nil,action:nil)
    private var file: URL?
    private var task: Task<Void,Never>?
    private weak var parent: NSWindow?
    private var done: (() -> Void)?
    init(run: @escaping Run) {
        self.run=run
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
        let controls=NSStackView(views:[chooser,language]);controls.spacing=12
        let scroll=NSScrollView();scroll.hasVerticalScroller=true;scroll.borderType = .bezelBorder
        transcript.isEditable=false;transcript.isRichText=false;transcript.isSelectable=true
        transcript.font=NSFont.systemFont(ofSize:14)
        transcript.autoresizingMask = [.width];transcript.isVerticallyResizable=true
        transcript.textContainer?.widthTracksTextView=true
        scroll.documentView=transcript
        progress.style = .spinning;progress.controlSize = .small;progress.isDisplayedWhenStopped=false
        let options=NSStackView(views:[startButton,cancelButton,progress,copyButton,closeButton]);options.spacing=10
        for view in [hint,controls,filename,status,scroll,options] { root.addArrangedSubview(view) }
        panel.contentView=root
        NSLayoutConstraint.activate([
            hint.widthAnchor.constraint(equalTo:root.widthAnchor,constant:-40),
            filename.widthAnchor.constraint(equalTo:root.widthAnchor,constant:-40),
            status.widthAnchor.constraint(equalTo:root.widthAnchor,constant:-40),
            scroll.widthAnchor.constraint(equalTo:root.widthAnchor,constant:-40),
            scroll.heightAnchor.constraint(greaterThanOrEqualToConstant:200)
        ])
        configure(chooser,#selector(choose));configure(startButton,#selector(start))
        configure(cancelButton,#selector(cancel));configure(copyButton,#selector(copyText))
        configure(closeButton,#selector(close))
        update()
    }
    private func configure(_ button:NSButton,_ action:Selector) {button.target=self;button.action=action}
    func present(for parent:NSWindow, completion:@escaping () -> Void) {
        self.parent=parent;done=completion
        parent.beginSheet(panel) { [weak self] _ in self?.clear() }
    }
    private func clear() {
        task?.cancel();file=nil;filename.stringValue="";transcript.string="";status.stringValue=""
        let callback=done;done=nil;callback?()
    }
    private func update() {
        let busy=task != nil
        chooser.isEnabled = !busy;language.isEnabled = !busy
        startButton.isEnabled = !busy && file != nil
        cancelButton.isEnabled=busy;closeButton.isEnabled = !busy
        copyButton.isEnabled = !busy && !transcript.string.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty
        if busy { progress.startAnimation(nil) } else { progress.stopAnimation(nil) }
    }
    @objc private func choose() {
        guard task==nil else { return }
        let selection=NSOpenPanel()
        selection.allowedContentTypes=SpeechFileLimits.extensions.sorted().compactMap{UTType(filenameExtension:$0)}
        selection.allowsMultipleSelection=false;selection.canChooseDirectories=false;selection.canChooseFiles=true
        selection.message="选择已存于本机的录音；不会启动麦克风。"
        guard selection.runModal() == .OK,let url=selection.url else { return }
        select(url)
    }
    private func select(_ url:URL) {
        file=url;filename.stringValue=url.lastPathComponent;transcript.string=""
        status.stringValue="已选择文件。点击开始识别后，才会读取录音。"
        update()
    }
    @objc private func start() {
        guard task==nil,let file else { return }
        transcript.string="";status.stringValue="正在本机核对模型、读取并识别录音…"
        let locale=language.indexOfSelectedItem==1 ? "en-US" : "zh-CN"
        task=Task { [weak self] in
            guard let self else { return }
            do {
                let text=try await run(file,locale)
                try Task.checkCancellation()
                transcript.string=text
                status.stringValue=text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty ?
                    "未识别到可用文字，请核对录音及语言。" : "识别完成。请核对后自行复制或粘贴到文稿。"
            } catch {
                transcript.string=""
                status.stringValue=Task.isCancelled ? "已取消识别，未保留文字。" :
                    ((error as? LocalSpeechError)?.explanation ?? "无法读取或识别该音频；请核对本机文件及模型。")
            }
            task=nil;update()
        }
        update()
    }
    @objc private func cancel() {
        guard let task,!task.isCancelled else { return }
        status.stringValue="正在取消…";task.cancel();cancelButton.isEnabled=false
    }
    @objc private func copyText() {
        guard task==nil,!transcript.string.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else { return }
        let board=NSPasteboard.general;board.clearContents()
        if board.setString(transcript.string,forType:.string) {
            status.stringValue="已复制到系统剪贴板，请注意敏感内容及系统剪贴板同步设置。"
        }
    }
    @objc private func close() {
        guard task==nil else { return }
        parent?.endSheet(panel);panel.orderOut(nil)
    }
#if LETTER_TEST_FIXTURES
    // Only synthetic UI inputs are injected in a test executable.
    func fixtureSelect(_ url:URL){select(url)}
    func fixtureStart(){start()}
    func fixtureCancel(){cancel()}
    var fixtureText:String { transcript.string }
    var fixtureStatus:String { status.stringValue }
    var fixtureBusy:Bool { task != nil }
    var fixtureCopyEnabled:Bool { copyButton.isEnabled }
#endif
}
