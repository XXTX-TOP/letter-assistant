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
        // Use the shipped JS dispatcher and counting rules. Only the backing
        // store, document controls and template catalog are synthetic.
        let register=try String(contentsOfFile:"src/register.js",encoding:.utf8)
        let preflight=try String(contentsOfFile:"src/preflight.js",encoding:.utf8)
        let start=preflight.range(of:"const localFunctionDispatch=")!.lowerBound
        try Data("""
            <!doctype html><meta charset="utf-8"><body><script>
            const letterTools={};
            \(register)
            const filing={summary:async()=>[
                {kind:'函',sent:true,due:'2000-01-01'},
                {kind:'函',sent:true},
                {kind:'函',sent:true,replied:true},
                {kind:'函',sent:true,withdrawn:true},
                {kind:'函'}
            ]};
            const dispatchHub={}, $=()=>({onclick:async()=>{}});
            const documentCatalog={items:new Map()};
            \(preflight[start...])
            let calls=0;
            const execute=localFunctionDispatch.execute;
            localFunctionDispatch.execute=async r=>{
                calls++;
                return await execute(r);
            };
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
        let reviewChoice=UserDefaults.standard.string(forKey:"localAI.lastProvider")
        let tool=NativeFunctionDispatch()
        var modelCalls=0
        tool.open(window:owner,web:web,trustedPage:page)
        precondition(tool.fixtureVisible && owner.attachedSheet != nil)
        let checked="已调用现有排版与内容检查。关闭此窗口后查看编辑器的检查结果；不等同于审批或签发。"
        tool.fixtureField?.stringValue="检查当前公文"
        // No injected provider and no model availability required: actual
        // native deterministic route must invoke the existing readonly bridge.
        tool.fixtureRunButton?.performClick(nil)
        for _ in 0..<300 where tool.fixtureStatus != checked {try await Task.sleep(nanoseconds:50_000_000)}
        precondition(tool.fixtureStatus==checked && modelCalls==0)
        func calls() async throws -> Int {
            let result:Any?=try await withCheckedThrowingContinuation { continuation in
                web.evaluateJavaScript("calls"){value,error in
                    if let error {continuation.resume(throwing:error)}else{continuation.resume(returning:value)}
                }
            }
            return (result as? NSNumber)?.intValue ?? -1
        }
        let direct=try await calls();precondition(direct==1)
        // Test-only provider injection retains the existing protocol, model
        // rejection and cancellation coverage; production never overrides
        // a known deterministic action.
        tool.fixtureProvider={request,_ in
            precondition(request.text=="检查当前公文")
            modelCalls+=1
            return LocalFunctionRoute.check.wire
        }
        tool.fixtureRunButton?.performClick(nil)
        for _ in 0..<300 where tool.fixtureStatus != checked {try await Task.sleep(nanoseconds:50_000_000)}
        precondition(tool.fixtureStatus==checked && modelCalls==1)
        let first=try await calls();precondition(first==2)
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
        let second=try await calls();precondition(second==2)
        // A genuinely weak, single template purpose cannot be redirected by
        // a syntactically valid but different model route.
        tool.fixtureProvider={request,_ in
            precondition(request.immediate==nil && request.allowed==Set([.templateReport]))
            modelCalls+=1;return LocalFunctionRoute.templateLetter.wire
        }
        tool.fixtureField?.stringValue="汇报工作进展，请推荐文种"
        tool.fixtureRunButton?.performClick(nil)
        for _ in 0..<200 {
            if tool.fixtureStatus?.contains("未执行：本机模型")==true {break}
            try await Task.sleep(nanoseconds:50_000_000)
        }
        precondition(tool.fixtureStatus?.contains("未执行：本机模型")==true && modelCalls==3)
        let rejected=try await calls();precondition(rejected==2)
        // No fallback to a model or an unfiltered query for unsupported requests.
        tool.fixtureProvider={_,_ in preconditionFailure("Ambiguous archive request reached a provider")}
        for command in [
            "统计台账逾期数量，金额在1000至2000元之间","查询金额一千元以上的台账逾期数量",
            "统计台账逾期数量，金额在1000至2000元之间","查询金额一千元以上的台账逾期数量",
            "查询目前记录逾期数量","统计现在的函件逾期数量",
            "不要查询台账逾期数量","统计台账未逾期数量","统计台账待跟进、逾期未跟进各有多少份",
            "统计本月台账逾期数量","统计台账逾期未跟进、待跟进数量","统计台账待跟进和逾期数量",
            "查询台账未超过跟进期限的记录数量","统计台账逾期数量（仅本月）","请统计示例项目台账有效发出数量"
        ] {
            tool.fixtureField?.stringValue=command
            tool.fixtureRunButton?.performClick(nil)
            let message=tool.fixtureStatus ?? ""
            precondition(message.hasPrefix("未执行") && message.contains("只选一项") && message.contains("筛选"))
            let after=try await calls()
            precondition(after==rejected && tool.fixtureRunButton?.isEnabled==true)
        }
        for command in ["统计已办和逾期","统计当前函件的逾期数量","检查当前公文和上一份公文",
                        "拟向上级汇报工作，禁止给出文种建议","不建议对当前公文进行检查",
                        "拟向上级汇报工作，禁止给出文种建议","不建议对当前公文进行检查",
                        "无须推荐文种，准备汇报进度","不必对这份公文进行检查","现在检查上一份公文",
                        "无需模型，汇报进度，请推荐文种","汇报进度，请推荐文种，无须借助本地 AI",
                        "别让 Kimi 推荐文种，汇报进度","汇报进度，请推荐文种，禁用本机大模型",
                        "请不要现在检查当前公文","不要再帮忙推荐模板，我要汇报进度",
                        "不要使用本地模型，汇报进度，请推荐文种","不用模型，汇报进度，请推荐文种",
                        "现在检查另一份文稿","不要 核对当前文稿","不要推荐模板，向上级汇报进度"] {
            tool.fixtureField?.stringValue=command
            tool.fixtureRunButton?.performClick(nil)
            precondition(tool.fixtureStatus?.hasPrefix("未执行")==true && tool.fixtureRunButton?.isEnabled==true)
            let after=try await calls()
            precondition(after==rejected && tool.fixtureConfirmed==nil)
            precondition(UserDefaults.standard.string(forKey:"localAI.lastProvider")==reviewChoice)
        }
        // Check the exact route received by WebKit, response and call count.
        tool.fixtureProvider=nil
        let counts=[("查询台账逾期数量","逾期：1"),("请统计台账待跟进数量","待跟进：2"),
                    ("统计台账逾期未跟进数量","逾期：1"),("统计有效发出数量","有效发出：3")]
        for (index, pair) in counts.enumerated() {
            let expected="本机台账 · "+pair.1+" 份（按台账现有登记口径）。未读取文件正文、未登记或发送。"
            tool.fixtureField?.stringValue=pair.0
            tool.fixtureRunButton?.performClick(nil)
            for _ in 0..<200 where tool.fixtureStatus != expected {try await Task.sleep(nanoseconds:50_000_000)}
            let after=try await calls()
            precondition(tool.fixtureStatus==expected && after==rejected+index+1 && modelCalls==3)
        }
        tool.fixtureField?.stringValue="汇报工作进展，请推荐文种"
        precondition(tool.fixtureConfirmed==nil)
        // A weak request with a valid response remembers only its own choice.
        tool.fixtureBackend?.selectItem(at:LocalAIBackend.qwen3.rawValue)
        tool.fixtureProvider={request,backend in
            precondition(request.immediate==nil && backend == .qwen3)
            return LocalFunctionRoute.templateReport.wire
        }
        // A supported route can still fail in the editor (missing template).
        tool.fixtureRunButton?.performClick(nil)
        for _ in 0..<200 where tool.fixtureRunButton?.isEnabled != true {
            try await Task.sleep(nanoseconds:50_000_000)
        }
        precondition(tool.fixtureConfirmed==nil && tool.fixtureStatus?.contains("未返回有效结果")==true)
        try await withCheckedThrowingContinuation { (continuation:CheckedContinuation<Void,Error>) in
            web.evaluateJavaScript("documentCatalog.items.set('报告',{name:'报告',guide:'合成结构'}); true"){_,error in
                if let error {continuation.resume(throwing:error)} else {continuation.resume()}
            }
        }
        tool.fixtureRunButton?.performClick(nil)
        for _ in 0..<200 where tool.fixtureConfirmed==nil {
            try await Task.sleep(nanoseconds:50_000_000)
        }
        precondition(tool.fixtureConfirmed == .qwen3)
        precondition(tool.fixtureStatus=="建议文种：报告。现有模板结构：合成结构。请在模板中心人工确认选择；当前文稿未改变。")
        let routed=try await calls();precondition(routed==rejected+counts.count+2)
        tool.fixtureBackend?.selectItem(at:LocalAIBackend.qwen25.rawValue)
        // Even if a cancelled provider later yields a valid action, its epoch
        // has expired and nothing invokes the production bridge.
        tool.fixtureProvider={_,_ in try? await Task.sleep(nanoseconds:1_000_000_000);return LocalFunctionRoute.templateReport.wire}
        tool.fixtureRunButton?.performClick(nil)
        tool.stop()
        try await Task.sleep(nanoseconds:200_000_000)
        let third=try await calls()
        precondition(!tool.fixtureVisible && third==routed && tool.fixtureConfirmed == .qwen3)
        precondition(UserDefaults.standard.string(forKey:"localAI.lastProvider")==reviewChoice)
        owner.close()
    }
}
