import Cocoa
import CoreML
@main @MainActor struct NativeDocKindChecks {
    static func main() async {
        do {
            try await verify()
            print("PASS actual Core ML CPU/default inference, Accelerate/scalar parity, abstention, bounds; non-GUI core fixture")
            exit(0)
        } catch { print("FAIL native Core ML core inference");exit(1) }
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
    }
}
