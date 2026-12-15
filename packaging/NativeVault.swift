import Cocoa
import WebKit
import Darwin

@MainActor
final class NativeVault:NSObject,WKScriptMessageHandlerWithReply {
    private let page:URL
    private let store=VaultStore()
    private var access:VaultStore.Access?
    #if MAC_APP_STORE
    private let bookmark=StoreArchiveBookmark()
    private var selection:StoreFileGrant?
    private var savedFolder=false
    private typealias Choice=StoreArchiveBookmark.Choice
    #else
    private typealias Choice=Void
    #endif
    private var started=false
    private var busy=false
    private var watch:DispatchSourceFileSystemObject?
    private var changeNotice:DispatchWorkItem?
    private var timeout:Task<Void,Never>?
    private weak var view:WKWebView?
    init(_ page:URL){self.page=page}

    private func observe(_ url:URL){
        watch?.cancel();changeNotice?.cancel();changeNotice=nil
        let fd=open(url.path,O_EVTONLY|O_CLOEXEC|O_NOFOLLOW)
        guard fd>=0 else {return}
        let signal=DispatchSource.makeFileSystemObjectSource(fileDescriptor:fd,eventMask:[.write,.rename,.delete,.revoke],queue:.main)
        signal.setCancelHandler {Darwin.close(fd)}
        signal.setEventHandler { [weak self] in
            guard let self,self.changeNotice==nil else {return}
            let signal=DispatchWorkItem { [weak self] in
                self?.changeNotice=nil
                self?.view?.evaluateJavaScript("window.letterVault?.changed()",completionHandler:nil)
            }
            self.changeNotice=signal
            DispatchQueue.main.asyncAfter(deadline:.now()+0.35,execute:signal)
        }
        signal.resume()
        watch=signal
    }
    private func idle(_ id:String=""){
        timeout?.cancel();timeout=nil
        guard !id.isEmpty else {return}
        let session=store
        timeout=Task {
            try? await Task.sleep(nanoseconds:120_000_000_000)
            if !Task.isCancelled {await session.cancel(id)}
        }
    }
    func suspendTransfer(){
        idle()
        let session=store
        Task {await session.cancel()}
    }
    func stopWatching(){watch?.cancel();watch=nil;changeNotice?.cancel();changeNotice=nil;suspendTransfer()}
    private func info()->[String:Any] {
        guard let a=access else {return ["connected":false]}
        #if MAC_APP_STORE
        return ["connected":true,"id":a.id,"cloud":false,"remembered":false,"savedFolder":savedFolder]
        #else
        return ["connected":true,"id":a.id,"cloud":a.cloud,"remembered":a.remembered]
        #endif
    }
    private func set(_ value:VaultStore.Access?)->[String:Any] {
        access=value
        if let a=value {observe(a.url)}
        return info()
    }
    private func pickFolder(_ window:NSWindow,reselect:Bool=false)async->URL? {
        let picker=NSOpenPanel()
        picker.title="选择同步位置"
        #if MAC_APP_STORE
        let warning=reselect ? "上次的目录不可用、已更换或授权失效，已忘记原位置。请重新选择。\n":""
        picker.message=warning+"请选择本人的文件夹或已有的“工作联系函助手同步”目录。全部留档及跟进依据将加密保存。"
        #else
        picker.message="选择本人的 iCloud Drive 文件夹，或已有的“工作联系函助手同步”目录。将同步全部留档及跟进依据，未留档草稿仅保存在本机。"
        #endif
        picker.prompt="选择";picker.canChooseDirectories=true;picker.canChooseFiles=false
        picker.canCreateDirectories=true;picker.allowsMultipleSelection=false
        let result=await withCheckedContinuation {continuation in
            picker.beginSheetModal(for:window){continuation.resume(returning:$0)}
        }
        return result == .OK ? picker.url:nil
    }
    private func connect(_ window:NSWindow)async throws->[String:Any]{
        guard access==nil else {throw VaultFailure.invalid}
        #if MAC_APP_STORE
        var reselect=false
        var previous:StoreArchiveBookmark.Choice?
        do {previous=try await bookmark.resolve()} catch {reselect=true}
        while true {
            let choice:StoreArchiveBookmark.Choice
            if let saved=previous {choice=saved}
            else {
                guard let url=await pickFolder(window,reselect:reselect) else {return info()}
                choice=try await bookmark.picked(url)
            }
            if let result=try await unlock(window,choice.target,choice) {return result}
            // The user chose “forget and reselect” without having to unlock.
            previous=nil
            await bookmark.forget()
        }
        #else
        guard let url=await pickFolder(window) else {return info()}
        let target=try await Task.detached(priority:.userInitiated){try VaultStore.target(url)}.value
        return try await unlock(window,target,()) ?? info()
        #endif
    }
    private func unlock(_ window:NSWindow,_ target:VaultStore.Target,_ choice:Choice)async throws->[String:Any]? {
        let alert=NSAlert()
        alert.messageText=target.existing ? "连接已有的同步目录":"创建加密同步目录"
        alert.informativeText=(target.existing ? "输入首次创建时设置的口令。":"请设置至少 10 个字符的口令，在其他 Mac 上通过同一口令连接。遗失后无法找回。") +
            "\n将自动合并没有冲突的登记。任何知道口令且能写入此目录的人均可添加台账内容。仅连接自己信任的目录。\n"+target.folder.path
        let password=NSSecureTextField(frame:.zero)
        password.placeholderString="同步口令"
        password.setAccessibilityLabel("同步口令")
        let repeatPassword=NSSecureTextField(frame:.zero)
        repeatPassword.placeholderString="再次输入口令"
        repeatPassword.setAccessibilityLabel("再次输入口令")
        #if MAC_APP_STORE
        let remember=NSButton(checkboxWithTitle:"在这台 Mac 记住目录，不保存口令",target:nil,action:nil)
        remember.state = choice.expectedID == nil ? .off:.on
        #else
        let remember=NSButton(checkboxWithTitle:"使用本机钥匙串，启动时自动连接",target:nil,action:nil)
        remember.state = .on
        #endif
        let view=NSView(frame:NSRect(x:0,y:0,width:330,height:target.existing ? 62:96))
        remember.frame=NSRect(x:0,y:0,width:330,height:24)
        view.addSubview(remember)
        password.frame=NSRect(x:0,y:view.frame.height-28,width:330,height:26)
        view.addSubview(password)
        if !target.existing {
            repeatPassword.frame=NSRect(x:0,y:34,width:330,height:26)
            view.addSubview(repeatPassword)
        }
        alert.accessoryView=view
        alert.addButton(withTitle:target.existing ? "连接并同步":"创建并同步")
        alert.addButton(withTitle:"取消")
        #if MAC_APP_STORE
        if choice.expectedID != nil {alert.addButton(withTitle:"忘记并重选…")}
        #endif
        alert.window.initialFirstResponder=password
        defer {password.stringValue="";repeatPassword.stringValue=""}
        let response=await withCheckedContinuation {continuation in
            alert.beginSheetModal(for:window){continuation.resume(returning:$0)}
        }
        #if MAC_APP_STORE
        if choice.expectedID != nil,response == .alertThirdButtonReturn {return nil}
        #endif
        guard response == .alertFirstButtonReturn else {return info()}
        guard password.stringValue.count>=10,password.stringValue.utf8.count<=1024,
              target.existing || password.stringValue==repeatPassword.stringValue else {throw VaultFailure.password}
        #if MAC_APP_STORE
        let joined=try await store.connect(target,password:password.stringValue,remember:false)
        guard choice.expectedID==nil || choice.expectedID==joined.id else {
            _=await store.forget()
            await bookmark.forget()
            throw VaultFailure.changed
        }
        selection=choice.grant
        savedFolder=false
        if remember.state == .on {
            do {try await bookmark.remember(joined);savedFolder=true}
            catch {
                let note=NSAlert()
                note.messageText="本次已连接，未能记住目录"
                note.informativeText="下次连接时请重新选择加密目录并输入口令。本次操作未存储口令。"
                await withCheckedContinuation { done in
                    note.beginSheetModal(for:window){_ in done.resume()}
                }
            }
        } else {await bookmark.forget()}
        #else
        let joined=try await store.connect(target,password:password.stringValue,remember:remember.state == .on)
        #endif
        return set(joined)
    }
    private func ticket(_ t:VaultStore.Ticket)->[String:Any] {
        idle(t.id)
        return ["id":t.id,"name":t.name,"size":t.size,"chunk":t.chunk]
    }
    private func perform(_ op:String,_ args:[String:Any],_ window:NSWindow)async throws->Any {
        if op=="status" {
            if !started {started=true;return set(try await store.resume())}
            return info()
        }
        if op=="connect" {started=true;return try await connect(window)}
        if op=="disconnect" {
            stopWatching();access=nil
            let forgot=await store.forget()
            #if MAC_APP_STORE
            selection=nil;savedFolder=false
            await bookmark.forget()
            #endif
            return ["connected":false,"forgot":forgot]
        }
        guard access != nil else {throw VaultFailure.unavailable}
        let id=args["id"] as? String ?? "",part=args["part"] as? Int ?? -1
        let token=args["token"] as? String ?? "",index=args["index"] as? Bool ?? false
        switch op {
        case "list":
            let delta=try await store.inventory(after:args["cursor"] as? String ?? "",force:args["force"] as? Bool ?? false)
            return ["cursor":delta.cursor,"reset":delta.reset,"added":delta.added,"removed":delta.removed] as [String:Any]
        case "upload":return try await store.uploadState(args["names"] as? [String] ?? [])
        case "write":return ticket(try await store.begin(sha:token,index:index,size:args["size"] as? Int ?? 0))
        case "open":return ticket(try await store.openFile(token,index:index))
        case "push":
            guard let data=args["data"] as? String else {throw VaultFailure.invalid}
            let count=try await store.append(id,part:part,encoded:data)
            idle(id);return count
        case "pull":
            let data=try await store.read(id,part:part)
            idle((args["last"] as? Bool)==true ? "":id);return data
        case "commit":try await store.commit(id);idle();return true
        case "cancel":await store.cancel(id);idle();return true
        default:throw VaultFailure.invalid
        }
    }
    func userContentController(_ userContentController:WKUserContentController,
            didReceive message:WKScriptMessage,replyHandler:@escaping (Any?,String?)->Void){
        guard message.frameInfo.isMainFrame,let web=message.webView,let window=web.window,
              web.url?.resolvingSymlinksInPath()==page.resolvingSymlinksInPath(),
              let args=message.body as? [String:Any],let op=args["op"] as? String else {
            replyHandler(nil,"Invalid source");return
        }
        guard !busy else {replyHandler(nil,"同步任务进行中，请稍候。");return}
        busy=true;view=web
        Task {
            defer {busy=false}
            do {replyHandler(try await perform(op,args,window),nil)}
            catch let e as VaultFailure {replyHandler(["error":e.message,"waiting":e == .waiting],nil)}
            catch {replyHandler(["error":"同步未完成，请检查目录权限、可用空间和云端状态。"],nil)}
        }
    }
}
