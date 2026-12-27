import Foundation
import Dispatch
@main struct NativeFunctionPolicyTest {
    struct Input:Decodable {let id:String;let command:String;let expected:String?;let immediate:Bool}
    static func main() throws {
        // Distinguish refusing the operation from narrowing what it may do.
        for (text, route) in [("请检查当前公文，不要修改原文", LocalFunctionRoute.check),
                              ("向上级汇报进度，不要求批复，用什么文种？", .templateReport),
                              ("查询当前台账的逾期数量", .past), ("统计当前台账中待跟进的函件数量", .waiting),
                              ("查看全台账有效发出数量", .sent)] {
            let request=LocalFunctionRequest(text)
            precondition(request?.immediate==route && request?.allowed==[route], text)
        }
        for text in [
            "无须检查当前公文","先别对当前公文做检查","不必对这份公文进行检查","暂不对当前文稿做复核",
            "不需要对这份文稿进行核对","请避免检查当前公文","无须推荐文种，准备汇报进度",
            "现在检查上一份公文","请检查当前文稿和其他文稿","现在检查其他公文",
            "查询目前记录逾期数量","统计现在的函件逾期数量",
            "统计当前函件的逾期数量","查询当前 的 联系函待跟进数量","统计当前记录已发出数量",
            "暂不检查当前公文","无需模型，汇报进度，请推荐文种","汇报进度，请推荐文种，无须借助本地 AI",
            "别让 Kimi 推荐文种，汇报进度","汇报进度，请推荐文种，禁用本机大模型",
            "请不要现在检查当前公文","请勿帮忙检查当前公文","请不要替我检查当前公文",
            "不 要 核对当前文稿","不要推荐模板，向上级汇报进度","请别再帮我推荐文种，汇报进度",
            "不要再帮忙推荐模板，我要汇报进度","我不想知道应该用什么文种，汇报进度",
            "请勿帮忙推荐文种，想申请设备","请不要现在推荐文种，我要汇报进度",
            "不用模型，汇报进度，请推荐文种","不要使用本地模型，汇报进度，请推荐文种",
            "不用本机 AI，汇报进度，请推荐文种","不要用本地 AI，汇报进度，请推荐文种",
            "汇报进度，请推荐文种，不要用本地 AI"
        ] { precondition(LocalFunctionRequest(text)==nil, text) }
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
