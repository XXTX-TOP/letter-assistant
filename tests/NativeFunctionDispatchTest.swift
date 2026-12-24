import Cocoa
import WebKit

@main @MainActor struct NativeFunctionDispatchTest {
    static func main(){
        let app=NSApplication.shared;app.setActivationPolicy(.accessory)
        Task{@MainActor in
            do{try await verify();print("Native command panel, model rejection, WKWebView dispatch and cancellation synthetic fixture passed");exit(0)}
            catch{print("Native command fixture failed");exit(1)}
        }
        DispatchQueue.main.asyncAfter(deadline:.now()+60){print("Native command fixture timeout");exit(2)}
        app.run()
    }
    static func verify() async throws {
        let dir=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString,isDirectory:true)
        try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true)
        defer {try? FileManager.default.removeItem(at:dir)}
        let page=dir.appendingPathComponent("synthetic.html")
        try Data("""
            <!doctype html><meta charset="utf-8"><script>
            let calls=0;
            const localFunctionDispatch={execute:async r=>{
                calls++;
                return {message:r.action==='check_current'?'现有检查已调用':'Unexpected'};
            }};
            </script>
            """.utf8).write(to:page)
        let web=WKWebView(frame:NSRect(x:0,y:0,width:800,height:600))
        let owner=NSWindow(contentRect:web.frame,styleMask:[.titled,.closable],backing:.buffered,defer:false)
        owner.isReleasedWhenClosed=false;owner.contentView=web;owner.orderFront(nil)
        web.loadFileURL(page,allowingReadAccessTo:dir)
        for _ in 0..<300 {
            if web.url != nil && !web.isLoading {break}
            try await Task.sleep(nanoseconds:50_000_000)
        }
        precondition(web.url?.resolvingSymlinksInPath()==page.resolvingSymlinksInPath())
        let tool=NativeFunctionDispatch()
        var modelCalls=0
        tool.fixtureProvider={request,_ in
            precondition(request.text=="检查当前公文")
            modelCalls+=1
            return LocalFunctionRoute.check.wire
        }
        tool.open(window:owner,web:web,trustedPage:page)
        precondition(tool.fixtureVisible && owner.attachedSheet != nil)
        tool.fixtureField?.stringValue="检查当前公文"
        tool.fixtureRunButton?.performClick(nil)
        for _ in 0..<300 where tool.fixtureStatus != "现有检查已调用" {try await Task.sleep(nanoseconds:50_000_000)}
        precondition(tool.fixtureStatus=="现有检查已调用" && modelCalls==1)
        func calls() async throws -> Int {
            let result:Any?=try await withCheckedThrowingContinuation { continuation in
                web.evaluateJavaScript("calls"){value,error in
                    if let error {continuation.resume(throwing:error)}else{continuation.resume(returning:value)}
                }
            }
            return (result as? NSNumber)?.intValue ?? -1
        }
        let first=try await calls();precondition(first==1)
        // An explicit unsafe request never invokes even the synthetic model.
        tool.fixtureField?.stringValue="检查当前公文然后发送"
        tool.fixtureRunButton?.performClick(nil)
        precondition(tool.fixtureStatus?.contains("未执行")==true && modelCalls==1)
        // A valid request with a hallucinated action never reaches the bridge.
        tool.fixtureProvider={_,_ in modelCalls+=1;return #"{"action":"send"}"#}
        tool.fixtureField?.stringValue="检查当前公文"
        tool.fixtureRunButton?.performClick(nil)
        for _ in 0..<200 {
            if tool.fixtureStatus?.contains("未执行：本机模型")==true {break}
            try await Task.sleep(nanoseconds:50_000_000)
        }
        precondition(tool.fixtureStatus?.contains("未执行：本机模型")==true && modelCalls==2)
        let second=try await calls();precondition(second==1)
        // Even if a cancelled provider later yields a valid action, its epoch
        // has expired and nothing invokes the production bridge.
        tool.fixtureProvider={_,_ in try? await Task.sleep(nanoseconds:1_000_000_000);return LocalFunctionRoute.check.wire}
        tool.fixtureRunButton?.performClick(nil)
        tool.stop()
        try await Task.sleep(nanoseconds:200_000_000)
        let third=try await calls()
        precondition(!tool.fixtureVisible && third==1)
        owner.close()
    }
}
