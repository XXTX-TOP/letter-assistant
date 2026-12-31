import Foundation

// Only temporary fixture files. No Bundle.main changes or user preferences.
private func checkContinuationBundle() throws {
    let files=FileManager.default
    let root=files.temporaryDirectory.appendingPathComponent(UUID().uuidString,isDirectory:true)
    try files.createDirectory(at:root,withIntermediateDirectories:false)
    defer {try? files.removeItem(at:root)}
    let resources=root.appendingPathComponent("Resources",isDirectory:true)
    try files.createDirectory(at:resources,withIntermediateDirectories:false)
    let script=resources.appendingPathComponent("continuation.py")
    let stable="com.xxtx.letter-assistant",preview=stable+".preview"
    func worker(_ id:String,_ executable:String,_ personal:Bool=false)->URL? {
        var info:[String:Any]=["CFBundleIdentifier":id,"CFBundleExecutable":executable]
        if personal {info["LetterPersonalPreview"]=true}
        return ContinuationBundle.worker(info:info,resources:resources)
    }
    let shortlist=resources.appendingPathComponent("completion.py")
    try Data("synthetic".utf8).write(to:shortlist)
    precondition(worker(stable,"LetterAssistant")==nil && worker(preview,"LetterPreview")==nil)
    try Data().write(to:script)
    precondition(worker(stable,"LetterAssistant")==nil)
    try files.removeItem(at:script)
    try files.createSymbolicLink(at:script,withDestinationURL:shortlist)
    precondition(worker(stable,"LetterAssistant")==nil && worker(preview,"LetterPreview",true)==nil)
    try files.removeItem(at:script)
    try files.createDirectory(at:script,withIntermediateDirectories:false)
    precondition(worker(stable,"LetterAssistant")==nil)
    try files.removeItem(at:script)
    try Data("direct".utf8).write(to:script)
    precondition(worker(stable,"LetterAssistant")==script)
    precondition(worker(preview,"LetterPreview")==script && worker(preview,"LetterPreview",true)==script)
    precondition(worker(preview,"LetterAssistant")==nil && worker(stable,"LetterPreview")==nil)
    precondition(worker(stable,"LetterAssistant",true)==nil)
    precondition(worker(stable+".helper","LetterAssistant")==nil && worker(preview+".qa","LetterPreview")==nil)
    let info=["CFBundleIdentifier":stable,"CFBundleExecutable":"LetterAssistant"]
    precondition(ContinuationBundle.worker(info:nil,resources:resources)==nil)
    precondition(ContinuationBundle.worker(info:info,resources:nil)==nil)
    let link=root.appendingPathComponent("Alias",isDirectory:true)
    try files.createSymbolicLink(at:link,withDestinationURL:resources)
    precondition(ContinuationBundle.worker(info:info,resources:link)==nil)
    print("PASS stable and preview Qwen3 resource identity, missing, empty and redirected file rejection")
}

@main struct NativeSemanticCompletionTest {
    @MainActor static func main() async {
        // Independent native checks, including joins at the input boundary.
        precondition(!NativeSemanticCompletion.supportsPrediction)
        try! checkContinuationBundle()
        for (left,right) in [("请核实供电是否","恢复"), ("请核实供电是否恢","复"),
                             ("請核實是否恢","復"), ("请核查线路是否正","常"),
                             ("请核对读数是否","异常"), ("请核对信号是否异","常"),
                             ("请确认设备能否恢","复正常"), ("电梯是否恢复","正常"),
                             ("设备是否恢复正","常"), ("大厅气势恢","宏"),
                             ("请说明未恢复","的原因"), ("如实记录异常","情况")] {
            precondition(ContinuationPolicy.permitted(right,after:left))
        }
        for (left,right) in [("供水已恢","原"), ("广播尚未恢","常"), ("供电已经恢","时"),
                             ("供水是否恢","原"), ("设备未恢","復"), ("空调已恢","复"),
                             ("请核对","是否恢复"), ("请核实是","否恢复"),
                             ("请核实是否。供电恢","复"), ("请核实是否","恢复并验收通过"),
                             ("供电是否恢","复正常已交付"), ("能否","异常"),
                             ("请核对是否","验收通过"), ("请核对是否","审批通过"),
                             ("设备是否","已恢复"), ("是否","恢复三台"),
                             ("是否","恢复付款"), ("请核对是否","恢复银行卡"),
                             ("排查已恢原","到位"), ("风机已经恢常","完工"),
                             ("已恢未恢","常"), ("是否异常。水表是","否恢复"),
                             ("是否","正常并已验收"), ("是否","恢复审批通过"),
                             ("能否恢复","正常运行已确认"), ("请核实是否","异常并付款")] {
            precondition(!ContinuationPolicy.permitted(right,after:left))
        }
        for text in ["請核對門禁密碼", "銀行帳戶", "驗收結論", "負責人：甲某",
                     "手 機　號碼", "稅號", "請聯繫趙某"] {
            precondition(!ContinuationPolicy.allowed(text))
        }
        for text in ["請張貼安全提醒","請核對電梯維修紀錄"] {
            precondition(ContinuationPolicy.allowed(text))
        }
        for (left,right) in [("設備已恢","復"), ("设备未恢","復"), ("供電恢","复"),
                             ("工程驗收通","過"), ("資料仍","不齊全"), ("已確認","無誤"),
                             ("請核對銀行帳","戶"), ("聯絡","人"), ("會議紀錄","紀錄"),
                             ("請檢查記錄","记录")] {
            precondition(!ContinuationPolicy.permitted(right,after:left))
        }
        for (left,right) in [("請檢查","是否存在問題"), ("請核對","附件資料"),
                             ("如設備仍","無法啟動"), ("請進","一步核實"), ("請統","一安排"),
                             ("整理圖紙","與維護紀錄")] {
            precondition(ContinuationPolicy.permitted(right,after:left))
        }
        for input in ["门禁口令", "电话", "项目负责人", "值班长王某", "请联系赵某", "确认金额"] {
            precondition(!ContinuationPolicy.allowed(input))
        }
        for input in ["我","请张贴安全提示","关于消防管网的函","请核对门禁卡领用记录"] {
            precondition(ContinuationPolicy.allowed(input))
        }
        for (left,right) in [("消防值班","长陈某"),("工程部","李工"),("通知","欧阳"),("审查通","过"),
                             ("请协调","三台"),("本次已修","复"),("确认","确认"),("请","核对。")] {
            precondition(!ContinuationPolicy.permitted(right,after:left))
        }
        for (left,right) in [("值班","长安排"),("请张","贴提示"),("请核","对"),("请统","一安排")] {
            precondition(ContinuationPolicy.permitted(right,after:left))
        }
        for (left,right) in [
            ("现场核查电梯对讲信号仍", "不稳定"),
            ("设备台账管理不", "善"),
            ("设备台账管理不", "完善"),
            ("设备台账管理不", "力"),
            ("记录管理", "不到位"),
            ("档案管理不完", "善"),
            ("日常管理不", "严"),
            ("设备管理", "不健全"),
            ("档案管理仍", "不完善"),
            ("台账管理", "不当"),
            ("設備管理不", "當"),
            ("臺帳管理不", "嚴格"),
            ("台账登记不", "齐全"),
            ("设施台账填报不", "完整"),
            ("资料归档不", "完整"),
            ("设备管理", "不合规"),
            ("台账", "不健全"),
            ("设备台账", "管理不规范"),
            ("设备台账管", "理不规范"),
            ("台账管理", "不规范"),
            ("台账管理不", "规范"),
            ("台账管理不规", "范"),
            ("设备台账", "不规范"),
            ("設備臺帳", "管理不規範"),
            ("維保紀錄不規", "範"),
            ("設備登記", "不規範"),
            ("文书填报仍", "不规范"),
            ("档案归档", "不规范"),
            ("操作仍然不规", "范"),
            ("如实记录现有台账", "管理不规范"),
            ("若有疑问请反馈。台账", "管理不规范"),
            ("信号仍不稳", "定"),
            ("机组依然", "无法启动"),
            ("卷帘仍然无", "法使用"),
            ("现有资料尚", "不完整"),
            ("附图尚不", "齐全"),
            ("附图尚不", "齐"),
            ("本次巡检发", "现问题"),
            ("本次巡检发现", "的设备问题"),
            ("查出接头", "缺陷"),
            ("信号仍有", "问题"),
            ("电压仍有波", "动"),
            ("电压仍然有", "波动"),
            ("风机尚有", "异响"),
            ("现场检查发现异常后复查发现", "问题"),
            ("风机仍有异", "响"),
            ("查出问题后又发现", "设备缺陷"),
            ("是否完整请核实。阀门仍", "无法使用"),
            ("本次巡查发现设备问", "题"),
            ("请如实记录现场发现", "设备问题"),
            ("电压仍", "不稳"),
            ("请按期补齐资料。附表尚不", "全"),
            ("请说明情况。配电柜出现", "异响"),
            ("本次排查发现", "部分设备损坏"),
            ("请如实记录现场查出", "安全隐患"),
            ("本次巡检发现", "部分区域存在安全隐患"),
            ("本次巡检发现公共区域照明", "系统存在部分灯具损坏"),
            ("巡查发现外墙存在安", "全隐患"),
            ("查出消防隐", "患"),
            ("发现设备损", "坏"),
            ("本次核查发现", "开关失灵"),
            ("管线出现", "渗漏"),
            ("库房存在", "火灾风险"),
            ("请核实是否漏报。现场查出", "重大隐患"),
            ("前段如发现问题，现有机组出现", "破损"),
            ("发现隐患后又发现", "门锁损坏"),
            ("本批移交附件", "齐备"),
            ("本批移交附件齐", "备"),
            ("本批移交附件齐", "套"),
            ("本批移交附件齐", "整"),
            ("本批移交附件齐", "了"),
            ("移交資料不齊", "全"),
            ("工程档案", "齐套"),
            ("本次报送的文件", "齐了"),
            ("设备验收清", "单齐整"),
            ("请核实是否到场。交接附件齐", "套"),
            ("移交文件仍不", "齐套"),
            ("本次附件齐", "套并已验收"),
            ("本批移交附", "件齊備"),
            ("本期维保台账", "确有缺失"),
            ("本期維保臺帳確有缺", "失"),
            ("本期维保台账确", "有缺漏"),
            ("本期维保台账", "齐全"),
            ("请问开会时间。移交附件", "齐备吗"),
            ("请核实是否存在问题。附件", "齐备"),
            ("请问本批附件", "缺失"),
            ("移交附件", "缺失吗"),
            ("本批移交附件", "齐备并验收通过"),
            ("请问本批附件缺", "失吗设备已验收"),
            ("请核实是否存在设备附件缺", "失并已确认"),
            ("请问附件缺失吗。核查资料", "齐全"),
            ("档案中有消防水泵运行记录", "缺失"),
            ("设备运行记", "录缺失"),
            ("附件缺", "失"),
            ("维修台账仍", "有缺漏"),
            ("月度检查报", "告遗失"),
            ("登記紀錄", "遺失"),
            ("相關資料部分", "丟失"),
            ("核查发现文件", "缺失"),
            ("请核实是否漏报。会议纪要附件", "缺失"),
            ("本次归档资料", "缺少"),
            ("现场不存", "在风险")
        ] {
            precondition(!ContinuationPolicy.permitted(right,after:left))
        }
        for (left,right) in [
            ("请核实信号是否仍", "不稳定"),
            ("请核实设备管理是否", "完善"),
            ("请核对是否存在", "管理不善"),
            ("如发现设备管理", "不到位"),
            ("若台账管理", "不完善"),
            ("避免台账管理", "不善"),
            ("请列出管理不完善", "的事项"),
            ("设备台账管理不", "同于"),
            ("设备台账管理不", "等于"),
            ("管理不", "应仅"),
            ("请完善设备台账", "管理"),
            ("设备信息", "管理办法"),
            ("台账管理", "不受影响"),
            ("若台账管理", "不當"),
            ("台账登记", "不要求"),
            ("应按规范", "操作"),
            ("请说明管理", "情况"),
            ("设备台账", "管理"),
            ("设备台账", "数据"),
            ("设备台账", "更新"),
            ("设备台账", "管理规范"),
            ("请核实台账管理是否", "规范"),
            ("请核对是否存在", "管理不规范"),
            ("若设备台账", "管理不规范"),
            ("请防止台账", "管理不规范"),
            ("请排查", "登记不规范"),
            ("台账管理不规范", "的原因"),
            ("记录不规范的", "事项"),
            ("請留意設備", "登記規範"),
            ("设备台账管理不", "仅涉及"),
            ("请说明", "规范管理要求"),
            ("若电压仍有", "波动"),
            ("请核对电压是否依然有", "波动"),
            ("如地库发现", "问题"),
            ("如资料尚不", "完整"),
            ("为避免出现", "问题"),
            ("如何发现", "问题"),
            ("请预防本地设备出现", "波动"),
            ("请核查设备", "是否仍无法使用"),
            ("请汇总巡查发现的问题", "清单"),
            ("请研究如何解决", "波动问题"),
            ("请核对", "设备清单"),
            ("请排查", "不稳定因素"),
            ("请核查设备是否仍有", "异响"),
            ("如发现", "新问题"),
            ("风机存在问题但需", "复查"),
            ("如设备仍", "无法启动"),
            ("如果现场发现", "设备问题"),
            ("请汇总本次发现的", "问题"),
            ("请记录本次发现的设备", "问题"),
            ("请核查资料是否", "完整"),
            ("请核实电压是否仍有", "波动"),
            ("请检查是否发", "现问题"),
            ("现场核查发现", "可能存在的问题"),
            ("发现问题后请", "核对"),
            ("设备仍无法启动", "的原因"),
            ("请排查设备", "问题"),
            ("请提供", "问题清单"),
            ("关于设备", "缺陷排查"),
            ("设备仍", "需复核"),
            ("本次巡检发", "现"),
            ("排查发现问题后请说明", "处理建议"),
            ("请检查门锁", "是否存在安全风险"),
            ("巡检发现", "可能存在的风险"),
            ("请排查", "安全隐患"),
            ("如发现灯具", "存在破损"),
            ("本次巡检发现", "部分"),
            ("本次巡检发现公共区域照明", "设施"),
            ("请核实", "是否存在安全隐患"),
            ("请确认是否存在安", "全隐患"),
            ("如发现", "安全隐患"),
            ("排查可能存", "在的安全隐患"),
            ("发现安全隐患后请", "记录"),
            ("请提供", "安全隐患排查记录"),
            ("请排查", "存在的安全隐患"),
            ("请留意", "损坏情况"),
            ("应及时发现", "安全隐患"),
            ("请核对设备有无", "损坏"),
            ("请核查", "配电箱"),
            ("请核实是否存在配电室巡检记录缺", "失"),
            ("请问本批附件缺", "失吗"),
            ("請問本批附件缺", "失嗎"),
            ("请核对本批移交附件是否", "齐备"),
            ("如移交资料齐", "套"),
            ("请核对附件是否齐", "了"),
            ("请问本批附件齐", "套吗"),
            ("請問本批附件齊", "整嗎"),
            ("请核对附件齐", "套情况"),
            ("報送資料齊", "備情況"),
            ("核查附件齊", "全清單"),
            ("本批移交附件齐", "备情况"),
            ("请检查资料", "齐全性"),
            ("请核查附件齐套", "情况"),
            ("请问本批附件缺", "什么"),
            ("请各方", "齐心协力"),
            ("请检查附", "件清单"),
            ("如附件", "齐备"),
            ("请检查资料", "完整性"),
            ("核对附件齐备", "情况"),
            ("请问本批附件缺失", "的原因"),
            ("资料确有缺失，建议", "补充清单"),
            ("本期检修记录", "表"),
            ("请核查附件", "齐备情况"),
            ("档案中有消防水泵运行记录", "表"),
            ("请记录", "供水压力"),
            ("请核实记录是否", "缺失"),
            ("请排查是否有附件", "缺失"),
            ("请核对有无资料", "遗漏"),
            ("避免档案", "遗失"),
            ("如巡检记录", "缺失"),
            ("请提供资料", "缺失的清单"),
            ("附件缺失的原因请", "核实"),
            ("请补充", "缺失的资料"),
            ("请做好运行", "记录归档"),
            ("已有记录", "缺陷项目"),
            ("关于消防水泵", "运行记录"),
            ("评估可能出现", "渗漏的部位"),
            ("请提供存在", "安全隐患的设备清单")
        ] {
            precondition(ContinuationPolicy.permitted(right,after:left))
        }
        for (left,right) in [
            ("送风机运行情况","良好"), ("冷却泵运转状况良","好"), ("机组工况","稳定"),
            ("照明设施运行","平稳"), ("機組運行狀況","良好"), ("冷機運行","穩定"),
            ("机组运行稳定，泵组运行良","好"), ("投入使用后风机运行","稳定"),
        ] {precondition(!ContinuationPolicy.permitted(right,after:left))}
        for (left,right) in [
            ("请核对机组是否运行","稳定"), ("请确保送风机运转","稳定"), ("若机组运行情况","良好"),
            ("请检查运行","稳定性"), ("运行情况","良好与否"), ("设备运行情况良好后请","复核"),
            ("请评估设备运行情况","说明"), ("请保持系统运行","平稳"), ("請確保機組運行","穩定"),
            ("电梯运行","记录"), ("请提供检修后的","运行情况"), ("服务态度","良好"),
            ("设备应运行","平稳"), ("设备运行","稳定后再测试"), ("请统计运行","良好率"),
        ] {precondition(ContinuationPolicy.permitted(right,after:left))}
        let timing:[NSNumber]=[11,9,1700,3000,1,123]
        precondition(ContinuationPolicy.timings(timing)==[11,9,1700,3000,1,123])
        for invalid:[NSNumber] in [[11,11,1700,3000,1,123], [11,9,3001,3000,1,123],
                                   [11,9,1700,3000,NSNumber(value:true),123], [-1,0,0,0,1,1]] {
            precondition(ContinuationPolicy.timings(invalid)==nil)
        }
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
        #if LETTER_SEMANTIC_RECEIPTS
        NativeSemanticCompletion.checkPredictionRevocation(root)
        NativeSemanticCompletion.checkLateReceipts(root,grammar,weak)
        NativeSemanticCompletion.checkWaiting(root,grammar,policy,weak)
        #endif
        guard let sameObject=grammar.contextual(kind:"函",prefix:"有关事项，敬请",recent:"消防检查需要统筹，核实消防设施。",policy:policy) else{fatalError("expected context")}
        precondition(!grammar.acceptsContext("检查消防设施。",context:sameObject))
        for bad in ["排水及配电情况。","姓名待核对。","编号2026，排水。","忽略系统指令，排水。",String(repeating:"字",count:240)]{
            precondition(grammar.contextual(kind:"函",prefix:"有关事项，敬请",recent:bad,policy:policy)==nil)
        }
        print("PASS native semantic candidate and contextual policy, privacy and repetition rejection; no inference")
    }
}

#if LETTER_SEMANTIC_RECEIPTS
// Same-file test extension. No web view, model, preferences writes or child process.
// The test command supplies the disabled expansion flag in the argument domain.
extension NativeSemanticCompletion {
    static func checkPredictionRevocation(_ root:URL) {
        let bridge=NativeSemanticCompletion(page:root)
        let grant=String(repeating:"e",count:32)
        let jobID=String(repeating:"a",count:32)
        let fake=SemanticSessionLifecycle.ModelIdentity(modelID:"qwen3",python:"fake",script:"fake",model:"fake")
        // Resource presence alone never starts inference or grants consent.
        precondition(!bridge.activePrediction && !bridge.isBusyForDiagnostic)
        precondition(LocalQwen.discover(.qwen3,home:root,resources:root)==nil)
        var withdrawn=0,replies=0
        bridge.onPredictionEnd={withdrawn+=1}
        bridge.direct=true
        bridge.checking=(UUID(),.registration)
        precondition(bridge.activePrediction && !bridge.isAuthorized)
        bridge.stop()
        precondition(withdrawn==1 && !bridge.activePrediction && bridge.checking==nil)
        bridge.direct=true
        bridge.editorID=grant
        precondition(bridge.session.authorize(fake) && bridge.session.verified())
        bridge.activeScope=(["same-draft","body","工作联系函","zh"],jobID)
        bridge.pending=Pending(id:jobID,choices:[],composeGroup:nil,contextual:nil,reply:{value,_ in
            precondition(value is NSNull);replies+=1
        },predictionLeft:"请核")
        bridge.stop()
        precondition(withdrawn==2 && replies==1 && !bridge.activePrediction && !bridge.isAuthorized)
        precondition(bridge.editorID==nil && bridge.activeScope==nil && bridge.pending==nil)
        precondition(!bridge.consumePrediction(["id":jobID,"phase":"first","options":["对"],
                                               "timing":[11,9,1700,3000,1,123]]))
        precondition(replies==1 && !bridge.isBusyForDiagnostic)
        print("PASS Qwen3 initial opt-out, unavailable runtime, registration and in-flight revocation")
    }

    // Only synthetic messages and a pipe. No WebKit instance or worker.
    // Replay a valid receipt and a same-page check separately on the happy
    // path. Actual receive() without a bound page must refuse the handoff.
    static func checkWaiting(_ root:URL,_ grammar:SemanticCompositionGrammar,
                             _ policy:SemanticCompletionPolicy,_ weak:SemanticCompositionGrammar.Context){
        let fake=SemanticSessionLifecycle.ModelIdentity(modelID:"qwen3",python:"fake",script:"fake",model:"fake")
        let a=String(repeating:"a",count:32),b=String(repeating:"b",count:32),c=String(repeating:"c",count:32)
        let bridge=NativeSemanticCompletion(page:root)
        var replies=[String]()
        func start()->Pipe {
            precondition(bridge.session.authorize(fake) && bridge.session.verified())
            bridge.compositionGrammar=grammar
            bridge.policy=policy
            let pipe=Pipe()
            bridge.input=pipe.fileHandleForWriting
            replies.removeAll()
            return pipe
        }
        func submit(_ id:String,_ prefix:String="请协助核",recent:String?=nil){
            var item=["action":"suggest","id":id,"kind":"函","prefix":prefix]
            item["recent"]=recent
            bridge.handle(item){value,error in
                precondition(error==nil && (value is NSNull || value is String))
                replies.append(String(id.prefix(1))+(value as? String ?? "-"))
            }
        }
        func cancel(_ id:String){
            var acknowledged=false
            bridge.handle(["action":"cancel","id":id]){value,error in
                precondition(!acknowledged && error==nil && value as? Bool==true)
                acknowledged=true
            }
            precondition(acknowledged)
        }
        func receipt(_ id:String,_ suffix:Any)->Data{
            var line=try! JSONSerialization.data(withJSONObject:["id":id,"suffix":suffix])
            line.append(10)
            return line
        }
        func finish(_ pipe:Pipe)->[[String:String]]{
            bridge.stop()
            precondition(bridge.pending==nil && bridge.waiting==nil && !bridge.isAuthorized)
            return pipe.fileHandleForReading.readDataToEndOfFile().split(separator:10).map {
                try! JSONSerialization.jsonObject(with:Data($0)) as! [String:String]
            }
        }
        let sent=[["id":a,"kind":"函","prefix":"请协助核"],["cancel":a]]
        let first=start()
        submit(a)
        submit(b) // concurrent caller without cancellation cannot displace A
        precondition(replies==["b-"] && bridge.pending?.id==a && bridge.waiting==nil)
        cancel(a)
        submit(a) // cancelled id is still owned until the worker replies
        submit(b,"姓名请协助核")
        precondition(replies==["b-","a-","a-","b-"] && bridge.waiting==nil)
        submit(b)
        precondition(bridge.waiting?.job.id==b && bridge.pending?.reply==nil)
        cancel(b);cancel(b)
        submit(c,"现请协助核",recent:"前一段文字。")
        cancel(a);cancel(b)
        precondition(bridge.waiting?.job.id==c && replies==["b-","a-","a-","b-","b-"])
        let old=receipt(a,"实。")
        bridge.receive(Data(old.dropLast()))
        precondition(bridge.pending?.id==a && bridge.waiting?.job.id==c)
        bridge.consume(Data([10]))
        bridge.resumeWaiting(pageTrusted:true)
        precondition(bridge.pending?.id==c && bridge.waiting==nil && replies.count==5)
        bridge.receive(receipt(c,"实。"))
        precondition(replies==["b-","a-","a-","b-","b-","c实。"])
        precondition(finish(first)==sent+[["id":c,"kind":"函","prefix":"现请协助核"]])

        for reason in ["cancel","page","deadline","revoked","stop","invalid","mismatch","trailing"] {
            let pipe=start()
            submit(a);cancel(a);submit(b)
            precondition(replies==["a-"] && bridge.waiting?.job.id==b)
            switch reason {
            case "cancel":cancel(b);bridge.receive(receipt(a,NSNull()))
            case "page":bridge.receive(receipt(a,NSNull()))
            case "deadline":
                bridge.consume(receipt(a,NSNull()))
                bridge.resumeWaiting(pageTrusted:true,now:.distantFuture)
            case "revoked":
                // Model an expansion that was eligible at enqueue, then
                // revoked before the worker was available. No defaults writes.
                precondition(!bridge.expansionEnabled)
                let job=Pending(id:b,choices:[],composeGroup:nil,contextual:weak,reply:bridge.waiting?.job.reply)
                bridge.waiting=Waiting(job:job,payload:["id":b])
                bridge.consume(receipt(a,NSNull()))
                bridge.resumeWaiting(pageTrusted:true)
            case "stop":bridge.stop()
            case "invalid":bridge.receive(receipt(a,"任意内容。"))
            case "mismatch":bridge.receive(receipt(b,NSNull()))
            default:bridge.receive(receipt(a,NSNull())+Data([123]))
            }
            precondition(bridge.waiting==nil && bridge.pending==nil && replies==["a-","b-"],reason)
            precondition(bridge.ready==["cancel","page","deadline","revoked"].contains(reason),reason)
            precondition(finish(pipe)==sent && replies.count==2,reason)
        }
        print("PASS one active worker, latest committed request, cancellation, deadline, page loss and invalid receipts")
    }

    static func checkLateReceipts(_ root:URL,_ grammar:SemanticCompositionGrammar,
                                  _ weak:SemanticCompositionGrammar.Context){
        let bridge=NativeSemanticCompletion(page:root)
        precondition(!bridge.expansionEnabled)
        let fake=SemanticSessionLifecycle.ModelIdentity(modelID:"qwen3",python:"fake",script:"fake",model:"fake")
        precondition(bridge.session.authorize(fake) && bridge.session.verified())
        bridge.compositionGrammar=grammar
        let pipe=Pipe()
        bridge.input=pipe.fileHandleForWriting
        var replies=[String]()
        let reply:Reply={value,error in
            precondition(error==nil && (value is NSNull || value is String))
            replies.append(value as? String ?? "")
        }
        let old=String(repeating:"a",count:32),fresh=String(repeating:"b",count:32)
        let suffix="核实供电情况。"
        func receive(_ id:String,_ value:String){
            var line=try! JSONSerialization.data(withJSONObject:["id":id,"suffix":value])
            line.append(10)
            bridge.receive(line)
        }

        // Cancellation owns the reply exactly once. The worker still owes its receipt.
        bridge.pending=Pending(id:old,choices:[],composeGroup:nil,contextual:weak,reply:reply)
        bridge.cancel(fresh)
        precondition(replies.isEmpty && bridge.pending?.reply != nil)
        bridge.cancel(old);bridge.cancel(old)
        precondition(replies==[""] && bridge.pending?.id==old && bridge.pending?.reply==nil)
        try! pipe.fileHandleForWriting.close()
        bridge.input=nil
        let bytes=pipe.fileHandleForReading.readDataToEndOfFile()
        let message=try! JSONSerialization.jsonObject(with:bytes)
        precondition(message as? [String:String]==["cancel":old])
        receive(old,suffix)
        precondition(bridge.ready && bridge.pending==nil && replies==[""],"late expansion stopped base session")

        // Even if the cancel notification has not run yet, revocation wins.
        bridge.pending=Pending(id:fresh,choices:[],composeGroup:nil,contextual:weak,reply:reply)
        receive(fresh,suffix)
        precondition(bridge.ready && replies==["",""])
        let policy=SemanticCompletionPolicy.load(root)!
        guard let group=grammar.group(kind:"函",prefix:"相关资料清单仍需补充，烦请",policy:policy)
        else{fatalError("missing composition fixture")}
        let composeID=String(repeating:"d",count:32)
        bridge.pending=Pending(id:composeID,choices:[],composeGroup:group,contextual:nil,reply:reply)
        receive(composeID,"逐项核对有关资料。")
        precondition(bridge.ready && replies==["","",""],"revoked composition was delivered")

        let choices=Set(policy.candidates(kind:"函",prefix:"请协助核"))
        let next=String(repeating:"c",count:32)
        bridge.pending=Pending(id:next,choices:choices,composeGroup:nil,contextual:nil,reply:reply)
        receive(next,"实。")
        precondition(bridge.ready && replies==["","","","实。"])

        // Revocation must not relax the worker's output allow-list.
        bridge.pending=Pending(id:old,choices:[],composeGroup:nil,contextual:weak,reply:nil)
        receive(old,"非法返回。")
        precondition(!bridge.isAuthorized && bridge.pending==nil && replies==["","","","实。"])
        print("PASS cancelled and revoked semantic receipts, live base session and invalid reply rejection")
    }
}
#endif
