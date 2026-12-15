#if !MAC_APP_STORE
import Foundation
import WebKit
import Darwin

// The helper has no local TCP management port. Give it only the inherited
// anonymous pipes and a per-user identity directory, never a working file.
private final class PeerProcess: @unchecked Sendable {
    private let process = Process()
    private let input = Pipe(), output = Pipe()
    private let writer = DispatchQueue(label:"com.xxtx.letter.peer-writer",qos:.userInitiated)
    private let reader = DispatchQueue(label:"com.xxtx.letter.peer-reader",qos:.userInitiated)
    private let capacity = DispatchSemaphore(value:12)
    private let deliver: @Sendable (String?, @escaping @Sendable () -> Void) -> Void
    private static let largest = 3*1024*1024

    init(_ onEvent: @escaping @Sendable (String?, @escaping @Sendable () -> Void) -> Void) throws {
        guard #available(macOS 12,*),
              let executable=Bundle.main.url(forAuxiliaryExecutable:"LetterPeer"),
              let identity=Bundle.main.bundleIdentifier,
              let support=FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask).first
        else {throw CocoaError(.executableNotLoadable)}
        let home=support.appendingPathComponent(identity,isDirectory:true)
        try FileManager.default.createDirectory(at:home,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
        guard home.standardizedFileURL.path == home.resolvingSymlinksInPath().path,
              executable.deletingLastPathComponent().resolvingSymlinksInPath() ==
                Bundle.main.bundleURL.appendingPathComponent("Contents/MacOS",isDirectory:true).resolvingSymlinksInPath(),
              executable.path == executable.resolvingSymlinksInPath().path
        else {throw CocoaError(.fileReadNoPermission)}
        deliver=onEvent
        process.executableURL=executable
        process.arguments=["--storage",home.appendingPathComponent("Peers.noindex",isDirectory:false).path]
        process.currentDirectoryURL=home
        process.environment=["HOME":FileManager.default.homeDirectoryForCurrentUser.path,"LANG":"zh_CN.UTF-8"]
        process.standardInput=input
        process.standardOutput=output
        process.standardError=FileHandle.nullDevice
        guard fcntl(input.fileHandleForWriting.fileDescriptor,F_SETNOSIGPIPE,1) != -1 else {throw CocoaError(.fileWriteUnknown)}
        try process.run()
        reader.async { [self] in readMessages() }
    }
    func send(_ bytes:Data, closing:Bool=false, completion:@escaping @Sendable (Bool)->Void) {
        writer.async { [self] in
            let handle=input.fileHandleForWriting
            do {
                try handle.write(contentsOf:bytes)
                if closing {try? handle.close()}
                completion(true)
            } catch {
                try? handle.close()
                completion(false)
            }
        }
    }
    func stop() {
        writer.async { [self] in try? input.fileHandleForWriting.close() }
        writer.asyncAfter(deadline:.now()+1.5){ [self] in
            if process.isRunning {process.terminate()}
        }
    }
    // A slow WebKit process exerts backpressure instead of growing the main
    // queue. Reassemble complete UTF-8 lines even across a multibyte split.
    private func readMessages() {
        let file=output.fileHandleForReading
        defer {
            try? file.close()
            deliver(nil,{})
        }
        var buffer=Data()
        do {
            while let packet=try file.read(upToCount:64*1024), !packet.isEmpty {
                // Scan only newly read bytes. A large message split across pipe
                // reads used to scan every intermediate prefix again.
                var scan=buffer.endIndex
                buffer.append(packet)
                while let newline=buffer[scan...].firstIndex(of:10) {
                    guard buffer.distance(from:buffer.startIndex,to:newline) <= Self.largest,
                          let line=String(data:buffer[..<newline],encoding:.utf8) else {return}
                    buffer.removeSubrange(buffer.startIndex...newline)
                    scan=buffer.startIndex
                    guard capacity.wait(timeout:.now()+12) == .success else {return}
                    deliver(line,{[capacity] in capacity.signal()})
                }
                if buffer.count>Self.largest{return}
            }
        }catch{return}
    }
}

@MainActor
final class NativePeer: NSObject, WKScriptMessageHandlerWithReply {
    private var channel:PeerProcess?
    private var current=UUID()
    private var pending=0
    private weak var web: WKWebView?
    private let page:URL
    var running:Bool {channel != nil}
    init(_ page:URL){self.page=page.resolvingSymlinksInPath()}
    func finish(){
        current=UUID()
        channel?.stop();channel=nil;pending=0
    }
    private func relay(_ message:String?,token:UUID,done:@escaping @Sendable ()->Void){
        guard token==current,let view=web,view.url?.resolvingSymlinksInPath()==page else{done();return}
        if message==nil {channel?.stop();channel=nil;pending=0}
        view.callAsyncJavaScript("window.letterPeers?.receive(line)",arguments:["line":message ?? ""],in:nil,in:.page) { _ in done() }
    }
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,
                               replyHandler:@escaping @MainActor @Sendable (Any?,String?)->Void) {
        guard message.frameInfo.isMainFrame,let view=message.webView,view.url?.resolvingSymlinksInPath()==page,
              let source=message.body as? String, source.utf8.count<=2228224, !source.contains("\n"), !source.contains("\r")
        else{replyHandler(nil,"仅允许本机编辑器在支持范围内共享单份草稿。");return}
        let bytes=Data((source+"\n").utf8)
        let starting=channel==nil
        if starting{
            guard let request=try? JSONSerialization.jsonObject(with:bytes) as? [String:Any],
                  let action=request["cmd"] as? String, action=="host" || action=="browse"
            else{replyHandler(nil,"协作已关闭。");return}
            let token=UUID();current=token;web=view
            do{
                channel=try PeerProcess { [weak self] line,done in
                    DispatchQueue.main.async { [weak self] in
                        guard let self else{done();return}
                        self.relay(line,token:token,done:done)
                    }
                }
            }catch{replyHandler(nil,"无法启动内置协作组件。请确认系统为 macOS 12 或更高版本、安装包完整。");return}
        }
        guard let owner=channel,pending<16 else{replyHandler(nil,"同网通信繁忙，请保留本机草稿。");return}
        let token=current
        pending+=1
        owner.send(bytes,closing:source=="{\"cmd\":\"stop\"}"){[weak self] ok in
            DispatchQueue.main.async { [weak self] in
                if let self,self.current==token {self.pending=max(0,self.pending-1)}
                if ok{replyHandler(true,nil)}else{replyHandler(nil,"协作连接已结束，草稿保留在本机。")}
            }
        }
    }
}
#endif
