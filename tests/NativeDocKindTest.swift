import Cocoa
import CoreML

@main @MainActor struct NativeDocKindChecks {
    static func main(){
        let app=NSApplication.shared;app.setActivationPolicy(.accessory)
        Task{@MainActor in
            do{try await verify();print("Core ML actual CPU/default inference, Accelerate equivalence, abstention, and native template recommendation passed");exit(0)}
            catch{print("Native document kind fixture failed:",error);exit(1)}
        }
        DispatchQueue.main.asyncAfter(deadline:.now()+60){print("Document kind fixture timeout");exit(2)}
        app.run()
    }
    static func verify()async throws{
        let config=URL(fileURLWithPath:CommandLine.arguments[1])
        let model=URL(fileURLWithPath:CommandLine.arguments[2])
        let parsed=try DocKindConfig.load(config)
        let fixtures:[(String,Int,String?)]=[
            ("拟申请增加专项经费，请予批准。",1,"请示"),
            ("汇报工作进展、存在问题和下一步安排。",1,"报告"),
            ("定于周五召开会议，请各部门按时参加。",2,"通知"),
            ("商请贵单位协助提供资料，盼复。",3,"函"),
            ("请予批准，同时汇报。",1,nil),
            ("请予批准",3,nil),
            ("今天天气很好",0,nil)
        ]
        for (text,relationship,expected) in fixtures{
            let (input,_)=parsed.vector(text,relation:relationship)
            precondition(parsed.scalar(input)==parsed.accelerated(input))
            let modes:[MLComputeUnits]=[.cpuOnly,.all]
            for units in modes{
                // Fail rather than count fallback as successful actual Core ML.
                let raw=try DocKindEngine.core(input,modelURL:model,units:units)
                precondition(zip(raw,parsed.scalar(input)).allSatisfy{abs($0.0-$0.1)<0.0001})
                let recommendation=try DocKindEngine.recommend(text,relation:relationship,configURL:config,modelURL:model,units:units)
                precondition(recommendation.backend == .coreML && recommendation.label==expected)
            }
        }
        let fallback=try DocKindEngine.recommend("商请贵单位协助提供资料",relation:3,configURL:config,modelURL:nil)
        precondition(fallback.label=="函" && fallback.backend == .accelerate)
        do{_=try DocKindEngine.recommend(String(repeating:"字",count:4001),relation:0,configURL:config,modelURL:model);fatalError("oversize accepted")}
        catch{/* expected */}
        let owner=NSWindow(contentRect:NSRect(x:0,y:0,width:800,height:620),styleMask:[.titled,.closable],backing:.buffered,defer:false)
        owner.isReleasedWhenClosed=false;owner.orderFront(nil)
        let tool=NativeDocKind(configURL:config,modelURL:model)
        let menu=NSMenu(),command=tool.add(to:menu,owner:owner)
        precondition(command.title=="本机文种推荐…" && NSApp.sendAction(command.action!,to:command.target,from:command))
        precondition(tool.fixtureVisible && owner.isVisible)
        tool.fixtureText?.string="定于周五召开会议，请各部门按时参加。"
        tool.fixtureRelation?.selectItem(at:2)
        tool.fixtureAnalyze?.performClick(nil)
        for _ in 0..<300 where tool.fixtureBackend==nil {try await Task.sleep(nanoseconds:50_000_000)}
        precondition(tool.fixtureBackend == .coreML && tool.fixtureResult?.contains("建议文种：通知")==true)
        precondition(tool.fixtureResult?.contains("不会自动切换")==true)
        // Cancellation/close invalidate the in-flight job; no stale result.
        tool.fixtureText?.string="申请专项经费，请予批准。"
        tool.fixtureRelation?.selectItem(at:1)
        let button=tool.fixtureAnalyze!
        precondition(NSApp.sendAction(button.action!,to:button.target,from:button))
        tool.stop();try await Task.sleep(nanoseconds:300_000_000)
        precondition(!tool.fixtureVisible && tool.fixtureText==nil && tool.fixtureBackend==nil)
        owner.close()
    }
}
