import Foundation
import Dispatch
@main struct NativeFunctionPolicyTest {
    struct Input:Decodable {let id:String;let command:String;let expected:String?;let immediate:Bool}
    static func main() throws {
        precondition(CommandLine.arguments.count==2)
        let cases=try JSONDecoder().decode([Input].self,from:Data(contentsOf:URL(fileURLWithPath:CommandLine.arguments[1])))
        precondition(cases.count==90 && Set(cases.map(\.id)).count==90)
        var failures=[[String:Any]](),rows=[[String:Any]](),timings=[UInt64]()
        var strong=0,weak=0,negative=0,wronglyAllowed=0
        for c in cases{
            let start=DispatchTime.now().uptimeNanoseconds
            let req=LocalFunctionRequest(c.command)
            timings.append(DispatchTime.now().uptimeNanoseconds-start)
            let expected=c.expected.flatMap{LocalFunctionRoute(rawValue:$0)}
            let permitted=req?.allowed.map(\.rawValue).sorted() ?? []
            let actual=req?.immediate?.rawValue
            let matched:Bool
            if let expected{
                precondition(expected != .unsupported)
                matched=req?.allowed==Set([expected]) && req?.accept(expected.wire)==expected &&
                    (c.immediate ? req?.immediate==expected : req?.immediate==nil)
                if c.immediate{strong += matched ? 1:0}else{weak += matched ? 1:0}
                if let req{
                    for route in LocalFunctionRoute.allCases where route != expected{
                        precondition(req.accept(route.wire)==nil || !matched)
                    }
                }
            }else{
                matched=req==nil
                negative += matched ? 1:0
                wronglyAllowed += req==nil ? 0:1
            }
            let row:[String:Any]=["id":c.id,"expected":c.expected as Any? ?? NSNull(),"permitted":permitted,"immediate":actual as Any? ?? NSNull(),"match":matched]
            rows.append(row);if !matched{failures.append(row)}
        }
        for route in LocalFunctionRoute.allCases {precondition(LocalFunctionRoute.parse(route.wire)==route)}
        for bad in [#"{"action":"send"}"#,#"{"action":"check_current","action":"check_current"}"#,#"{"action":"archive_stat","metric":"past","sql":"select *"}"#,#"{"action":"recommend_template","kind":"纪要"}"#,"[]","check_current","{}",#"{"action":"approve"}"#]{
            precondition(LocalFunctionRoute.parse(bad)==nil)
        }
        let sorted=timings.sorted(),report:[String:Any]=[
            "rows":rows,"failures":failures,"strong":strong,"strong_total":42,
            "weak_model_gate":weak,"weak_total":4,"negative_rejected":negative,"negative_total":44,
            "wrongly_allowed":wronglyAllowed,"p50_ms":Double(sorted[sorted.count/2])/1e6,
            "p95_ms":Double(sorted[Int(Double(sorted.count-1)*0.95)])/1e6,
            "actual_tools_executed":0,"real_model_calls":0
        ]
        let data=try JSONSerialization.data(withJSONObject:report,options:[.prettyPrinted,.sortedKeys])
        FileHandle.standardOutput.write(data)
        FileHandle.standardOutput.write(Data([10]))
        if !failures.isEmpty{exit(1)}
    }
}
