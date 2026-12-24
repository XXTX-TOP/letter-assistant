import Cocoa
import CoreFoundation
import Darwin
import Foundation
import WebKit

// One signed, neutral suffix vocabulary shared with the Python worker.
// The model never supplies arbitrary text: the native bridge independently
// recomputes the exact valid candidates from the bounded committed prefix.
struct SemanticCompletionPolicy:Decodable {
    let version:Int
    let kinds:[String]
    let phrases:[String]
    private static let textPattern = #"\A[\u3400-\u9fff，。；：！？、（）《》“”‘’…— \u3000]+\z"#
    private static let suffixPattern = #"\A[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]+\z"#
    private static let privatePattern = #"姓名|身份证|手机|电话|联系方式|房号|门牌|文号|发文字号|先生|女士|住址|(?:[零〇一二三四五六七八九十百千万亿两]+)(?:年|月|日|元|栋|室|号|层|台|件)"#
    private static func matches(_ text:String,_ pattern:String)->Bool{
        text.range(of:pattern,options:.regularExpression) != nil
    }
    static func load(_ directory:URL?) -> Self? {
        guard let directory else{return nil}
        let file=directory.appendingPathComponent("completion_candidates.json")
        guard (try? file.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey]).isRegularFile)==true,
              (try? file.resourceValues(forKeys:[.isSymbolicLinkKey]).isSymbolicLink)==false,
              let bytes=try? Data(contentsOf:file),bytes.count<=8192,
              let value=try? JSONDecoder().decode(Self.self,from:bytes),value.version==1,
              (1...32).contains(value.kinds.count),Set(value.kinds).count==value.kinds.count,
              (1...64).contains(value.phrases.count),Set(value.phrases).count==value.phrases.count,
              value.kinds.allSatisfy({$0.utf16.count<=12 && matches($0,suffixPattern)}),
              value.phrases.allSatisfy({(2...32).contains($0.utf16.count)&&matches($0,suffixPattern) && !matches($0,privatePattern)})
        else{return nil}
        return value
    }
    func candidates(kind:String,prefix:String)->[String] {
        guard kinds.contains(kind),(4...120).contains(prefix.utf16.count),
              Self.matches(prefix,Self.textPattern),!Self.matches(prefix,Self.privatePattern) else{return []}
        var values=[String]()
        for phrase in phrases {
            var overlap=0
            let maxLength=min(phrase.count,prefix.count)
            if maxLength>=2 {
                for n in stride(from:maxLength,through:2,by:-1) {
                    if prefix.hasSuffix(String(phrase.prefix(n))){overlap=n;break}
                }
            }
            if overlap==phrase.count {continue}
            let suffix:String
            if overlap>0 {suffix=String(phrase.dropFirst(overlap))}
            else if ["，","；","：","。"].contains(where:prefix.hasSuffix){suffix=phrase}
            else {continue}
            if (1...32).contains(suffix.utf16.count),Self.matches(suffix,Self.suffixPattern),
               !prefix.hasSuffix(suffix),!values.contains(suffix){values.append(suffix)}
            if values.count==32 {break}
        }
        return values
    }
    static func validID(_ id:String)->Bool {
        id.count==32 && matches(id,#"^[0-9a-f]{32}$"#)
    }
}

@MainActor
final class NativeSemanticCompletion:NSObject,WKScriptMessageHandlerWithReply {
    typealias Reply = @MainActor @Sendable (Any?,String?)->Void
    private struct Pending {
        let id:String
        let choices:Set<String>
        var reply:Reply?
    }
    private let trustedPage:URL
    private weak var web:WKWebView?
    private weak var menuItem:NSMenuItem?
    private var policy:SemanticCompletionPolicy?
    private var child:Process?
    private var input:FileHandle?
    private var output:FileHandle?
    private var buffer=Data()
    private var epoch=UUID()
    private var enabled=false
    private var ready=false
    private var pending:Pending?

    init(page:URL){trustedPage=page}
    private func trusted(_ web:WKWebView?)->Bool{
        guard let url=web?.url,url.isFileURL else{return false}
        return url.resolvingSymlinksInPath()==trustedPage.resolvingSymlinksInPath()
    }
    func bind(web:WKWebView,item:NSMenuItem){
        self.web=web;menuItem=item;updateMenu()
    }
    private func updateMenu(){
        menuItem?.title=enabled ? (ready ? "关闭本机 AI 行内补全" : "关闭本机 AI 行内补全（加载中）") : "启用本机 AI 行内补全（实验）"
        menuItem?.state=enabled ? .on:.off
        if trusted(web){
            web?.evaluateJavaScript(ready ? "window.letterSemanticCompletion?.setReady(true)" : "window.letterSemanticCompletion?.setReady(false)",completionHandler:nil)
        }
    }
    // Never starts at app launch or on keystrokes; only explicit menu consent.
    // Existing model/runtime must be present. No install or alternate model.
    func toggle(window:NSWindow){
        if enabled{stop();return}
        guard window.attachedSheet==nil,trusted(web) else{return}
        guard let loaded=SemanticCompletionPolicy.load(Bundle.main.resourceURL),
              let config=LocalQwen.configuration(.qwen3) else{
            let alert=NSAlert()
            alert.messageText="本机 AI 行内补全暂不可用"
            alert.informativeText="此实验功能只使用已安装并核验的 Qwen3 1.7B（MLX）本机模型。请通过原模型管理功能主动准备；不会自动下载或切换。"
            alert.addButton(withTitle:"知道了");alert.beginSheetModal(for:window,completionHandler:nil);return
        }
        // An explicit once-per-session opt-in. The model remains loaded across
        // requests; inactivity terminates it and requires a fresh opt-in.
        policy=loaded
        let worker=config.script.deletingLastPathComponent().appendingPathComponent("completion.py")
        guard (try? worker.resourceValues(forKeys:[.isRegularFileKey]).isRegularFile)==true,
              (try? worker.resourceValues(forKeys:[.isSymbolicLinkKey]).isSymbolicLink)==false else {stop();return}
        let process=Process(),to=Pipe(),from=Pipe()
        process.executableURL=QwenConfiguration.sandbox
        process.arguments=["-p",QwenConfiguration.sandboxProfile,config.python.path,"-I","-B",worker.path,"--model-dir",config.model.path]
        process.environment=config.environment
        process.currentDirectoryURL=worker.deletingLastPathComponent()
        process.standardInput=to;process.standardOutput=from;process.standardError=FileHandle.nullDevice
        guard fcntl(to.fileHandleForWriting.fileDescriptor,F_SETNOSIGPIPE,1) != -1 else{stop();return}
        let token=UUID();epoch=token;enabled=true;ready=false;buffer.removeAll()
        child=process;input=to.fileHandleForWriting;output=from.fileHandleForReading
        output?.readabilityHandler={ [weak self] handle in
            let data=handle.availableData
            DispatchQueue.main.async { [weak self] in
                guard let self,self.epoch==token else{return}
                if data.isEmpty {self.stop()}else{self.receive(data)}
            }
        }
        process.terminationHandler={ [weak self] _ in
            DispatchQueue.main.async { [weak self] in
                guard let self,self.epoch==token else{return}
                self.stop()
            }
        }
        do{try process.run()}
        catch{stop();return}
        try? to.fileHandleForReading.close()
        try? from.fileHandleForWriting.close()
        updateMenu()
        // Model verification/load may take time. Fail closed if not ready;
        // no user's keystroke will launch another process.
        DispatchQueue.main.asyncAfter(deadline:.now()+60){[weak self] in
            guard let self,self.epoch==token,!self.ready else{return};self.stop()
        }
    }
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,
                               replyHandler:@escaping @MainActor @Sendable (Any?,String?)->Void){
        guard message.name=="letterSemantic",message.frameInfo.isMainFrame,
              message.webView===web,trusted(message.webView),
              let item=message.body as? [String:Any],let action=item["action"] as? String,
              let id=item["id"] as? String,SemanticCompletionPolicy.validID(id)
        else {replyHandler(NSNull(),nil);return}
        if action=="cancel",Set(item.keys)==Set(["action","id"]){
            cancel(id);replyHandler(true,nil);return
        }
        guard enabled,ready,pending==nil,action=="suggest",
              Set(item.keys)==Set(["action","id","kind","prefix"]),
              let kind=item["kind"] as? String,let prefix=item["prefix"] as? String,let policy
        else {replyHandler(NSNull(),nil);return}
        let choices=Set(policy.candidates(kind:kind,prefix:prefix))
        guard !choices.isEmpty else{replyHandler(NSNull(),nil);return}
        pending=Pending(id:id,choices:choices,reply:replyHandler)
        guard send(["id":id,"kind":kind,"prefix":prefix]) else{stop();return}
        let token=epoch
        // Do not block the editor, and do not reload on every cancelled
        // suggestion. A late answer releases the single active worker slot.
        DispatchQueue.main.asyncAfter(deadline:.now()+1.5){[weak self] in
            guard let self,self.epoch==token,self.pending?.id==id else{return};self.cancel(id)
        }
        // A single stuck token/kernel is a session failure, not an excuse to
        // spawn another model. Explicit opt-in is needed again.
        DispatchQueue.main.asyncAfter(deadline:.now()+5){[weak self] in
            guard let self,self.epoch==token,self.pending?.id==id else{return};self.stop()
        }
    }
    private func send(_ value:[String:String])->Bool{
        guard let input,let bytes=try? JSONSerialization.data(withJSONObject:value),bytes.count<=2047 else{return false}
        do {var line=bytes;line.append(10);try input.write(contentsOf:line);return true}
        catch{return false}
    }
    private func cancel(_ id:String){
        guard var current=pending,current.id==id,current.reply != nil else{return}
        let reply=current.reply;current.reply=nil;pending=current
        reply?(NSNull(),nil)
        if !send(["cancel":id]){stop()}
    }
    private func receive(_ data:Data){
        guard enabled,buffer.count+data.count<=4096 else{stop();return}
        buffer.append(data)
        while let newline=buffer.firstIndex(of:10){
            let line=Data(buffer.prefix(upTo:newline));buffer.removeSubrange(...newline)
            guard line.count<=2048,let item=try? JSONSerialization.jsonObject(with:line) as? [String:Any] else{stop();return}
            if !ready,Set(item.keys)==Set(["ready"]),let flag=item["ready"] as? NSNumber,
               CFGetTypeID(flag)==CFBooleanGetTypeID(),flag.boolValue {
                ready=true;updateMenu();continue
            }
            guard ready,Set(item.keys)==Set(["id","suffix"]),let id=item["id"] as? String,
                  let current=pending,current.id==id else {stop();return}
            pending=nil
            if item["suffix"] is NSNull {current.reply?(NSNull(),nil);continue}
            guard let suffix=item["suffix"] as? String,current.choices.contains(suffix) else{
                current.reply?(NSNull(),nil);stop();return
            }
            current.reply?(suffix,nil)
        }
    }
    func stop(){
        epoch=UUID();enabled=false;ready=false
        let reply=pending?.reply;pending=nil;reply?(NSNull(),nil)
        output?.readabilityHandler=nil
        try? input?.close();try? output?.close();input=nil;output=nil
        if let child,child.isRunning{_ = Darwin.kill(child.processIdentifier,SIGKILL)}
        child=nil;buffer.removeAll();policy=nil;updateMenu()
    }
}
