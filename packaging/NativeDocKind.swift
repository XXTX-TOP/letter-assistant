import Cocoa
import CoreML
import Accelerate

// Four document categories, transparent lexical signals, explicitly chosen
// recipient relationship. Not a language model or automatic template switch.
struct DocKindConfig:Decodable,Sendable {
    let version:Int,labels:[String],groups:[[String]],weights:[[Float]]
    let minimumScore:Float,minimumMargin:Float
    static func load(_ url:URL)throws->DocKindConfig{
        let bytes=try Data(contentsOf:url)
        guard bytes.count<=16_000 else{throw DocKindEngine.Failure.configuration}
        let model=try JSONDecoder().decode(DocKindConfig.self,from:bytes)
        guard model.version==1,model.labels==["请示","报告","通知","函"],model.groups.count==16,
              model.groups.allSatisfy({!$0.isEmpty && $0.allSatisfy({!$0.isEmpty && $0.count<=30})}),
              model.weights.count==4,model.weights.allSatisfy({$0.count==19 && $0.allSatisfy({$0.isFinite && abs($0)<=8})}),
              model.minimumScore==3,model.minimumMargin==2 else{throw DocKindEngine.Failure.configuration}
        return model
    }
    func vector(_ text:String,relation:Int)->([Float],[[String]]){
        let normalized=text.precomposedStringWithCanonicalMapping
        let hits=groups.map{$0.filter{normalized.contains($0)}}
        let vector=hits.map{Float($0.isEmpty ? 0:1)}+(1...3).map{Float($0==relation ? 1:0)}
        return (vector,hits)
    }
    func scalar(_ input:[Float])->[Float]{
        weights.map{row in zip(row,input).reduce(Float(0)){$0+$1.0*$1.1}}
    }
    func accelerated(_ input:[Float])->[Float]{
        weights.map{row in
            var dot:Float=0
            vDSP_dotpr(row,1,input,1,&dot,vDSP_Length(input.count))
            return dot
        }
    }
}

enum DocKindEngine {
    enum Failure:Error{case configuration,invalidInput,model}
    enum Backend:String,Sendable,Equatable{case coreML="Core ML 本机线性模型",accelerate="Accelerate 本机规则评分（Core ML 不可用）"}
    struct Recommendation:Sendable{
        let label:String?,scores:[Float],matches:[String],backend:Backend
        let reason:String
        var message:String {
            let heading=label.map{"建议文种："+$0} ?? "暂不推荐文种，请人工选择"
            let evidence=matches.isEmpty ? "未找到足够明确的文种线索。":"命中线索："+matches.joined(separator:"、")
            let ranking=zip(["请示","报告","通知","函"],scores).map{"\($0.0) \(Int($0.1))"}.joined(separator:"    ")
            let rule:[String:String]=[
                "请示":"向上级请求指示或批准；一文一事。",
                "报告":"向上级汇报工作或反映情况，不夹带请示。",
                "通知":"传达事项与工作安排，明确时间、对象及要求。",
                "函":"通常用于不相隶属单位间的商洽、询问答复等。"
            ]
            return [heading,reason,evidence,ranking,"评分不是概率或正确率。",label.flatMap{rule[$0]} ?? "如含多个行文目的，请分开说明实际诉求。","处理方式："+backend.rawValue,"请到现有模板中心人工选择；不会自动切换或修改当前文稿。"].joined(separator:"\n")
        }
    }
    static func core(_ input:[Float],modelURL:URL,units:MLComputeUnits)throws->[Float]{
        let settings=MLModelConfiguration();settings.computeUnits=units
        let model=try MLModel(contentsOf:modelURL,configuration:settings)
        let array=try MLMultiArray(shape:[NSNumber(value:input.count)],dataType:.float32)
        for (index,value) in input.enumerated(){array[index]=NSNumber(value:value)}
        let features=try MLDictionaryFeatureProvider(dictionary:["features":MLFeatureValue(multiArray:array)])
        let output=try model.prediction(from:features)
        guard let values=output.featureValue(for:"scores")?.multiArrayValue,values.count==4 else{throw Failure.model}
        let result=(0..<4).map{values[$0].floatValue}
        guard result.allSatisfy({$0.isFinite}) else{throw Failure.model}
        return result
    }
    static func recommend(_ text:String,relation:Int,configURL:URL,modelURL:URL?,units:MLComputeUnits = .all)throws->Recommendation {
        try Task.checkCancellation()
        guard text.utf16.count<=4000,(0...3).contains(relation),
              !text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else{throw Failure.invalidInput}
        let config=try DocKindConfig.load(configURL)
        let (input,hits)=config.vector(text,relation:relation)
        let reference=config.accelerated(input)
        var scores=reference,backend=Backend.accelerate
        if let modelURL,let candidate=try? core(input,modelURL:modelURL,units:units),
           zip(candidate,reference).allSatisfy({abs($0.0-$0.1)<0.0001}){
            scores=candidate;backend = .coreML
        }
        try Task.checkCancellation()
        let order=(0..<scores.count).sorted{scores[$0]==scores[$1] ? $0<$1:scores[$0]>scores[$1]}
        let best=order[0],runner=order[1]
        var evidence=hits[best*4..<(best+1)*4].flatMap{$0}
        evidence=Array(evidence.prefix(8))
        let allowed:[[Int]]=[[0,1,2,3],[0,1],[2],[3]]
        let label:String?,reason:String
        if scores[best]<config.minimumScore || evidence.isEmpty {
            label=nil;reason="行文目的线索不足。"
        }else if scores[best]-scores[runner]<config.minimumMargin {
            label=nil;reason="多个文种线索相近，不强行判断。"
        }else if !allowed[relation].contains(best) {
            label=nil;reason="文种线索与选择的行文关系不一致。请重新核实。"
        }else{
            label=config.labels[best];reason="依据您输入的文字及行文关系给出初步建议。"
        }
        return Recommendation(label:label,scores:scores,matches:evidence,backend:backend,reason:reason)
    }
}

@MainActor
final class NativeDocKind:NSObject,NSWindowDelegate,NSTextViewDelegate {
    private let configURL:URL?,modelURL:URL?
    private weak var owner:NSWindow?
    private var window:NSWindow?
    private var text:NSTextView?
    private var relation:NSPopUpButton?
    private var output:NSTextField?
    private var assess:NSButton?
    private var worker:Task<DocKindEngine.Recommendation,Error>?
    private var session=UUID()
    private var backend:DocKindEngine.Backend?
    init(configURL:URL?=Bundle.main.url(forResource:"DocKindModel",withExtension:"json"),
         modelURL:URL?=Bundle.main.url(forResource:"DocKindModel",withExtension:"mlmodelc")){
        self.configURL=configURL;self.modelURL=modelURL
    }
    @discardableResult
    func add(to menu:NSMenu,owner:NSWindow)->NSMenuItem{
        self.owner=owner
        let top=NSMenuItem(),submenu=NSMenu(title:"文种辅助")
        let command=submenu.addItem(withTitle:"本机文种推荐…",action:#selector(open(_:)),keyEquivalent:"")
        command.target=self;top.submenu=submenu;menu.addItem(top)
        return command
    }
    @objc private func open(_ sender:Any?){
        guard let owner,owner.attachedSheet==nil else{return}
        if let window{window.makeKeyAndOrderFront(nil);return}
        let frame=NSRect(x:0,y:0,width:730,height:610)
        let dialog=NSWindow(contentRect:frame,styleMask:[.titled,.closable,.resizable],backing:.buffered,defer:false)
        dialog.isReleasedWhenClosed=false;dialog.title="本机文种推荐 · 请示／报告／通知／函"
        dialog.minSize=NSSize(width:660,height:560);dialog.delegate=self
        let root=NSView();dialog.contentView=root
        let stack=NSStackView();stack.orientation = .vertical;stack.alignment = .leading;stack.spacing=10
        stack.translatesAutoresizingMaskIntoConstraints=false
        let note=NSTextField(wrappingLabelWithString:"请输入需要判断的简要事项（最多 4000 字符），并选择行文关系。完全在本机处理；仅为四种文种初步建议，不读取当前文稿，不保存输入。")
        let field=NSTextField(labelWithString:"行文关系")
        let picker=NSPopUpButton(frame:.zero,pullsDown:false)
        picker.addItems(withTitles:["暂不确定","向上级报送","向内部或下级传达","与不相隶属单位往来"])
        picker.target=self;picker.action=#selector(relationChanged(_:))
        let row=NSStackView(views:[field,picker]);row.orientation = .horizontal
        let editor=NSTextView();editor.isRichText=false;editor.importsGraphics=false
        editor.isAutomaticSpellingCorrectionEnabled=false;editor.isContinuousSpellCheckingEnabled=false
        editor.isAutomaticTextCompletionEnabled=false;editor.isAutomaticQuoteSubstitutionEnabled=false
        editor.isAutomaticDashSubstitutionEnabled=false;editor.isAutomaticLinkDetectionEnabled=false
        editor.isAutomaticTextReplacementEnabled=false
        editor.isAutomaticDataDetectionEnabled=false;editor.font=NSFont.systemFont(ofSize:15)
        editor.delegate=self;editor.textContainerInset=NSSize(width:8,height:8)
        let scroll=NSScrollView();scroll.hasVerticalScroller=true;scroll.borderType = .bezelBorder
        scroll.documentView=editor
        editor.isVerticallyResizable=true;editor.isHorizontallyResizable=false
        editor.autoresizingMask=[.width];editor.textContainer?.widthTracksTextView=true
        let button=NSButton(title:"分析文种",target:self,action:#selector(run(_:)))
        let result=NSTextField(wrappingLabelWithString:"输入简要事项后点击「分析文种」。")
        result.isSelectable=true
        let views:[NSView]=[note,row,scroll,button,result]
        for item in views{stack.addArrangedSubview(item)}
        root.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo:root.leadingAnchor,constant:18),
            stack.trailingAnchor.constraint(equalTo:root.trailingAnchor,constant:-18),
            stack.topAnchor.constraint(equalTo:root.topAnchor,constant:18),
            stack.bottomAnchor.constraint(lessThanOrEqualTo:root.bottomAnchor,constant:-16),
            note.widthAnchor.constraint(equalTo:stack.widthAnchor),result.widthAnchor.constraint(equalTo:stack.widthAnchor),
            scroll.widthAnchor.constraint(equalTo:stack.widthAnchor),scroll.heightAnchor.constraint(equalToConstant:150)
        ])
        window=dialog;text=editor;relation=picker;output=result;assess=button
        dialog.center();dialog.makeKeyAndOrderFront(nil)
    }
    func textDidChange(_ notification:Notification){invalidate();output?.stringValue="内容已更新，请点击「分析文种」。"}
    @objc private func relationChanged(_ sender:Any?){invalidate();output?.stringValue="行文关系已更新，请重新分析。"}
    @objc private func run(_ sender:Any?){
        guard worker==nil,let text=text?.string,let relation=relation?.indexOfSelectedItem else{return}
        guard text.utf16.count<=4000,!text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else{
            output?.stringValue="请先输入 1–4000 字符的事项说明。";return
        }
        guard let configURL else{output?.stringValue="本机文种规则资源不可用，请继续在模板中心人工选择。";return}
        let modelURL=self.modelURL,current=UUID();session=current
        output?.stringValue="正在本机分析…";assess?.isEnabled=false
        let work=Task.detached(priority:.userInitiated){try DocKindEngine.recommend(text,relation:relation,configURL:configURL,modelURL:modelURL)}
        worker=work
        Task{@MainActor [weak self] in
            do{
                let value=try await work.value
                guard let self,self.session==current else{return}
                self.worker=nil;self.backend=value.backend;self.assess?.isEnabled=true
                self.output?.stringValue=value.message
            }catch{
                guard let self,self.session==current else{return}
                self.worker=nil;self.assess?.isEnabled=true
                self.output?.stringValue="本机分析不可用，请在模板中心人工选择。"
            }
        }
    }
    private func invalidate(){session=UUID();worker?.cancel();worker=nil;backend=nil;assess?.isEnabled=true}
    func windowWillClose(_ notification:Notification){
        guard let closing=notification.object as? NSWindow,closing===window else{return}
        clear()
    }
    private func clear(){invalidate();text?.string="";window=nil;text=nil;relation=nil;output=nil;assess=nil}
    func stop(){if let window{window.close()};clear()}
#if LETTER_TEST_FIXTURES
    var fixtureText:NSTextView?{text}
    var fixtureRelation:NSPopUpButton?{relation}
    var fixtureAnalyze:NSButton?{assess}
    var fixtureResult:String?{output?.stringValue}
    var fixtureBackend:DocKindEngine.Backend?{backend}
    var fixtureVisible:Bool{window?.isVisible==true}
#endif
}
