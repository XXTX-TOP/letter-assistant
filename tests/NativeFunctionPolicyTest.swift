import Foundation
import Dispatch
@main struct NativeFunctionPolicyTest {
    struct Input:Decodable {let id:String;let command:String;let expected:String?;let immediate:Bool}
    // Keep the 90-case report stable. These focused edge cases exercise the
    // same production parser and page reply checks without WebKit or a model.
    static func checkLedger() {
        let positives:[(String,LocalFunctionRoute)] = [
            ("请按类别向上级汇报工作，推荐文种", .templateReport),
            ("请按级别向上级汇报工作，推荐文种", .templateReport),
            ("拟向上级汇报别的项目进展，推荐文种", .templateReport),
            ("项目无需延期。请向上级汇报工作，推荐文种", .templateReport),
            ("本次会议不必延期，请推荐通知文种给各部门", .templateNotice),
            ("为避免故障，请检查当前公文", .check),
            ("为避免故障请检查当前公文", .check),
            ("请按类别推荐文种，拟向上级汇报工作", .templateReport),
            ("请按级别推荐文种，拟向上级汇报工作", .templateReport),
            ("帮我查一下发文台账里待跟进的有几条？", .waiting),
            ("请问全台账尚未跟进的函件总数是多少？", .waiting),
            ("请帮我统计一下台账里还剩多少条待跟进记录！", .waiting),
            ("统计逾期 未跟进数量，不修改任何记录。", .past),
            ("我想知道本机台账内超期未跟进的有几份", .past),
            ("请查查超出跟进期限未跟进的数量", .past),
            ("统计台账中逾期尚未跟进的函件数", .past),
            ("查看全部有效发出件数", .sent),
            ("台账里实际发出的有多少件？", .sent)
        ]
        for (text, route) in positives {
            let request=LocalFunctionRequest(text)
            precondition(request?.immediate==route && request?.allowed==[route], text)
        }
        for text in [
            "拟向上级汇报工作，禁止给出文种建议","不建议对当前公文进行检查",
            "先别对这份公文做检查，请继续等待","项目无需延期。请避免对当前公文做核对",
            "统计台账逾期数量，金额在1000至2000元之间","查询金额一千元以上的台账逾期数量",
            "先别对当前公文，做检查","先别，帮我检查当前公文","无需，对当前公文进行检查",
            "请避免，检查当前公文","汇报工作，无须给出文种建议",
            "请上级别推荐文种，拟向上级汇报工作","请通知上级别检查当前公文","请上级别对当前公文做检查",
            "无须检查当前公文","先别对当前公文做检查","不必对这份公文进行检查","暂不对当前文稿做复核",
            "不需要对这份文稿进行核对","请避免检查当前公文","无须推荐文种，准备汇报进度",
            "现在检查上一份公文","请检查当前文稿和其他文稿","现在检查其他公文",
            "查询目前记录逾期数量","统计现在的函件逾期数量",
            "统计已办和逾期","统计当前函件的逾期数量","查询当前 的 联系函待跟进数量",
            "检查当前公文和上一份公文","现在检查另一份文稿","不要 核对当前文稿",
            "无需模型，汇报进度，请推荐文种","汇报进度，请推荐文种，无须借助本地 AI",
            "别让 Kimi 推荐文种，汇报进度","汇报进度，请推荐文种，禁用本机大模型",
            "请不要现在检查当前公文","请勿帮忙检查当前公文","请不要替我检查当前公文","暂不检查当前公文",
            "不要用本地 AI，汇报进度，请推荐文种","汇报进度，请推荐文种，不要用本地 AI",
            "不要再帮忙推荐模板，我要汇报进度","我不想知道应该用什么文种，汇报进度",
            "请勿帮忙推荐文种，想申请设备","不用模型，汇报进度，请推荐文种",
            "不要使用本地模型，汇报进度，请推荐文种","不用本机 AI，汇报进度，请推荐文种",
            "不要推荐模板，向上级汇报进度","别检查当前公文","不要查询台账逾期数量","统计台账未逾期数量","统计本月台账逾期数量",
            "统计台账待跟进、逾期未跟进各有多少份","查询逾期未跟进，待跟进的数量",
            "统计台账逾期未跟进已发出数量","查询未超过跟进期限的记录数量",
            "查询逾期数量（仅本月）","统计示例项目台账有效发出数量","查询一栋待跟进数量",
            "统计台账非逾期数量","查一下还没发出的有几份","请统计已撤回的已发出记录",
            "统计有效发出数量，不含通知","查询台账逾期超过三天的数量","别统计逾期数",
            "查询台账未 逾期数量","统计待跟进数量，再发送给我","检查当前公文和查询逾 期数量"
        ] {
            precondition(LocalFunctionRequest(text)==nil, text)
        }
        func count(_ value:String, _ route:LocalFunctionRoute = .past)->String? {
            LocalFunctionRequest.checkedResult(["message":"本机台账 · 逾期：\(value) 份（按台账现有登记口径）。未读取文件正文、未登记或发送。"], for:route)
        }
        precondition(count("0") != nil && count("10000") != nil && count("1",.waiting)==nil)
        for value in ["-1","10001","1.0","01","未知",""] { precondition(count(value)==nil) }
        let reply=["message":"建议文种：报告。现有模板结构：示例。请在模板中心人工确认选择；当前文稿未改变。"]
        precondition(LocalFunctionRequest.checkedResult(reply,for:.templateReport)==reply["message"])
        precondition(LocalFunctionRequest.checkedResult(reply,for:.templateLetter)==nil)
        precondition(LocalFunctionRequest.checkedResult(["message":"未执行：不支持该功能或参数。"],for:.templateReport)==nil)
    }
    static func main() throws {
        checkLedger()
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
