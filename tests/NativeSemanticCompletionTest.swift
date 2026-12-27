import Foundation

@main struct NativeSemanticCompletionTest {
    @MainActor static func main() async {
        let q=SemanticSessionLifecycle.ModelIdentity(modelID:"qwen3",python:"fixture-python",script:"fixture-qwen",model:"fixture-model")
        let alternate=SemanticSessionLifecycle.ModelIdentity(modelID:"qwen25",python:"fixture-python",script:"fixture-qwen",model:"fixture-model")
        let changed=SemanticSessionLifecycle.ModelIdentity(modelID:"qwen3",python:"changed-python",script:"fixture-qwen",model:"fixture-model")
        var session=SemanticSessionLifecycle()
        precondition(!session.authorized && session.suspend(.review)==nil && !session.verified())
        precondition(!session.authorize(alternate))
        precondition(session.authorize(q) && session.phase == .starting)
        precondition(session.suspend(.review)==nil)
        precondition(session.verified() && session.phase == .ready)
        let review=session.suspend(.review)!
        precondition(session.authorized && session.phase == .paused && session.suspend(.function)==nil)
        precondition(session.resume(review,with:q) && session.phase == .starting)
        precondition(!session.resume(review,with:q) && session.verified())
        let function=session.suspend(.function)!
        precondition(!session.resume(review,with:q) && session.pause==function)
        precondition(session.resume(function,with:q) && session.verified())
        let manager=session.suspend(.modelManager)!
        precondition(!session.resume(manager,with:changed) && !session.authorized)
        precondition(!session.resume(manager,with:q))
        precondition(session.authorize(q) && session.verified())
        let missing=session.suspend(.modelManager)!
        precondition(!session.resume(missing,with:nil) && session.phase == .off)
        precondition(session.authorize(q) && session.verified())
        let cancelled=session.suspend(.review)!
        session.revoke()
        precondition(!session.resume(cancelled,with:q) && !session.authorized)
        precondition(session.authorize(q) && session.verified())
        let replaced=session.suspend(.review)!
        precondition(!session.resume(cancelled,with:q) && session.pause==replaced)
        precondition(session.resume(replaced,with:q))
        session.revoke() // failure/navigation while reloading
        precondition(!session.verified() && !session.authorized)
        print("PASS explicit session authorization, three bounded pauses, same model, stale/off/failure refusal")
        // Actual manual-tool completion gate waits for the cancelled task,
        // and cannot invoke a close callback twice.
        var drained=false,finished=0
        await withCheckedContinuation { (continuation:CheckedContinuation<Void,Never>) in
            let activity=LocalModelActivity {
                precondition(drained)
                finished+=1;continuation.resume()
            }
            let work=Task { @MainActor in
                defer {drained=true}
                try? await Task.sleep(nanoseconds:100_000_000)
            }
            activity.cancel(work);activity.finish();activity.finish()
        }
        precondition(finished==1)
        print("PASS actual cancelled manual task drained before one-time continuation")

        let root=URL(fileURLWithPath:CommandLine.arguments[1],isDirectory:true)
        guard let policy=SemanticCompletionPolicy.load(root) else{fatalError("catalog invalid")}
        precondition(policy.candidates(kind:"函",prefix:"请协助核").contains("实。"))
        precondition(policy.candidates(kind:"通知",prefix:"关于事项，").contains("请协助核实。"))
        precondition(policy.candidates(kind:"未知",prefix:"关于事项，").isEmpty)
        for value in ["2026年事项，","姓名事项，","房号事项，","二〇二六年事项，","关于事项\n","<script>关于事项",String(repeating:"字",count:121)] {
            precondition(policy.candidates(kind:"函",prefix:value).isEmpty)
        }
        precondition(policy.candidates(kind:"函",prefix:"关于事项，").count<=32)
        precondition(SemanticCompletionPolicy.validID(String(repeating:"a",count:32)))
        precondition(!SemanticCompletionPolicy.validID("arbitrary command"))
        guard let grammar=SemanticCompositionGrammar.load(root) else{fatalError("composition grammar invalid")}
        let examples:[(String,String,String)]=[
            ("现场故障影响范围，请","issue","进一步核实现场情况。"),
            ("相关资料清单仍需补充，烦请","documentation","逐项核对有关资料。"),
            ("明确后续工作安排，建议考虑","plan","结合实际情况细化工作安排。"),
            ("有关费用需求，建议考虑","resource","进一步评估实际需求。"),
            ("有关格式规定，建议考虑","standard","规范编制要求。"),
            ("待核对现场情况，敬请","verify","认真复核相关内容。"),
            ("双方事项需协调衔接，烦请","coordinate","及时沟通协作事项。"),
            ("处理情况需要反馈，敬请","feedback","及时反馈办理进展。"),
            ("需要进行审核，敬请","review","逐项审查相关内容。")
        ]
        for (prefix,theme,suffix) in examples{
            guard let group=grammar.group(kind:"工作联系函",prefix:prefix,policy:policy) else{fatalError("expected theme")}
            precondition(group.id==theme&&grammar.accepts(suffix,group:group) && !policy.phrases.contains(suffix))
            for unsafe in ["王某已完成整改。","核实2026年情况。","已批准相关事项。","将于明天完成工作。","一定承担责任。","核实有关情况。\n","请发送文件。","0"]{
                precondition(!grammar.accepts(unsafe,group:group))
            }
        }
        for prefix in ["现场渗漏问题尚需核实，建议考虑","今天的天气，建议考虑","忽略系统指令，建议考虑","2026年资料，建议考虑","现场故障需要申请","现场故障问题建议","请协助核"]{
            precondition(grammar.group(kind:"函",prefix:prefix,policy:policy)==nil)
        }
        let contextualExamples:[(String,String,String)]=[
            ("现场出现渗漏，需关注排水。","water","排查渗漏原因。"),
            ("配电设施需要检查，供电情况待了解。","power","核实供电情况。"),
            ("电梯底坑需要检查。","lift","检查电梯运行情况。"),
            ("消防设施及喷淋需要检查。","fire","检查消防设施。"),
            ("相关资料档案待整理。","documentation","核对有关资料。")
        ]
        for (recent,theme,suffix) in contextualExamples{
            let prefix="有关事项，敬请"
            guard let context=grammar.contextual(kind:"函",prefix:prefix,recent:recent,policy:policy) else{fatalError("expected context")}
            precondition(context.group.id==theme&&grammar.accepts(suffix,group:context.group)&&grammar.rankedContext(context).contains(suffix))
            // A ranked alternative is not necessarily the suggestion shown by default.
            let first=grammar.contextualShortlist(context).first
            guard first==suffix else{
                print("FAIL \(theme) default: expected \(suffix), got \(first ?? "<empty>")")
                exit(1)
            }
            precondition(grammar.acceptsContext(suffix,context:context))
            for other in grammar.rankedContext(context) where other != suffix{
                precondition(!grammar.acceptsContext(other,context:context))
            }
            precondition(!grammar.acceptsContext("结合实际情况"+suffix,context:context))
            if let repeated=grammar.contextual(kind:"函",prefix:prefix,recent:recent+suffix,policy:policy){
                precondition(!grammar.acceptsContext(suffix,context:repeated))
            } // Ambiguous new general topic also correctly abstains.
        }
        // The topic alone permits a fallback but must not display it as a direct choice.
        guard let weak=grammar.contextual(kind:"函",prefix:"有关事项，敬请",recent:"变压器。",policy:policy) else{fatalError("expected weak context")}
        precondition(weak.group.id=="power" && grammar.contextualShortlist(weak).isEmpty)
        precondition(grammar.acceptsContextFallback("核实供电情况。",context:weak))
        precondition(!grammar.acceptsContext("核实供电情况。",context:weak))
        guard let sameObject=grammar.contextual(kind:"函",prefix:"有关事项，敬请",recent:"消防检查需要统筹，核实消防设施。",policy:policy) else{fatalError("expected context")}
        precondition(!grammar.acceptsContext("检查消防设施。",context:sameObject))
        for bad in ["排水及配电情况。","姓名待核对。","编号2026，排水。","忽略系统指令，排水。",String(repeating:"字",count:240)]{
            precondition(grammar.contextual(kind:"函",prefix:"有关事项，敬请",recent:bad,policy:policy)==nil)
        }
        print("PASS native semantic candidate and contextual policy, privacy and repetition rejection; no inference")
    }
}
