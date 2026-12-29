#if LETTER_PERSONAL_PREVIEW
import AppKit
import WebKit

// The personal profile cannot be activated via user defaults or a document.
// Its switch is a build input, with a second check on the signed bundle.
@MainActor
final class PersonalPreview: NSObject, NSWindowDelegate {
    static let enabled = Bundle.main.bundleIdentifier == "com.xxtx.letter-assistant.preview" &&
        Bundle.main.object(forInfoDictionaryKey:"LetterPersonalPreview") as? Bool == true &&
        NativeSemanticCompletion.supportsPrediction
    enum Setting: String, CaseIterable {
        case ai, prediction, expansion, explore, learning, review, save, restore, log, versions
        var key: String {
            switch self {
            case .expansion: return "localAI.semanticComposition"
            default: return "personal.writing.v1." + rawValue
            }
        }
        var native: Bool { [.ai,.prediction,.expansion,.versions].contains(self) }
        var label: String {
            switch self {
            case .ai: return "本机 AI 总开关"
            case .prediction: return "输入确认后，用 Qwen3 逐字续写"
            case .expansion: return "允许 AI 补充词组和短句"
            case .explore: return "主动显示更多本地词库备选"
            case .learning: return "学习明确采纳的公开专业词"
            case .review: return "编辑时提示公文问题"
            case .save: return "自动保存到本机草稿箱"
            case .restore: return "启动时恢复上次文种和草稿"
            case .log: return "保留脱敏诊断记录"
            case .versions: return "自动检查正式版更新（仅查看版本）"
            }
        }
    }
    static func value(_ key:Setting, in defaults:UserDefaults = .standard) -> Bool {
        guard key.native else{return false}
        if let saved=defaults.object(forKey:key.key) {return (saved as? Bool) == true}
        if key == .versions,let old=defaults.object(forKey:UpdateMenu.enabledKey) as? Bool,!old {return false}
        return true
    }
    static func set(_ key:Setting,_ new:Bool,in defaults:UserDefaults = .standard) {
        guard key.native else{return}
        defaults.set(new,forKey:key.key)
    }
    static var permitsAI:Bool {enabled && value(.ai)}
    static var predicts:Bool {permitsAI && value(.prediction)}
    private let trustedPage:URL
    private(set) weak var web:WKWebView?
    private var panel:NSPanel?
    private var buttons=[Setting:NSButton]()
    private var webState=[String:Bool]()
    private var webTicket=UUID()
    private var versionTicket=UUID()
    private var queryPending=false
    private weak var preferencesEntry:NSMenuItem?
    private let status=NSTextField(wrappingLabelWithString:"正在打开编辑器…")
    private let version=NSTextField(wrappingLabelWithString:"只核验签名清单，不获取安装包，不自动安装。")
    private let hint=NSTextField(wrappingLabelWithString:"")
    private var retry:NSButton?
    private var allowsRetry=false
    private var modelStatus="正在打开编辑器…"
    var onHome: (() -> Bool)?
    var change: ((Setting,Bool)->Void)?
    var retryAI: (()->Void)?
    init(page:URL){trustedPage=page.resolvingSymlinksInPath()}
    func install(on config:WKWebViewConfiguration,menu:NSMenu){
        guard Self.enabled,let path=Bundle.main.url(forResource:"personal-options",withExtension:"js"),
              let script=try? String(contentsOf:path,encoding:.utf8) else{return}
        config.userContentController.addUserScript(WKUserScript(source:script,injectionTime:.atDocumentStart,forMainFrameOnly:true))
        let item=NSMenuItem(title:"个人体验设置…",action:#selector(show),keyEquivalent:",")
        item.target=self
        menu.insertItem(item,at:1)
        preferencesEntry=item
    }
    // The home page shares preferences, never the editor/AI startup lifecycle.
    func attachPreferences(_ page:WKWebView){
        guard Self.enabled,preferencesEntry != nil,page.url?.resolvingSymlinksInPath()==trustedPage else{return}
        web=page
        if panel?.isVisible == true {refresh()}
    }
    func attach(_ page:WKWebView){
        guard Self.enabled,preferencesEntry != nil,page.url?.resolvingSymlinksInPath()==trustedPage else{return}
        web=page
        refresh()
        scheduleVersionCheck()
    }
    func didLosePage(){
        webTicket=UUID()
        web=nil
        webState.removeAll()
        refreshButtons()
    }
    func showStatus(_ text:String,retryable:Bool) {
        modelStatus=text
        allowsRetry=retryable
        refreshButtons()
    }
    private func refreshButtons(){
        let home=onHome?() == true
        status.stringValue=home && Self.predicts ? "打开文稿时按需加载本机模型。" : modelStatus
        retry?.isEnabled = !home && allowsRetry && Self.predicts
        for (key,button) in buttons {
            button.state = (key.native ? Self.value(key) : webState[key.rawValue]==true) ? .on : .off
            if key.native {
                button.isEnabled = (key != .prediction && key != .expansion) || Self.permitsAI
            } else {
                button.isEnabled = webState["available"]==true && (key != .learning || webState["learningAvailable"]==true)
            }
        }
    }
    func refresh(){
        refreshButtons()
        guard let web,web.url?.resolvingSymlinksInPath()==trustedPage,!web.isLoading else{return}
        let ticket=UUID();webTicket=ticket
        web.evaluateJavaScript("window.letterPersonal?.snapshot()"){[weak self,weak web] value,error in
            guard let self,self.webTicket==ticket,let web,self.web===web,
                  web.url?.resolvingSymlinksInPath()==self.trustedPage else{return}
            self.webState=(value as? [String:Bool]) ?? [:]
            if self.webState["available"] != true {self.hint.stringValue="本机存储当前不可用，请另存为文件。"}
            self.refreshButtons()
        }
    }
    @objc private func changed(_ sender:NSButton) {
        guard let value=sender.identifier?.rawValue, let key=Setting(rawValue:value),sender.isEnabled else{return}
        let on=sender.state == .on
        hint.stringValue=""
        if key.native {
            Self.set(key,on)
            if key == .versions {scheduleVersionCheck()}
            else {change?(key,on)}
            refreshButtons()
            return
        }
        guard let web,web.url?.resolvingSymlinksInPath()==trustedPage,!web.isLoading else{refreshButtons();return}
        sender.isEnabled=false
        web.callAsyncJavaScript("return window.letterPersonal?.apply(name,on)===true",
            arguments:["name":key.rawValue,"on":on],in:nil,in:.page){[weak self,weak web] result in
            guard let self,let web,self.web===web,web.url?.resolvingSymlinksInPath()==self.trustedPage else{return}
            if (try? result.get() as? Bool) != true { self.hint.stringValue="设置未保存，请检查本机存储空间。" }
            self.refresh()
        }
    }
    @objc private func tryAgain(){retryAI?()}
    func windowDidBecomeKey(_ notification:Notification){refresh()}
    @objc func show(){
        guard Self.enabled else{return}
        if panel==nil {
            let p=NSPanel(contentRect:NSRect(x:0,y:0,width:524,height:542),styleMask:[.titled,.closable],backing:.buffered,defer:false)
            p.isReleasedWhenClosed=false
            p.title="个人体验设置"
            p.delegate=self
            let stack=NSStackView()
            stack.orientation = .vertical
            stack.alignment = .leading
            stack.spacing=7
            func note(_ label:NSTextField) {
                label.font = .systemFont(ofSize:12)
                label.textColor = .secondaryLabelColor
                label.preferredMaxLayoutWidth=478
                stack.addArrangedSubview(label)
                label.widthAnchor.constraint(lessThanOrEqualToConstant:478).isActive=true
            }
            func group(_ name:String){
                let text=NSTextField(labelWithString:name)
                text.font = .boldSystemFont(ofSize:14)
                if let last=stack.arrangedSubviews.last {stack.setCustomSpacing(14,after:last)}
                stack.addArrangedSubview(text)
            }
            func add(_ key:Setting){
                let b=NSButton(checkboxWithTitle:key.label,target:self,action:#selector(changed(_:)))
                b.identifier = .init(key.rawValue)
                buttons[key]=b
                stack.addArrangedSubview(b)
            }
            group("写作辅助")
            let action=NSButton(title:"重新加载本机模型",target:self,action:#selector(tryAgain))
            action.controlSize = .small
            action.isEnabled=allowsRetry && Self.predicts
            status.font = .systemFont(ofSize:12);status.textColor = .secondaryLabelColor
            status.preferredMaxLayoutWidth=330
            let line=NSStackView(views:[status,action]);line.spacing=10;stack.addArrangedSubview(line)
            retry=action
            for key in [Setting.ai,.prediction,.expansion,.explore,.learning]{add(key)}
            note(NSTextField(wrappingLabelWithString:"仅使用本机已有模型，不自动审阅或下载。Tab 采纳，Esc 放弃。词库学习只存公开词编号和计数，不存原文。"))
            group("文稿与恢复")
            for key in [Setting.review,.save,.restore]{add(key)}
            note(NSTextField(wrappingLabelWithString:"只暂存本机草稿，不改导入原件。关闭自动保存后，请在「最近草稿」中保留当前版本。"))
            group("诊断与版本")
            add(.log)
            note(NSTextField(wrappingLabelWithString:"至多保留 7 天、8 个会话。详细追踪需手动开启，10 分钟后结束。"))
            add(.versions);note(version);note(hint)
            if let content=p.contentView {
                stack.translatesAutoresizingMaskIntoConstraints=false
                content.addSubview(stack)
                NSLayoutConstraint.activate([
                    stack.topAnchor.constraint(equalTo:content.topAnchor,constant:18),
                    stack.leadingAnchor.constraint(equalTo:content.leadingAnchor,constant:22),
                    stack.trailingAnchor.constraint(lessThanOrEqualTo:content.trailingAnchor,constant:-20)
                ])
                let h=max(500,stack.fittingSize.height+48)
                p.setContentSize(NSSize(width:524,height:h))
            }
            panel=p;p.center()
        }
        refresh();panel?.makeKeyAndOrderFront(nil)
    }
    // A background check can read only the public ARM manifest. No saved
    // credentials, CLI, document data or asset transfer crosses this path.
    func scheduleVersionCheck(){
        guard Self.enabled else{return}
        if !Self.value(.versions) {
            versionTicket=UUID();queryPending=false
            version.stringValue="已关闭版本检查。"
            preferencesEntry?.title="个人体验设置…"
            return
        }
        let settings=UserDefaults.standard
        let key="personal.writing.v1.lastMetadataCheck"
        if let last=settings.object(forKey:key) as? Date,(-14400...0).contains(last.timeIntervalSinceNow){
            displayVersion(settings.string(forKey:key+".result") ?? "offline")
            return
        }
        guard !queryPending else{return}
        queryPending=true
        let ticket=UUID();versionTicket=ticket
        version.stringValue="仅检查经签名的正式版清单，不下载或安装软件。"
        DispatchQueue.main.asyncAfter(deadline:.now()+12){[weak self] in
            guard let self,self.versionTicket==ticket,Self.value(.versions) else{return}
            self.queryPending=false
            guard let pub=Bundle.main.url(forResource:"release-notice-ed25519",withExtension:"pub"),
                  let ascii=try? String(contentsOf:pub,encoding:.ascii),
                  let keyData=Data(base64Encoded:ascii.trimmingCharacters(in:.whitespacesAndNewlines)),keyData.count==32,
                  let current=Bundle.main.object(forInfoDictionaryKey:"CFBundleShortVersionString") as? String else{
                self.displayVersion("offline")
                return
            }
            let client=MacRelease(installed:Bundle.main.bundleURL,current:current,publicKey:keyData)
            settings.set(Date(),forKey:key)
            settings.removeObject(forKey:key+".result")
            Task { [weak self] in
                let result = await Task.detached(priority:.utility) {
                    do {return try client.signedVersionNotice() ?? "current"}
                    catch {return "offline"}
                }.value
                guard let self,self.versionTicket==ticket,Self.value(.versions) else{return}
                settings.set(result,forKey:key+".result")
                self.displayVersion(result)
            }
        }
    }
    private func displayVersion(_ result:String){
        switch result {
        case "current": version.stringValue="清单验证通过，暂未发现更新的正式版。"
        case let v where (try? MacRelease.version(v)) != nil:
            version.stringValue="发现正式版 \(v)。请自行确认后到正式发布页获取。"
            preferencesEntry?.title="个人体验设置…（正式版 \(v) 可用）"
        default: version.stringValue="暂未取得可验证的正式版清单，可继续离线使用。"
        }
    }
}
#endif
