#if MAC_APP_STORE
import AppKit
import WebKit

// Per WKWebView. A control request may show a system picker, never name a
// directory. Only the LA-05 grant can be used to send encrypted-file requests.
@MainActor
final class StorePersonalBridge:NSObject,WKScriptMessageHandlerWithReply {
    typealias Failure=PersonalSyncVault.Failure
    enum Connection:String {case create,existing,resume}
    enum Request {
        case status
        case connect(Connection,String?)
        case disconnect(Bool,String?,String?)
        case transfer(Data)
    }
    private let page:URL
    private let folders:StorePersonalFolders
    private weak var editor:WKWebView?
    private weak var sheet:NSWindow?
    private var generation=UUID()
    private var interactive=false
    private var committed=false
    private var retiring:Task<Void,Never>?
    private var issued:PersonalSyncVault.Grant?

    init(page:URL,folders:StorePersonalFolders = StorePersonalFolders()) {
        self.page=page.resolvingSymlinksInPath()
        self.folders=folders
    }
    func bind(to web:WKWebView) {
        precondition(editor==nil)
        editor=web
        NotificationCenter.default.addObserver(self,selector:#selector(accountChanged),
                                                 name:.NSUbiquityIdentityDidChange,object:nil)
    }
    func documentDidCommit() {
        if committed {suspend()}
        committed=true
    }
    @objc nonisolated private func accountChanged() {
        Task { @MainActor [weak self] in
            guard let self else {return}
            self.suspend(forget:true)
            if let web=self.editor,web.url?.resolvingSymlinksInPath()==self.page {
                _=try? await web.evaluateJavaScript("window.dispatchEvent(new Event('personalVaultAccountChanged'))")
            }
        }
    }
    func suspend(forget:Bool=false) {
        generation=UUID()
        issued=nil
        if let panel=sheet as? NSOpenPanel {panel.cancel(nil)}
        else if let sheet {sheet.sheetParent?.endSheet(sheet,returnCode:.cancel)}
        let previous=retiring, store=folders
        retiring=Task {
            await previous?.value
            await store.disconnect(forgetFolder:forget)
        }
    }
    func shutdown() async {
        NotificationCenter.default.removeObserver(self)
        suspend()
        editor=nil
        await retiring?.value
    }

    // The JS controller gets only control outcomes and transport data. No
    // raw errors, bookmark data, passphrases, account tokens or filesystem URLs.
    static func parse(_ message:Any) throws -> Request {
        guard let raw=message as? [String:Any],raw["space"] as? String=="personal/v1",
              let op=raw["op"] as? String else {throw Failure.disconnected}
        func only(_ keys:String...) throws {
            guard Set(raw.keys).subtracting(["space","op"]).isSubset(of:keys) else {throw Failure.disconnected}
        }
        let scope=raw["scope"] as? String,lease=raw["lease"] as? String
        if raw["scope"] != nil, !StorePersonalFolders.validScope(scope ?? "") {throw Failure.scope}
        if raw["lease"] != nil, !StorePersonalFolders.validLease(lease ?? "") {throw Failure.disconnected}
        switch op {
        case "status":
            try only();return .status
        case "connect":
            try only("mode","scope")
            guard let mode=Connection(rawValue:raw["mode"] as? String ?? ""),
                  mode != .create || scope==nil else {throw Failure.scope}
            return .connect(mode,scope)
        case "disconnect","forget":
            try only("scope","lease")
            guard (scope==nil)==(lease==nil) else {throw Failure.disconnected}
            return .disconnect(op=="forget",scope,lease)
        case "list","write","open","push","pull","commit","cancel":
            try only("scope","lease","cursor","force","token","index","size","id","part","data","last")
            guard scope != nil,lease != nil,
                  raw.values.allSatisfy({$0 is NSNumber || $0 is String}),
                  (raw["data"] as? String)?.utf8.count ?? 0 <= 512*1024 else {throw Failure.disconnected}
            let data=try JSONSerialization.data(withJSONObject:raw,options:.withoutEscapingSlashes)
            guard data.count<=StorePersonalFolders.maxRequest else {throw Failure.checksum}
            return .transfer(data)
        default:throw Failure.disconnected
        }
    }

    func userContentController(_ userContentController:WKUserContentController,
                               didReceive message:WKScriptMessage) async -> (Any?,String?) {
        guard message.name=="personalVault",message.frameInfo.isMainFrame,
              let web=message.webView,web===editor,let window=web.window,
              web.url?.resolvingSymlinksInPath()==page,
              message.frameInfo.request.url?.resolvingSymlinksInPath()==page else {
            return (nil,"Invalid source")
        }
        let token=generation
        do {
            let request=try Self.parse(message.body)
            await retiring?.value
            try current(token)
            let result=try await route(request,in:window,token:token)
            try current(token)
            return (result,nil)
        } catch {
            let cause=token==generation ? Failure.map(error) : .disconnected
            return (["error":cause.rawValue],nil)
        }
    }

    private func current(_ token:UUID) throws {
        guard token==generation,editor != nil else {throw Failure.disconnected}
    }

    private func route(_ request:Request,in window:NSWindow,token:UUID) async throws -> Any {
        switch request {
        case .status:
            let previous=issued?.lease
            let state=await folders.inspect()
            if token==generation,issued?.lease==previous,state.lease != previous {issued=nil}
            return ["connected":issued != nil,"savedFolder":state.saved]
        case .transfer(let data):
            guard let previous=issued?.lease else {throw Failure.disconnected}
            do {
                let reply=try await folders.handle(data)
                return try JSONSerialization.jsonObject(with:reply,options:.fragmentsAllowed)
            } catch {
                let connected=await folders.connected
                if token==generation,issued?.lease==previous,!connected {issued=nil}
                throw error
            }
        case .disconnect(let forget,let scope,let lease):
            guard !interactive,issued?.scope==scope,issued?.lease==lease else {throw Failure.disconnected}
            interactive=true
            defer {interactive=false}
            if forget {
                let note=NSAlert()
                note.messageText="断开并忘记个人同步目录？"
                note.informativeText="仅移除这台 Mac 的个人同步授权。保留本机草稿、模板、原目录和发文台账。"
                note.addButton(withTitle:"断开并忘记")
                note.addButton(withTitle:"取消")
                guard try await present(note,in:window,token:token) == .alertFirstButtonReturn else {
                    return ["cancelled":true]
                }
            }
            issued=nil
            await folders.disconnect(forgetFolder:forget)
            return ["connected":false,"savedFolder":await folders.remembered]
        case .connect(let mode,let scope):
            guard !interactive,issued==nil,window.attachedSheet==nil else {throw Failure.unavailable}
            interactive=true
            defer {interactive=false}
            return try await connect(mode,expected:scope,in:window,token:token)
        }
    }

    private func present(_ alert:NSAlert,in window:NSWindow,token:UUID) async throws -> NSApplication.ModalResponse {
        try current(token)
        guard window.attachedSheet==nil else {throw Failure.unavailable}
        sheet=alert.window
        defer {sheet=nil}
        let response=await withCheckedContinuation {done in
            alert.beginSheetModal(for:window){done.resume(returning:$0)}
        }
        try current(token)
        return response
    }

    private func choose(_ mode:Connection,expected:String?,in window:NSWindow,token:UUID)
        async throws -> StorePersonalFolders.Prompt? {
        var lockedScope=expected
        if mode == .resume {
            // Keep the identity constraint even when restore has to discard
            // a stale bookmark and the picker asks for a replacement.
            if lockedScope==nil {lockedScope=await folders.rememberedScope}
            do {
                if let found=try await folders.restore(expectedScope:lockedScope) {return found}
            } catch Failure.authority {
                // The saved bookmark no longer authorizes the same directory.
                // Require a picker and an existing vault, never fall back to creation.
            }
        }
        try current(token)
        let picker=NSOpenPanel()
        picker.canChooseDirectories=true
        picker.canChooseFiles=false
        picker.canCreateDirectories=false
        picker.allowsMultipleSelection=false
        picker.resolvesAliases=false
        picker.message=mode == .create
            ? "仅在第一台 Mac 操作。请选择私人 iCloud 云盘中的上级目录，随后会新建“文书助手个人资料”。"
            : (mode == .resume ? "请重新授权。" : "")+"请选择已有的“文书助手个人资料”文件夹或其上级目录。"
        picker.prompt="选择目录"
        sheet=picker
        let result=await withCheckedContinuation {done in
            picker.beginSheetModal(for:window){done.resume(returning:$0)}
        }
        sheet=nil
        guard result == .OK,let url=picker.url else {return nil}
        guard token==generation else {url.stopAccessingSecurityScopedResource();throw Failure.disconnected}
        return try await folders.picked(url,mode:mode == .create ? .create:.existing(expectedScope:lockedScope))
    }

    private func connect(_ mode:Connection,expected:String?,in window:NSWindow,token:UUID) async throws -> Any {
        guard let prompt=try await choose(mode,expected:expected,in:window,token:token) else {
            return ["cancelled":true]
        }
        do {
            try current(token)
            let alert=NSAlert()
            alert.messageText=prompt.creating ? "首次建立个人同步目录":"连接已有个人资料"
            alert.informativeText=(prompt.creating
                ? "只在第一台 Mac 建立。请设置至少 10 个字符的同步口令，遗失后无法找回。"
                : "请输入首次建立个人资料时设置的同步口令。") +
                "\n不要输入 Apple 账户密码。口令仅供本次连接。\n"+prompt.displayPath
            let password=NSSecureTextField(),repeatPassword=NSSecureTextField()
            defer {password.stringValue="";repeatPassword.stringValue=""}
            let remember=NSButton(checkboxWithTitle:"在此 Mac 记住目录，不保存口令",target:nil,action:nil)
            remember.state=prompt.remembered ? .on:.off
            let stack=NSStackView()
            stack.orientation = .vertical
            stack.alignment = .leading
            stack.spacing=9
            for (field,text) in [(password,"个人同步口令"),(repeatPassword,"再次输入口令")] {
                if field===repeatPassword && !prompt.creating {continue}
                field.placeholderString=text
                field.setAccessibilityLabel(text)
                stack.addArrangedSubview(field)
                field.widthAnchor.constraint(equalToConstant:340).isActive=true
            }
            stack.addArrangedSubview(remember)
            stack.setFrameSize(stack.fittingSize)
            alert.accessoryView=stack
            alert.window.initialFirstResponder=password
            alert.addButton(withTitle:prompt.creating ? "建立并连接":"连接")
            alert.addButton(withTitle:"取消")
            guard try await present(alert,in:window,token:token) == .alertFirstButtonReturn else {
                await folders.cancel(prompt)
                return ["cancelled":true]
            }
            guard !prompt.creating || password.stringValue==repeatPassword.stringValue else {throw VaultFailure.password}
            let opened=try await folders.unlock(prompt,password:password.stringValue,remember:remember.state == .on)
            password.stringValue="";repeatPassword.stringValue=""
            try current(token)
            if opened.rememberFailed {
                let note=NSAlert()
                note.messageText="已连接，本次未能记住目录"
                note.informativeText="下次打开个人同步时请重新选择目录。本机草稿和台账均保留。"
                do {_=try await present(note,in:window,token:token)}
                catch {
                    if token==generation {await folders.disconnect()}
                    throw error
                }
            }
            try current(token)
            issued=opened.grant
            return ["space":opened.grant.space,"authorized":opened.grant.authorized,
                    "scope":opened.grant.scope,"lease":opened.grant.lease] as [String:Any]
        } catch {
            await folders.cancel(prompt)
            if token==generation,case VaultFailure.password=error {
                let note=NSAlert()
                note.messageText="请核对个人同步口令"
                note.informativeText="口令需至少 10 个字符。创建时两次输入应相同，连接已有资料时请使用首次设置的口令。"
                _=try await present(note,in:window,token:token)
            }
            throw error
        }
    }
}
#endif
