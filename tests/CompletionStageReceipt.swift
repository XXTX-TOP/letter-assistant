// Concatenate after NativeSemanticCompletion.swift, as in native.sh.
// Empty pipes and bundled public policy only. Never creates a WebKit view.
@main struct CompletionStageReceipt {
    @MainActor static func main() { NativeSemanticCompletion.checkStageReceipts() }
}
extension NativeSemanticCompletion {
    static func checkStageReceipts() {
        let fixture=SemanticSessionLifecycle.ModelIdentity(modelID:"qwen3",python:"fake",script:"fake",model:"fake")
        let root=URL(fileURLWithPath:"local_ai")
        let bridge=NativeSemanticCompletion(page:root)
        let id=String(repeating:"b",count:32)
        let pipe=Pipe()
        let good:[Any]=[1,12,42,177,-1,306,0,0]
        let measured=StageReceipt()
        precondition(measured.read(good,route:1,selected:true))
        precondition(!measured.read(good,route:3,selected:true))
        precondition(!measured.read(good,route:1,selected:false))
        for bad in [[true,12,42,177,-1,306,0,0] as [Any],[1,12,42,177,10,306,0,0],
                    [1,12,42,-1,12,306,0,0],[1,12,42,15,12,306,0,"not a receipt"],
                    [1,12,42,999,12,306,0,0],good+[92]] {
            precondition(!measured.read(bad,route:1,selected:true))
        }
        precondition(bridge.session.authorize(fixture) && bridge.session.verified())
        bridge.policy=SemanticCompletionPolicy.load(root)
        bridge.compositionGrammar=SemanticCompositionGrammar.load(root)
        bridge.input=pipe.fileHandleForWriting
        var results=[String]()
        func roundtrip(_ stages:[Any]) {
            let proof=StageReceipt()
            bridge.handle(["action":"suggest","kind":"函","id":id,"prefix":"请协助核"],receipt:proof) { result,error in
                precondition(error==nil);results.append(result as? String ?? "-")
            }
            precondition(bridge.pending != nil && proof.nativeWait >= 0)
            var line=try! JSONSerialization.data(withJSONObject:["id":id,"suffix":"实。","stages":stages])
            line.append(10)
            bridge.consume(line)
            precondition(bridge.pending==nil)
        }
        roundtrip(good)
        precondition(results==["实。"] && bridge.ready)
        roundtrip(good+[0])
        precondition(results==["实。","-"] && !bridge.ready)
        print("PASS synthetic staged native receipt, timing bounds, route, rejection and teardown")
    }
}
