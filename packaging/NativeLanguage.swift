import AppKit
import Foundation
import NaturalLanguage

enum OfficeTextReviewError: Error { case empty, tooLong }
struct OfficeTextReview {
    static let maxUTF16 = 20_000
    static let longSentence = 80 // Editorial hint, not a regulatory standard.
    struct Span {
        let value: String
        let range: NSRange
        let length: Int
    }
    struct TagSample {
        let scheme: NLTagScheme
        let token: String
        let tag: String
    }
    let language: NLLanguage?
    let han: Int
    let latin: Int
    let characters: Int
    let sentences: [Span]
    let words: [Span]
    let repeated: [(String,Int)]
    let schemes: [NLTagScheme]
    let tags: [TagSample]

    static func validate(_ text:String) throws {
        guard text.utf16.prefix(maxUTF16+1).count<=maxUTF16 else { throw OfficeTextReviewError.tooLong }
        guard !text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else { throw OfficeTextReviewError.empty }
    }
    static func analyze(_ text:String) throws -> OfficeTextReview {
        try validate(text)
        let recognizer=NLLanguageRecognizer()
        recognizer.processString(text)
        let candidate=recognizer.dominantLanguage
        let language=candidate?.rawValue=="und" ? nil:candidate
        let all=text.startIndex..<text.endIndex
        func split(_ unit:NLTokenUnit) -> [Span] {
            let tokenizer=NLTokenizer(unit:unit)
            tokenizer.string=text
            if let language { tokenizer.setLanguage(language) }
            var spans=[Span]()
            tokenizer.enumerateTokens(in:all) { range,_ in
                let utf16Range=NSRange(range,in:text)
                guard let safeRange=Range(utf16Range,in:text) else {return true}
                let token=String(text[safeRange])
                if !token.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty {
                    spans.append(Span(value:token,range:utf16Range,length:token.count))
                }
                return true
            }
            return spans
        }
        let sentences=split(.sentence), words=split(.word)
        var frequencies: [String:Int] = [:]
        for span in words {
            let token = span.value
            if token.unicodeScalars.contains(where: { CharacterSet.letters.contains($0) }) {
                frequencies[token, default:0] += 1
            }
        }
        var repeated: [(String,Int)] = []
        for (token,count) in frequencies where count > 1 {
            repeated.append((token,count))
        }
        repeated.sort { left, right in
            if left.1 != right.1 { return left.1 > right.1 }
            return left.0 < right.0
        }
        func scriptCount(_ pattern:String) -> Int {
            guard let regex=try? NSRegularExpression(pattern:pattern) else {return 0}
            return regex.numberOfMatches(in:text,range:NSRange(all,in:text))
        }
        // Only expose returned, device/language-supported tagging schemes we
        // use for review; do not request/install missing assets or claim NER.
        let wanted:[NLTagScheme]=[.lexicalClass,.lemma]
        var schemes=[NLTagScheme](), samples=[TagSample]()
        if let language {
            let supported=NLTagger.availableTagSchemes(for:.word,language:language)
            schemes=wanted.filter{supported.contains($0)}
            if !schemes.isEmpty {
                let tagger=NLTagger(tagSchemes:schemes)
                tagger.string=text
                for scheme in schemes {
                    var count=0
                    tagger.enumerateTags(in:all,unit:.word,scheme:scheme,options:[.omitWhitespace,.omitPunctuation,.omitOther]) { tag,range in
                        if let tag,let safeRange=Range(NSRange(range,in:text),in:text) {
                            samples.append(TagSample(scheme:scheme,token:String(text[safeRange]),tag:tag.rawValue))
                            count += 1
                        }
                        return count < 16
                    }
                }
            }
        }
        return OfficeTextReview(language:language,han:scriptCount("\\p{Han}"),latin:scriptCount("\\p{Latin}"),
          characters:text.count,sentences:sentences,words:words,repeated:Array(repeated.prefix(12)),schemes:schemes,tags:samples)
    }
    func display() -> String {
        let locale=Locale(identifier:"zh_CN")
        let name=language.map{locale.localizedString(forLanguageCode:$0.rawValue) ?? $0.rawValue} ?? "未确定"
        let n=sentences.filter{$0.length>Self.longSentence}.count
        func shortened(_ text:String,_ limit:Int) -> String {
            let one=text.replacingOccurrences(of:"\n",with:" ").replacingOccurrences(of:"\r",with:" ")
            return one.count>limit ? String(one.prefix(limit))+"…":one
        }
        var lines=[
            "【文本概况】",
            "系统推测主要语言：\(name)（短文本或混合文本可能不准）",
            "字符（用户可见字符）：\(characters)；分句：\(sentences.count)；系统分词片段：\(words.count)",
            "汉字脚本：\(han)；拉丁字母脚本：\(latin)",
            han>0 && latin>0 ? "检测到汉字与拉丁字母混合。请按业务需要核对缩写、编号及英文名称；混合本身不是错误。" : "未同时检测到汉字与拉丁字母。",
            "",
            "【分句复核】",
            "超过\(Self.longSentence)个字符的句段：\(n)（普通可读性提示，不是公文规范条文）"
        ]
        for (i,sentence) in sentences.enumerated().sorted(by:{ $0.element.length>$1.element.length }).prefix(8) {
            lines.append("第\(i+1)句 · \(sentence.length)字符：\(shortened(sentence.value,110))")
        }
        lines += ["","【分词片段】",words.prefix(36).map{shortened($0.value,35)}.joined(separator:" / "),
                  "","【重复词片段】","供复核术语是否统一；不是重复错误或关键词推断。"]
        if repeated.isEmpty {lines.append("未发现重复片段。")}
        else {for (token,count) in repeated {lines.append("\(shortened(token,35)) × \(count)")}}
        if !schemes.isEmpty {
            lines += ["","【系统语言标签（局部样例）】","仅列当前设备对推测主要语言报告可用的词类或词元方案；不保证每个片段有标签。"]
            for scheme in schemes {
                let title=scheme == .lexicalClass ? "词类":"词元"
                let found=tags.filter{$0.scheme==scheme}
                lines.append(title+"："+(found.isEmpty ? "未返回标签":found.map{shortened($0.token,24)+" → "+shortened($0.tag,24)}.joined(separator:"；")))
            }
        }
        lines += ["","仅供本机人工复核。不会自动改写原文、判定合规或识别人员身份。"]
        return lines.joined(separator:"\n")
    }
}

@MainActor
final class NativeLanguageTool {
    var diagnostic: ((StaticString)->Void)?
    private var sheet:LanguageReviewSheet?
    func open(for window:NSWindow) {
        guard window.attachedSheet==nil,sheet==nil else {return}
        let next=LanguageReviewSheet()
        next.diagnostic=diagnostic
        sheet=next
        next.present(for:window){[weak self] in self?.sheet=nil}
    }
}

@MainActor
final class LanguageReviewSheet:NSObject,NSTextViewDelegate {
    var diagnostic: ((StaticString)->Void)?
    private let panel=NSPanel(contentRect:NSRect(x:0,y:0,width:680,height:620),styleMask:[.titled],backing:.buffered,defer:false)
    private let input=NSTextView(frame:NSRect(x:0,y:0,width:620,height:180))
    private let output=NSTextView(frame:NSRect(x:0,y:0,width:620,height:250))
    private let status=NSTextField(wrappingLabelWithString:"在此输入或主动粘贴；有选中文字时仅分析选区。不会读取当前文稿。")
    private let pasteButton=NSButton(title:"粘贴文字",target:nil,action:nil)
    private let reviewButton=NSButton(title:"本机分析",target:nil,action:nil)
    private let resetButton=NSButton(title:"清空",target:nil,action:nil)
    private let closeButton=NSButton(title:"关闭",target:nil,action:nil)
    private var task:Task<Void,Never>?
    private weak var parent:NSWindow?
    private var complete:(()->Void)?
    override init() {
        super.init()
        panel.title="本机文字复核";panel.isReleasedWhenClosed=false
        let stack=NSStackView();stack.orientation = .vertical;stack.alignment = .leading;stack.spacing=8
        stack.edgeInsets=NSEdgeInsets(top:18,left:20,bottom:18,right:20)
        let sourceLabel=NSTextField(labelWithString:"待复核文字（最多20,000个 UTF-16 单元）")
        let resultLabel=NSTextField(labelWithString:"本机分析结果（人工复核）")
        let controls=NSStackView(views:[pasteButton,reviewButton,resetButton,closeButton])
        let a=scroll(input,editable:true),b=scroll(output,editable:false)
        for view in [sourceLabel,a,controls,status,resultLabel,b] {stack.addArrangedSubview(view)}
        panel.contentView=stack
        for view in [a,b,status] {view.widthAnchor.constraint(equalTo:stack.widthAnchor,constant:-40).isActive=true}
        a.heightAnchor.constraint(greaterThanOrEqualToConstant:150).isActive=true
        b.heightAnchor.constraint(greaterThanOrEqualToConstant:220).isActive=true
        input.setAccessibilityLabel("待复核文字");output.setAccessibilityLabel("本机分析结果")
        input.delegate=self
        configure(pasteButton,#selector(pasteText));configure(reviewButton,#selector(analyze))
        configure(resetButton,#selector(reset));configure(closeButton,#selector(close))
    }
    private func scroll(_ text:NSTextView,editable:Bool)->NSScrollView {
        let scroll=NSScrollView();scroll.hasVerticalScroller=true;scroll.borderType = .bezelBorder
        text.isEditable=editable;text.isRichText=false;text.isSelectable=true
        text.isContinuousSpellCheckingEnabled=false;text.isAutomaticSpellingCorrectionEnabled=false
        text.isGrammarCheckingEnabled=false;text.isAutomaticQuoteSubstitutionEnabled=false
#if compiler(>=6.0)
        if #available(macOS 15.2, *) {text.writingToolsBehavior = .none}
#endif
        text.isAutomaticDashSubstitutionEnabled=false;text.isAutomaticTextReplacementEnabled=false
        text.font=NSFont.systemFont(ofSize:14);text.isVerticallyResizable=true
        text.autoresizingMask=[.width];text.textContainer?.widthTracksTextView=true
        scroll.documentView=text;return scroll
    }
    func textView(_ textView:NSTextView,shouldChangeTextIn affectedCharRange:NSRange,replacementString:String?) -> Bool {
        guard textView === input,let replacementString else {return true}
        guard affectedCharRange.location<=textView.string.utf16.count,
              affectedCharRange.length<=textView.string.utf16.count-affectedCharRange.location,
              replacementString.utf16.prefix(OfficeTextReview.maxUTF16+1).count<=OfficeTextReview.maxUTF16,
              textView.string.utf16.count-affectedCharRange.length+replacementString.utf16.count<=OfficeTextReview.maxUTF16
        else {status.stringValue="输入超过长度限制，请分段复核。";return false}
        return true
    }
    private func configure(_ button:NSButton,_ action:Selector) {button.target=self;button.action=action}
    func present(for parent:NSWindow, completion:@escaping ()->Void) {
        self.parent=parent;complete=completion
        parent.beginSheet(panel){[weak self] _ in self?.finished()}
    }
    private func finished() {
        if task != nil {diagnostic?("cancel")}
        diagnostic=nil
        task?.cancel();input.string="";output.string="";status.stringValue=""
        let callback=complete;complete=nil;callback?()
    }
    private func update() {
        let busy=task != nil
        input.isEditable = !busy
        for button in [pasteButton,reviewButton,resetButton,closeButton] {button.isEnabled = !busy}
    }
    @objc private func pasteText() {
        guard task==nil else {return}
        guard let text=NSPasteboard.general.string(forType:.string) else {
            status.stringValue="剪贴板没有纯文本。";return
        }
        do {
            try OfficeTextReview.validate(text)
            input.string=text;output.string=""
            status.stringValue="已粘贴。确认文字后点击本机分析。"
        } catch {status.stringValue="剪贴板为空或超过长度限制。"}
    }
    @objc private func analyze() {
        guard task==nil else {return}
        diagnostic?("start")
        let whole=input.string
        let selected=input.selectedRange()
        guard selected.length==0 || Range(selected,in:whole) != nil else {
            diagnostic?("invalid")
            output.string="";status.stringValue="请重新选择完整文字。";return
        }
        let value=Range(selected,in:whole).map{selected.length>0 ? String(whole[$0]):whole} ?? whole
        output.string=""
        do {try OfficeTextReview.validate(value)} catch {
            diagnostic?("invalid")
            status.stringValue=error is OfficeTextReviewError ? "所选文字为空或超过长度限制。":"无法分析。"
            return
        }
        status.stringValue="正在本机分析…"
        task=Task{[weak self] in
            guard let self else {return}
            do {
                let text=try await Task.detached(priority:.userInitiated){try OfficeTextReview.analyze(value).display()}.value
                try Task.checkCancellation()
                output.string=text;status.stringValue="分析完成。原文未修改，请人工复核。"
                diagnostic?("ok")
            } catch {diagnostic?(Task.isCancelled ? "cancel":"invalid");output.string="";status.stringValue="分析未完成。"}
            task=nil;update()
        }
        update()
    }
    @objc private func reset() {
        guard task==nil else {return}
        input.string="";output.string="";status.stringValue="已清空本工具文字。"
    }
    @objc private func close() {
        guard task==nil else {return}
        parent?.endSheet(panel);panel.orderOut(nil)
    }
#if LETTER_TEST_FIXTURES
    func fixtureSet(_ text:String,selection:NSRange?=nil) {
        input.string=text
        input.setSelectedRange(selection ?? NSRange(location:0,length:0))
    }
    func fixtureAnalyze(){analyze()}
    func fixtureReset(){reset()}
    var fixtureInput:String { input.string }
    var fixtureOutput:String { output.string }
    var fixtureStatus:String { status.stringValue }
    var fixtureBusy:Bool {task != nil}
#endif
}
