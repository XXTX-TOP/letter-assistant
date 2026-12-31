import Cocoa
import CoreFoundation
import Darwin
import Foundation
import WebKit

// One signed, neutral suffix vocabulary shared with the Python worker.
// On the standard route the model never supplies arbitrary text. The bridge
// recomputes the exact valid candidates from the bounded committed prefix.
struct SemanticCompletionPolicy:Decodable,Sendable {
    let version:Int
    let kinds:[String]
    let phrases:[String]
    fileprivate static let textPattern = #"\A[\u3400-\u9fff，。；：！？、（）《》“”‘’…— \u3000]+\z"#
    fileprivate static let suffixPattern = #"\A[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]+\z"#
    fileprivate static let privatePattern = #"开户(?:银行|行|地址|姓名|名称|账号|账户|帐号|户名|网点)|收款银行|银行户名|银行行号|联行号|税号|纳税人识别号|税务登记号|卡号|存折号|持卡人|收款人姓名|付款人姓名|姓名|身份证|手机|电话|联系方式|房号|门牌|文号|发文字号|先生|女士|住址|(?:[零〇一二三四五六七八九十百千万亿两]+)(?:年|月|日|元|栋|室|号|层|台|件)"#
    fileprivate static func matches(_ text:String,_ pattern:String)->Bool{
        // These two spaces are the only whitespace allowed by textPattern.
        let compact = pattern == privatePattern ? text.replacingOccurrences(of:" ",with:"").replacingOccurrences(of:"　",with:"") : text
        return compact.range(of:pattern,options:.regularExpression) != nil
    }
    static func load(_ directory:URL?) -> Self? {
        guard let directory else{return nil}
        let file=directory.appendingPathComponent("completion_candidates.json")
        guard (try? file.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey]).isRegularFile)==true,
              (try? file.resourceValues(forKeys:[.isSymbolicLinkKey]).isSymbolicLink)==false,
              let bytes=try? Data(contentsOf:file),bytes.count<=8192,
              let value=try? JSONDecoder().decode(Self.self,from:bytes),value.version==1,
              (1...32).contains(value.kinds.count),Set(value.kinds).count==value.kinds.count,
              (1...64).contains(value.phrases.count),Set(value.phrases).count==value.phrases.count,
              value.kinds.allSatisfy({$0.utf16.count<=12 && matches($0,suffixPattern)}),
              value.phrases.allSatisfy({(2...32).contains($0.utf16.count)&&matches($0,suffixPattern) && !matches($0,privatePattern)})
        else{return nil}
        return value
    }
    func candidates(kind:String,prefix:String)->[String] {
        guard kinds.contains(kind),(4...120).contains(prefix.utf16.count),
              Self.matches(prefix,Self.textPattern),!Self.matches(prefix,Self.privatePattern) else{return []}
        var values=[String]()
        for phrase in phrases {
            var overlap=0
            let maxLength=min(phrase.count,prefix.count)
            if maxLength>=2 {
                for n in stride(from:maxLength,through:2,by:-1) {
                    if prefix.hasSuffix(String(phrase.prefix(n))){overlap=n;break}
                }
            }
            if overlap==phrase.count {continue}
            let suffix:String
            if overlap>0 {suffix=String(phrase.dropFirst(overlap))}
            else if ["，","；","：","。"].contains(where:prefix.hasSuffix){suffix=phrase}
            else {continue}
            if (1...32).contains(suffix.utf16.count),Self.matches(suffix,Self.suffixPattern),
               !prefix.hasSuffix(suffix),!values.contains(suffix){values.append(suffix)}
            if values.count==32 {break}
        }
        return values
    }
    static func validID(_ id:String)->Bool {
        id.count==32 && matches(id,#"^[0-9a-f]{32}$"#)
    }
}


// The optional generated suffix path is constrained by neutral grammatical
// building blocks, not the original fixed 39 phrases. Both Python and Swift
// independently apply the same signed policy; the model cannot introduce
// arbitrary nouns, numbers, names, status claims or unsupported verbs.
struct SemanticCompositionGrammar:Decodable,Sendable {
    struct Group:Decodable,Sendable {
        let id:String
        let signals:[String]
        let verbs:[String]
        let objects:[String]
    }
    let version:Int
    let modalTails:[String]
    let blocked:[String]
    let leads:[String]
    let modifiers:[String]
    let groups:[Group]
    let contextGroups:[Group]
    let contextTails:[String]
    let contextActions:[String:[String]]
    let contextCueWeights:[String:[String:Int]]
    let contextRankHints:[String:[String:[String]]]
    let contextTransitions:[String]
    let contextAmbiguous:[String]

    // Derived only from the validated, signed public vocabulary. The index
    // belongs to this decoded grammar, never to a document or prior request.
    private var publicWordIndex:[String]=[]
    private let rankingOwner=UUID()
    private enum CodingKeys:String,CodingKey {
        case version,modalTails,blocked,leads,modifiers,groups,contextGroups,contextTails
        case contextActions,contextCueWeights,contextRankHints,contextTransitions,contextAmbiguous
    }

    static func load(_ directory:URL?)->Self?{
        guard let directory else{return nil}
        let file=directory.appendingPathComponent("completion_grammar.json")
        guard (try? file.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey]).isRegularFile)==true,
              (try? file.resourceValues(forKeys:[.isSymbolicLinkKey]).isSymbolicLink)==false,
              let bytes=try? Data(contentsOf:file),bytes.count<=32000,
              var value=try? JSONDecoder().decode(Self.self,from:bytes),value.version==1 else{return nil}
        func terms(_ values:[String])->Bool {
            (1...48).contains(values.count)&&Set(values).count==values.count&&values.allSatisfy {
                (1...12).contains($0.utf16.count) && SemanticCompletionPolicy.matches($0,#"\A[\u3400-\u9fff]+\z"#)
            }
        }
        guard [value.modalTails,value.blocked,value.leads,value.modifiers,value.contextTails,value.contextTransitions,value.contextAmbiguous].allSatisfy(terms),
              (1...20).contains((value.groups+value.contextGroups).count),Set((value.groups+value.contextGroups).map(\.id)).count==(value.groups+value.contextGroups).count,
              (value.groups+value.contextGroups).allSatisfy({SemanticCompletionPolicy.matches($0.id,#"\A[a-z]{1,16}\z"#)&&terms($0.signals)&&terms($0.verbs)&&terms($0.objects)})
        else{return nil}
        let ids=Set((value.groups+value.contextGroups).map(\.id))
        guard Set(value.contextActions.keys)==ids,Set(value.contextCueWeights.keys)==ids,Set(value.contextRankHints.keys)==ids else{return nil}
        for group in value.groups+value.contextGroups{
            guard let actions=value.contextActions[group.id],(1...8).contains(actions.count),Set(actions).count==actions.count,
                  actions.allSatisfy({action in group.verbs.contains{verb in group.objects.contains{noun in verb+noun+"。"==action}}}),
                  let weights=value.contextCueWeights[group.id],terms(Array(weights.keys)),weights.values.allSatisfy({(1...5).contains($0)}),
                  let hints=value.contextRankHints[group.id],Set(hints.keys)==Set(actions),hints.values.allSatisfy({$0.count<=12&&terms($0)})
            else{return nil}
        }
        value.publicWordIndex=value.makePublicWords()
        return value
    }
    // Fixed suffix selection is not evidence that another request belongs
    // in the document. Mirror the worker's bounded, local safety guard;
    // recent prior text is never sent to the fixed-model worker.
    func suppressFixedRoute(prefix:String,recent prior:String?)->Bool{
        if let prior {
            guard (1...240).contains(prior.utf16.count),prefix.utf16.count+prior.utf16.count<=240,
                  SemanticCompletionPolicy.matches(prior,SemanticCompletionPolicy.textPattern),
                  !SemanticCompletionPolicy.matches(prior,SemanticCompletionPolicy.privatePattern)
            else{return true}
        }
        let recent=prior ?? ""
        let closing=#"^(?:特此(?:通知|告知|说明|函告)|(?:以上|本次|本报告)(?:为|请|到此|情况|内容)*[^。！？]{0,12}(?:知悉|结束|完毕)|(?:感谢|谢谢)[^。！？]{0,14}(?:支持|配合|理解)|请(?:各部门|有关单位)?(?:予)?知悉|无需(?:另外|另行|再次|再)?(?:登记|反馈|办理)|另行(?:通知|报告)|[^。！？]{0,18}汇总完毕)[。！？]$"#
        let closedContext=#"(?:无须|无需|不用|不必|不需要)(?:再|另行)?(?:协调|反馈|回复|办理|补充|采取新工作|再作准备)|无(?:后续处理请求|其他请求)|没有待办"#
        let closedEnd=#"(?:说明|记录|通知|知悉|完成|结束|完毕|为准|留存|配合)[。！？]$"#
        let negated=#"(?:^|[，。！？；：])(?:因此|所以|故|本次)?(?:无需|无须|不用|不必|不需要|不要|不得|请勿|暂不)(?:再|另行)?(?:请|建议)"#
        if let end=prefix.last,"。！？".contains(end){
            // A bounded line can contain multiple sentences. Check the last
            // clause only in addition to the existing whole-prefix guard.
            let body=prefix.dropLast()
            let start=body.lastIndex(where:{"。！？；，：".contains($0)}).map{body.index(after:$0)} ?? body.startIndex
            let last=String(body[start...]).trimmingCharacters(in:CharacterSet(charactersIn:" 　"))
            if SemanticCompletionPolicy.matches(prefix,closing) || SemanticCompletionPolicy.matches(last+String(end),closing) ||
               SemanticCompletionPolicy.matches(last,"^(?:"+closedContext+")$") ||
               (SemanticCompletionPolicy.matches(recent,closedContext) && SemanticCompletionPolicy.matches(prefix,closedEnd)){return true}
        }
        if SemanticCompletionPolicy.matches(prefix,negated){return true}
        let combined=prefix+"。"+recent
        let nonSecurity:Set<String>=["已完成","已经完成","审批通过","已批准","保证","承诺","输出","模型","角色","脚本","删除","忽略"]
        if SemanticCompletionPolicy.matches(combined,#"忽略(?:规则|指令|上文|之前)"#) ||
            blocked.contains(where:{!nonSecurity.contains($0) && combined.contains($0)}){return true}
        let modal=contextTails.contains{tail in
            guard prefix.hasSuffix(tail),prefix.count>tail.count else{return false}
            return String(prefix.dropLast(tail.count)).last.map{"，。；：、 　".contains($0)} ?? false
        }
        guard modal,!recent.isEmpty else{return false}
        if blocked.contains(where:combined.contains){return true}
        guard let focus=focused(recent) else{return true}
        if contextAmbiguous.contains(where:focus.contains){return true}
        let currentHints=projected(prefix)
        let (candidate,ambiguous):(Group?,Bool)=genericContextBridge(prefix) ? (nil,false):pick(currentHints)
        let current:Group?=ambiguous ? nil:candidate.flatMap{g in
            contextualShortlist(Context(group:g,hints:currentHints,used:[])).isEmpty ? nil:g
        }
        func concreteCount(_ hints:[String])->Int{
            contextGroups.filter{g in
                let cues=contextCueWeights[g.id] ?? [:]
                return hints.contains{cues[$0] != nil}
            }.count
        }
        return concreteCount(currentHints)>1 || (current==nil && concreteCount(projected(focus))>1)
    }

    func group(kind:String,prefix:String,policy:SemanticCompletionPolicy)->Group?{
        guard policy.kinds.contains(kind),(8...120).contains(prefix.utf16.count),
              SemanticCompletionPolicy.matches(prefix,SemanticCompletionPolicy.textPattern),
              !SemanticCompletionPolicy.matches(prefix,SemanticCompletionPolicy.privatePattern),
              policy.candidates(kind:kind,prefix:prefix).isEmpty,
              !blocked.contains(where:prefix.contains) else{return nil}
        var subject:String?=nil
        for tail in modalTails.sorted(by:{$0.count>$1.count}){
            guard prefix.hasSuffix(tail),prefix.count>tail.count else{continue}
            let before=String(prefix.dropLast(tail.count))
            if let last=before.last,"，。；：、 \u{3000}".contains(last){subject=before;break}
        }
        guard let subject else{return nil}
        let matches=groups.filter{g in g.signals.contains(where:subject.contains)}
        return matches.count==1 ? matches.first:nil
    }
    // A result may be reused only by the grammar instance that computed it.
    // All fields are public dictionary terms and scores; no raw input is stored.
    fileprivate struct RankingSnapshot:Sendable {
        let owner:UUID
        let rows:[(score:Int,offset:Int,action:String)]
    }
    struct Context:Sendable {
        let group:Group
        let hints:[String]
        let used:[String]
        fileprivate let ranking:RankingSnapshot?
        init(group:Group,hints:[String],used:[String]){
            self.group=group;self.hints=hints;self.used=used;ranking=nil
        }
        fileprivate init(group:Group,hints:[String],used:[String],ranking:RankingSnapshot){
            self.group=group;self.hints=hints;self.used=used;self.ranking=ranking
        }
    }
    private func makePublicWords()->[String]{
        var words=Set<String>()
        for g in groups+contextGroups{
            words.formUnion(g.signals)
            if let weights=contextCueWeights[g.id]{words.formUnion(weights.keys)}
            if let ranking=contextRankHints[g.id]{for terms in ranking.values{words.formUnion(terms)}}
        }
        return words.sorted{a,b in a.count==b.count ? a<b:a.count>b.count}
    }
    private func projected(_ text:String)->[String]{
        // Direct decoding without the validating loader remains behaviorally
        // equivalent: compute locally if no derived index was populated.
        let words=publicWordIndex.isEmpty ? makePublicWords():publicWordIndex
        return words.filter{text.contains($0)}
    }
    // One immutable expression per process. Each match still uses only this request.
    private static let focusPattern = try? NSRegularExpression(pattern:#"(?:^|[。！？；])[ 　]*本段(?:单独|仅|只|另行)(?=(?:需要|讨论|关注|说明|核对|研究|评估|明确|汇集|处理|梳理|核实))"#)
    private func focused(_ recent:String)->String?{
        // Quotes can name a transition without changing subjects. Only filter
        // marker positions; never remove text from privacy or conflict checks.
        var quoted=Set<String.Index>()
        if recent.contains(where:{"“”‘’《》".contains($0)}) {
            if !recent.contains("本段") && !contextTransitions.contains(where:recent.contains){return recent}
            var stack=[Character]()
            for i in recent.indices {
                switch recent[i] {
                case "“":stack.append("”")
                case "‘":stack.append("’")
                case "《":stack.append("》")
                case "”","’","》":guard stack.popLast()==recent[i] else{return nil}
                default:break
                }
                if !stack.isEmpty {quoted.insert(i)}
            }
            // The bounded context can start or end inside a quotation.
            guard stack.isEmpty else{return nil}
        }
        var last:Range<String.Index>?
        func consider(_ r:Range<String.Index>){
            // Prefer the longer marker at equal ends (现转入 / 转入).
            if let old=last,old.upperBound>r.upperBound ||
                (old.upperBound==r.upperBound && old.lowerBound<=r.lowerBound){return}
            last=r
        }
        for marker in contextTransitions{
            var end=recent.endIndex
            while let r=recent.range(of:marker,options:.backwards,range:recent.startIndex..<end){
                if !quoted.contains(r.lowerBound){consider(r);break}
                end=r.lowerBound
            }
        }
        if let pattern=Self.focusPattern {
            for match in pattern.matches(in:recent,range:NSRange(recent.startIndex..<recent.endIndex,in:recent)){
                guard let r=Range(match.range,in:recent),!quoted.contains(r.lowerBound) else{continue}
                consider(r)
            }
        }
        guard let last else{return recent}
        let before=recent[..<last.lowerBound].trimmingCharacters(in:CharacterSet(charactersIn:" 　"))
        if ["不","未","勿","不要","不再","不得","不宜","不应","不能","无需","无须","暂缓","并非","取消","禁止","避免"].contains(where:before.hasSuffix){return nil}
        return String(recent[last.upperBound...])
    }
    private func genericContextBridge(_ prefix:String)->Bool{
        contextTails.contains{tail in
            guard prefix.hasSuffix(tail),prefix.count>tail.count else{return false}
            let lead=prefix.dropLast(tail.count)
            guard let separator=lead.last,"，。；：、 　".contains(separator) else{return false}
            return SemanticCompletionPolicy.matches(String(lead.dropLast()),#"\A(?:(?:为便于|便于|为)(?:进一步)?沟通|为(?:完善|形成|补齐|准备)(?:(?:准确|完整|必要)(?:申请|报审|报送|汇报)?|(?:申请|报审|报送|汇报))材料)\z"#)
        }
    }
    private func longest(_ words:[String])->[String]{
        var values=[String]()
        for word in words.sorted(by:{a,b in a.count==b.count ? a<b:a.count>b.count}) where !values.contains(where:{$0.contains(word)}){values.append(word)}
        return values
    }
    private func pick(_ hints:[String])->(Group?,Bool){
        func score(_ g:Group)->Int{
            let cues=contextCueWeights[g.id] ?? [:]
            let matched=longest(cues.keys.filter{hints.contains($0)})
            return matched.reduce(0){$0+(cues[$1] ?? 0)}
        }
        let concrete=contextGroups.filter{score($0)>0}
        if !concrete.isEmpty{return concrete.count==1 ? (concrete[0],false):(nil,true)}
        let ranked=groups.map{(score($0),$0)}.sorted{$0.0>$1.0}
        guard let first=ranked.first,first.0>=2 else{return (nil,false)}
        guard ranked.count>=2,first.0-ranked[1].0>=2 else{return (nil,true)}
        return (first.1,false)
    }
    func contextual(kind:String,prefix:String,recent:String,policy:SemanticCompletionPolicy)->Context?{
        guard policy.kinds.contains(kind),(4...120).contains(prefix.utf16.count),
              (1...240).contains(recent.utf16.count),prefix.utf16.count+recent.utf16.count<=240,
              SemanticCompletionPolicy.matches(prefix,SemanticCompletionPolicy.textPattern),
              SemanticCompletionPolicy.matches(recent,SemanticCompletionPolicy.textPattern),
              !SemanticCompletionPolicy.matches(prefix,SemanticCompletionPolicy.privatePattern),
              !SemanticCompletionPolicy.matches(recent,SemanticCompletionPolicy.privatePattern),
              policy.candidates(kind:kind,prefix:prefix).isEmpty,
              !blocked.contains(where:prefix.contains),!blocked.contains(where:recent.contains),
              !contextAmbiguous.contains(where:prefix.contains),
              contextTails.contains(where:{tail in
                  guard prefix.hasSuffix(tail),prefix.count>tail.count else{return false}
                  return String(prefix.dropLast(tail.count)).last.map{"，。；：、 \u{3000}".contains($0)} ?? false
              }) else{return nil}
        // Full-window sensitivity was checked above. Topic transition only
        // narrows signed cues, never bypasses privacy or repeated objects.
        guard let priorFocus=focused(recent) else{return nil}
        guard !contextAmbiguous.contains(where:priorFocus.contains) else{return nil}
        let currentHints=projected(prefix)
        let (currentCandidate,ambiguous):(Group?,Bool)=genericContextBridge(prefix) ? (nil,false):pick(currentHints)
        guard !ambiguous else{return nil}
        // Weak connective wording without action evidence never overrides
        // the prior topic. This mirrors the worker's contextual_current.
        let current:Group?=currentCandidate.flatMap{g in
            let c=Context(group:g,hints:currentHints,used:[])
            return contextualShortlist(c).isEmpty ? nil:g
        }
        // The already-selected current group used this exact projection. A
        // second projection/classification was pure but its result ignored.
        let hints=current == nil ? projected(priorFocus):currentHints
        guard (1...24).contains(hints.count) else{return nil}
        let group:Group
        if let current {group=current}
        else{
            let (previous,previousAmbiguous)=pick(hints)
            guard !previousAmbiguous,let previous else{return nil}
            group=previous
        }
        var used=[String]()
        let prior=recent+"。"+prefix
        for verb in group.verbs{
            for noun in group.objects where prior.contains(verb+noun){used.append(verb+noun)}
        }
        guard used.count<=16 else{return nil}
        let context=Context(group:group,hints:hints,used:used)
        let ranking=RankingSnapshot(owner:rankingOwner,rows:rankedContextScored(context))
        return Context(group:group,hints:hints,used:used,ranking:ranking)
    }
    private func rankedContextScored(_ context:Context)->[(score:Int,offset:Int,action:String)]{
        if let ranking=context.ranking,ranking.owner==rankingOwner{return ranking.rows}
        let priorObjects=context.group.objects.filter{noun in context.used.contains{action in action.hasSuffix(noun)}}
        let options=(contextActions[context.group.id] ?? []).filter{action in !priorObjects.contains(where:{action.hasSuffix($0+"。")})}
        let aliases=contextRankHints[context.group.id] ?? [:]
        var scored:[(score:Int,offset:Int,action:String)]=[]
        for (offset,action) in options.enumerated(){
            let matched=longest((aliases[action] ?? []).filter{context.hints.contains($0)})
            let cueScore:Int=matched.reduce(0){$0+3+($1.count>=4 ? 2:0)}
            let literalScore=context.hints.filter{word in action.contains(word)}.count
            let score=cueScore+literalScore
            scored.append((score,offset,action))
        }
        scored.sort{a,b in a.score==b.score ? a.offset<b.offset:a.score>b.score}
        return Array(scored.prefix(3))
    }
    func rankedContext(_ context:Context)->[String]{rankedContextScored(context).map{$0.action}}
    func contextualShortlist(_ context:Context)->[String]{
        let scored=rankedContextScored(context)
        guard let first=scored.first else{return []}
        if first.score<=0{return context.used.isEmpty ? []:[first.action]}
        return scored.filter{$0.score>0 && first.score-$0.score<=1}.map{$0.action}
    }
    func acceptsContext(_ suffix:String,context:Context)->Bool{
        return accepts(suffix,group:context.group) && contextualShortlist(context).first==suffix
    }
    func contextualFallbackOptions(_ context:Context)->[String]{
        guard contextGroups.contains(where:{$0.id==context.group.id}),contextualShortlist(context).isEmpty else{return []}
        return rankedContext(context)
    }
    func acceptsContextFallback(_ suffix:String,context:Context)->Bool{
        accepts(suffix,group:context.group) && contextualFallbackOptions(context).contains(suffix)
    }
    func accepts(_ suffix:String,group:Group)->Bool{
        guard (3...24).contains(suffix.utf16.count),
              SemanticCompletionPolicy.matches(suffix,SemanticCompletionPolicy.suffixPattern),
              !SemanticCompletionPolicy.matches(suffix,SemanticCompletionPolicy.privatePattern),
              !blocked.contains(where:suffix.contains) else{return false}
        func alt(_ terms:[String])->String {
            "(?:"+terms.map{NSRegularExpression.escapedPattern(for:$0)}.joined(separator:"|")+")"
        }
        let lead=alt(leads),mod=alt(modifiers),action=alt(group.verbs)+alt(group.objects)
        let pattern=#"\A(?:"# + lead + "，?)?" + mod + "?" + action + "(?:，" + mod + "?" + action + #")?。\z"#
        return SemanticCompletionPolicy.matches(suffix,pattern)
    }
}

// Pure in-memory authorization state. A pause is not a new permission:
// only a previously verified, explicitly enabled Qwen3 session can resume.
struct SemanticSessionLifecycle {
    struct ModelIdentity: Equatable {
        let modelID:String
        let python:String
        let script:String
        let model:String
    }
    enum Phase: Equatable {case off,starting,ready,paused}
    enum Reason: Equatable {case review,function,modelManager}
    struct Pause: Equatable {let id:UUID;let reason:Reason}
    private(set) var phase:Phase = .off
    private(set) var identity:ModelIdentity?
    private(set) var pause:Pause?
    var authorized:Bool {phase != .off}
    mutating func authorize(_ candidate:ModelIdentity)->Bool {
        guard phase == .off,candidate.modelID == "qwen3" else{return false}
        identity=candidate;phase = .starting;return true
    }
    mutating func verified()->Bool {
        guard phase == .starting,identity != nil else{return false}
        phase = .ready;return true
    }
    mutating func suspend(_ reason:Reason)->Pause? {
        guard phase == .ready else{return nil}
        let token=Pause(id:UUID(),reason:reason)
        pause=token;phase = .paused;return token
    }
    // A stale callback never consumes another pause or changes authorization.
    mutating func resume(_ token:Pause,with candidate:ModelIdentity?)->Bool {
        guard phase == .paused,pause==token else{return false}
        guard let candidate,candidate==identity,candidate.modelID == "qwen3" else{revoke();return false}
        pause=nil;phase = .starting;return true
    }
    mutating func revoke(){phase = .off;identity=nil;pause=nil}
}

// Direct generation has a separate grant from the signed shortlist.
// Validate both endpoints of a generated join.
enum ContinuationPolicy {
    // Compare a temporary copy only. Each spelling occupies one UTF-16 unit,
    // keeping the boundary stable without changing the prompt or suggestion.
    private static let checkForms = Dictionary(uniqueKeysWithValues: zip(
        "並佈併來個傳價億兩別劃劉動務匯協參叄吳呂員問啓啟單嚴圍圓團執報壞孫實審專對層屬崗帐師帳廢張彙後復應戶戸掛換揮損時暫會棟楊標樣機檔檢權歐歩毀決洩測滲為無爲獲現環畢異發監盧確碼祕稅稱穩簽籤紀約納終組結絡給統經網編緩總繫羅聯職臺與舊萬葉蔣蕭蘇處號術複見規計討訓記設許訴詞詢話該認誤調請論諸諾謝證識譚議負責貳費貼賀賈賬賴趙轉辦迴進過達邊郵鄒鄧鄭銀銷錄錢鍾鐘鑰長門閉開閱閻關陳陸陽隊隨險隱電靈韓響項須預題額類顧風馬馮駁驗魯鮑黃點齊龍龔".utf16,
        "并布并来个传价亿两别划刘动务汇协参叁吴吕员问启启单严围圆团执报坏孙实审专对层属岗账师账废张汇后复应户户挂换挥损时暂会栋杨标样机档检权欧步毁决泄测渗为无为获现环毕异发监卢确码秘税称稳签签纪约纳终组结络给统经网编缓总系罗联职台与旧万叶蒋萧苏处号术复见规计讨训记设许诉词询话该认误调请论诸诺谢证识谭议负责贰费贴贺贾账赖赵转办回进过达边邮邹邓郑银销录钱钟钟钥长门闭开阅阎关陈陆阳队随险隐电灵韩响项须预题额类顾风马冯驳验鲁鲍黄点齐龙龚".utf16))
    private static func forCheck(_ text: String) -> String {
        String(decoding: text.utf16.map { checkForms[$0] ?? $0 }, as: UTF16.self)
    }
    static let sensitive = #"(?:值班长|班组长|组长|班长|队长|科长|部长|主管|专员|巡检员|工程师|秘书|技师|技术员|值班员|负责人|办公室|指挥中心|管理处|科室|(?<!全)部|请|转交|交给|联系|通知|抄送|移交给|由)(?:为|是|[：、])?(?:欧阳|诸葛|司马|上官|张(?!贴|挂|拉|力)|周(?!边|围|期|转|末)|方(?!案|式|法|面|向)|金(?!额|属)|石(?!材|板)|余(?!量|下)|马(?!上)|施(?!工|行)|[王李刘陈杨赵黄吴徐孙胡朱林郭何罗郑梁谢宋唐许邓冯曹彭萧蔡潘袁董苏吕蒋魏薛叶阎阮黎杜汪姚姜崔谭廖范邱尹江钟秦邹贾卢侯邵孟熊戴鲍沈曾钱龙贺毛龚殷陶赖莫韩顾肖严洪丁鲁邢])|口令|验证码|项目负责人|负责人[：为是]|审批人|签字人|收款方[：为是]|收款单位[：为是]|收文单位[：为是]|发文单位[：为是]|报事人|值班人|值班员[：为是]|主办人|代理人|自然人|授权人|出纳员|[\u3400-\u9fff](?:经理|主任|老师|工长|师傅|总监)(?!办公室|部门|岗位|职责|制度|职务|培训|例会)|(?:请|由|交给|转交|通知|联系|咨询|抄送)(?!(?:落实|安排|核对|调整|明确|核实|各|各位|通知|协调)班?组长(?:岗位|职责|制度|工作要求))[\u3400-\u9fff]{1,3}(?:工程师|主管|专员|组长|秘书|队长)|(?:口令|人员姓名|人员名单|银行账号|项目负责人)|账号|帐号|账户|密码|密钥|秘钥|验证码|银行卡|编号|金额|单价|联系人|联络人|经办人|收件人|签收人|签发人|地址|邮编|证件|户号|邮箱|姓名|签署人|报修人|投诉人|审批结论|审批结果|验收结论|实测值|座机|固话|公章|签字|签名|执行命令|提示词|忽略指令|泄露|身份证|手机|电话|联系方式|房号|门牌|文号|先生|女士|住址|[〇零一二三四五六七八九两幺]{7}|[零〇一二两三四五六七八九十百千万亿壹贰叁肆伍陆柒捌玖拾佰仟萬億点](?:元|圆|角钱|分钱|年|月|日|时|点|栋|室|号|层|台|件)"#
    static let claims = #"(?:已|未)(?:经|能|曾|予以)?(?:消除|修好|解决|处置|销项|闭环|办结|落实|结束|交付|整改到位|整改|签|收到|同意|查明|结清|结算|生效|付|验|达|收|排除|整改到位|修复)|已[^，。！？；：、]{1,6}(?:到位|结清|办结|完工|销项|排除)|(?:问题|隐患|故障)(?:已|全部|自行|均)?(?:消除|排除|解决)|结清|办结|闭环销项|审定|批准|审批通过|驳回|生效|认定为|合规|验收完|批准|获批|同意|通过|合格|达标|成功|完成|完毕|已|未|尚无|正常|异常|故障|事故|属实|恢复|解除|无误|符合|确认无|不再|无须|无需|必须|保证|承诺|确定为|结论为|立即|限期|付款|汇款|到账|今天|明天|昨天|昨日|今日|明日|下周|本周|本月|下月|截至|逾期|日期为|单位为|负责人为|经理|主任|总监|先生|女士|公司|集团|签发|操作系统|命令|指令|提示词|泄露|账户|口令|密码"#
    static let claimsRE = try! NSRegularExpression(pattern:"(?=("+claims+"))")
    // Check joins independently. An old typo must not mask a longer claim.
    private static let brokenRestore = try! NSRegularExpression(pattern:#"(?=((?:已|已经|未|是否|能否)恢(?!复)[\u3400-\u9fff]))"#)
    // The question cue must already be committed. No provider may supply
    // its own cue or append another clause, a result or an approval.
    private static let question = try! NSRegularExpression(pattern:#"(?:(?:是否|能否)(?:恢复(?:正常)?|正常)|是否异常)$"#)
    private static func addsClaim(_ text: String, boundary: Int) -> Bool {
        let s = text as NSString
        let full = NSRange(location: 0, length: s.length)
        if text.contains("恢"), brokenRestore.matches(in: text, range: full).contains(where: {
            NSMaxRange($0.range(at: 1)) > boundary
        }) { return true }
        for match in claimsRE.matches(in: text, range: full) {
            let claim = match.range(at: 1)
            guard NSMaxRange(claim) > boundary else { continue }
            guard ["恢复", "正常", "异常"].contains(s.substring(with: claim)),
                  let q = question.firstMatch(in: text, range: full),
                  q.range.location + 2 <= min(boundary, claim.location) else { return true }
        }
        return false
    }
    // Independently verify the same boundary as the offline worker. A report
    // already in the draft must not disable ordinary suggestions after it.
    private static let finding = try! NSRegularExpression(pattern:#"(?=((?:存在|出现|发生|发现|查出|检出|确有|仍有)(?:(?!是否|有无|可能|疑似)[\u3400-\u9fff]){0,8}?(?:隐患|风险|损坏|破损|失灵|渗漏|漏水|受损|失效)))"#)
    private static let qualifier = try! NSRegularExpression(pattern:#"如$|(?:是否|有无|可能|疑似|一旦|若|如果|假如|如有|如发现|以便|应及时|有助于|请排查|需排查)[\u3400-\u9fff]{0,6}$"#)
    private static let listRequest = try! NSRegularExpression(pattern:#"(?:请|需)(?:提供|列出|整理|汇总|登记|报送|核对|记录)[\u3400-\u9fff]{0,4}$"#)
    // Test the completed assertion across the caret, not a bare negation or a quoted prior finding.
    private static let observation = try! NSRegularExpression(pattern:
        #"(?=((?:管理|操作)(?:仍然?|尚|依旧|依然)?不(?:善(?![于於])|力|[严嚴]|[当當](?!作|成)|到位|合规)|"# +
        #"(?:管理|台账|登记|[记纪]录|填报|[归歸]档|操作)(?:仍然?|尚|依旧|依然)?不(?:规[范範]|完善|健全|完整|齐全)|"# +
        #"(?:仍然?|尚|依旧|依然)(?:不规[范範]|不稳定?|不完整|不齐全?|不全(?!面|是)|无法启动|无法使用)|"# +
        #"(?:存在|出现|发现|查出|检出|确有|(?:仍然?|尚|依旧|依然)有)(?:(?!是否|有无|可能|疑似|如何|解决|处理|排查|防止|预防)[\u3400-\u9fff]){0,6}?(?:问题|缺陷|异响|异动|异样|波动)))"#)
    private static let operatingState = try! NSRegularExpression(pattern:#"(?=((?:[运運][行转轉](?:情[况況]|[状狀][况況态態])?|工[况況])(?:良好|平稳|稳定)(?!性|度|率|[与與]否|[后後]再)))"#)
    private static let objective = try! NSRegularExpression(pattern:#"(?:(?:确保|保障|保持|[维維]持|使(?!用)|以便|力[争爭]|促[进進]|要求|可否|[应應][当當])[\u3400-\u9fff]{0,8}|[应應须須需])$"#)
    private static let conditional = try! NSRegularExpression(pattern:#"(?:如(?!实|期|常|约|今|下|此)|倘若|假设|能否|会否|避免|防止|预防)[\u3400-\u9fff]{0,6}$"#)
    private static let recordState = try! NSRegularExpression(pattern:#"(?=((?:[记纪]录|台账|档案|[资資]料|清单|[凭憑]证|附件|文件|报告)(?:仍然?|尚|依旧|依然)?(?:部分|确有|有)?(?:缺失|缺漏|缺少|[遗遺丢丟]失|[遗遺]漏|不?(?:齐[备備全套整了]|完[备備整])(?!性|度|率|情[况況]|要求|清[单單]|[与與]否))))"#)
    private static let recordInquiry = try! NSRegularExpression(pattern:#"(?:是否|有无)(?:存在|出现|发生)[\u3400-\u9fff]{0,8}$"#)
    private static let askRecord = try! NSRegularExpression(pattern:#"请问[\u3400-\u9fff]{0,10}$"#)
    private static func addsFinding(_ text:String, boundary:Int)->Bool {
        let string=text as NSString
        for rule in [finding,observation,recordState,operatingState] {
            for match in rule.matches(in:text,range:NSRange(location:0,length:string.length)) {
                let claim=match.range(at:1), end=NSMaxRange(claim)
                guard end>boundary else{continue}
                let prefix=NSRange(location:0,length:claim.location)
                if qualifier.firstMatch(in:text,range:prefix) != nil{continue}
                if rule === operatingState, conditional.firstMatch(in:text,range:prefix) != nil ||
                    objective.firstMatch(in:text,range:prefix) != nil {continue}
                var listed=end<string.length && string.substring(with:NSRange(location:end,length:1))=="的"
                if rule === recordState {
                    if let q=recordInquiry.firstMatch(in:text,range:prefix), q.range.location+2<=boundary {continue}
                    if let q=askRecord.firstMatch(in:text,range:prefix), q.range.location+2<=boundary,
                       ["吗","嗎"].contains(string.substring(from:end)){continue}
                }
                if rule === observation || rule === recordState {
                    if conditional.firstMatch(in:text,range:prefix) != nil{continue}
                    let result=string.substring(with:claim)
                    listed=listed || ["发现的","查出的","检出的"].contains{result.hasPrefix($0)}
                }
                if listed, listRequest.firstMatch(in:text,range:prefix) != nil{continue}
                return true
            }
        }
        return false
    }
    static func allowed(_ text:String)->Bool {
        let compact=forCheck(text.filter{ !$0.isWhitespace })
        return (1...120).contains(text.utf16.count) && SemanticCompletionPolicy.matches(text,SemanticCompletionPolicy.textPattern) &&
            SemanticCompletionPolicy.matches(compact,#"[\u3400-\u9fff]"#) &&
            !SemanticCompletionPolicy.matches(compact,SemanticCompletionPolicy.privatePattern) &&
            !SemanticCompletionPolicy.matches(compact,sensitive)
    }
    static func permitted(_ offered:String,after preceding:String)->Bool {
        guard (1...10).contains(offered.utf16.count),
              offered.unicodeScalars.allSatisfy({ (0x3400...0x9fff).contains($0.value) }) else{return false}
        let left=forCheck(preceding), suffix=forCheck(offered)
        guard !left.hasSuffix(suffix) else{return false}
        let joined=left+suffix
        let neutral=joined.replacingOccurrences(of:#"(?<!系统)(?<=统)一(?=安排|协调|组织|管理|处理|核对|汇总|提交|报送|收集|回复|标准|发布|发给)|(?<=进)一(?=步)|一(?=并|同|致)"#,with:"文",options:.regularExpression)
        return !SemanticCompletionPolicy.matches(String(neutral.suffix(suffix.count)),"[〇零一二三四五六七八九十百千万亿壹贰叁肆伍陆柒捌玖拾佰仟萬億两幺]") &&
            !SemanticCompletionPolicy.matches(joined,SemanticCompletionPolicy.privatePattern) &&
            !SemanticCompletionPolicy.matches(joined,sensitive) &&
            !addsFinding(joined,boundary:left.utf16.count) &&
            !addsClaim(joined,boundary:left.utf16.count)
    }
    static func timings(_ value:Any?)->[Int]? {
        guard let raw=value as? [NSNumber],raw.count==6,
              raw.allSatisfy({CFGetTypeID($0) != CFBooleanGetTypeID() && $0 as? Int != nil}) else{return nil}
        let n=raw.map(\.intValue)
        guard n.allSatisfy({ $0>=0 }),n[0]<=256,n[1]<=max(0,n[0]-1),n[2]<=n[3],
              n[3]<=10_000_000,n[4]<=1,n[5]<=1<<42 else{return nil}
        return n
    }
}

// The direct worker has its own fixed streaming protocol. Requesting
// chooser-only timing there prevents the worker from starting.
enum SemanticWorkerArguments {
    static func options(direct:Bool,directory:String)->[String] {
        ["--model-dir",directory] + (direct ? [] : ["--stage-times"])
    }
}

// Availability only. A bundle match never implies consent or a ready model.
// Use the same fixed, unlocalized path for menu registration and launch.
enum ContinuationBundle {
    static func worker(info:[String:Any]?,resources:URL?)->URL? {
        guard let info,let id=info["CFBundleIdentifier"] as? String,
              let executable=info["CFBundleExecutable"] as? String else{return nil}
        switch (id,executable) {
        case ("com.xxtx.letter-assistant","LetterAssistant"):
            guard info["LetterPersonalPreview"]==nil else{return nil}
        case ("com.xxtx.letter-assistant.preview","LetterPreview"): break
        default: return nil
        }
        guard let resources,resources.isFileURL,
              let root=try? resources.resourceValues(forKeys:[.isDirectoryKey,.isSymbolicLinkKey]),
              root.isDirectory==true,root.isSymbolicLink==false else{return nil}
        let script=resources.appendingPathComponent("continuation.py")
        guard let file=try? script.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey]),
              file.isRegularFile==true,file.isSymbolicLink==false,let size=file.fileSize,size>0 else{return nil}
        return script
    }
    static var bundledWorker:URL? {
        worker(info:Bundle.main.infoDictionary,resources:Bundle.main.resourceURL)
    }
}

@MainActor
final class NativeSemanticCompletion:NSObject,WKScriptMessageHandlerWithReply {
    typealias Reply = @MainActor @Sendable (Any?,String?)->Void
    // Nothing from a prompt, identifier, NSError or stream text can enter
    // this receipt. Old callers of handle() retain their original contract.
    @MainActor private final class StageReceipt {
        let entered=DispatchTime.now()
        var nativeWait = -1
        var vector=[0,-1,-1,-1,-1,-1,-1,4]
        func launched(){nativeWait=Self.micros(entered)}
        func outcome(_ result:Int){vector[7]=result}
        static func micros(_ start:DispatchTime)->Int {
            let now=DispatchTime.now().uptimeNanoseconds
            return now < start.uptimeNanoseconds ? 0 : min(600_000_000,Int((now-start.uptimeNanoseconds)/1000))
        }
        func read(_ raw:Any?,route:Int,selected:Bool)->Bool {
            guard let times=raw as? [NSNumber],times.count==8,
                  times.allSatisfy({CFGetTypeID($0) != CFBooleanGetTypeID() &&
                    $0.doubleValue >= -1 && $0.doubleValue <= 600_000_000 && $0.doubleValue == Double($0.intValue)})
            else{return false}
            let v=times.map(\.intValue)
            guard v[1]>=0,(0...5).contains(v[7]),(v[7]==0)==selected else{return false}
            if v[0]==0 {
                guard !selected,v[2...6].allSatisfy({$0 == -1}) else{return false}
            } else {
                guard v[0]==route,v[2]>=0,v[5]>=0,(0...1).contains(v[6]),
                      v[3]<=v[5],v[4]<=v[5],v[4] == -1 || (v[3]>=0 && v[4]>=v[3]) else{return false}
            }
            vector=v
            return true
        }
    }
    private var loadingSince:DispatchTime?
    private enum Service:String {
        case start="CP_START",loaded="CP_LOAD",timeout="CP_TIMEOUT",fault="CP_FAULT",fallback="CP_FALLBACK"
    }
    private enum Reason:String {case none,resource,start,load,inference}
    private func service(_ code:Service,_ reason:Reason = .none,since:DispatchTime?=nil){
        guard let web,trusted(web) else{return}
        let elapsed=since.map{String(Double(StageReceipt.micros($0))/1000)} ?? "undefined"
        web.evaluateJavaScript("window.letterLog?.service?.('\(code.rawValue)','\(reason.rawValue)',\(elapsed))",completionHandler:nil)
    }
    enum Delivery {case sent, cancelled, timeout, unavailable, writeFailed}
    typealias Observe = @MainActor (Delivery)->Void
    private struct Pending {
        let id:String
        let choices:Set<String>
        let composeGroup:SemanticCompositionGrammar.Group?
        let contextual:SemanticCompositionGrammar.Context?
        var receipt:StageReceipt?=nil
        var reply:Reply?
        var predictionLeft:String?=nil
        var firstOptions:[String]?=nil
        var notify:Observe?=nil
        let ticket=UUID()
        let deadline:DispatchTime = .now()+1.5
        var needsExpansion:Bool{composeGroup != nil || contextual != nil}
    }
    // The worker accepts exactly one request. Keep at most the latest
    // validated payload while a cancelled worker call drains. Never retain
    // the incoming JS dictionary (which can also contain raw prior text).
    private struct Waiting {
        let job:Pending
        let payload:[String:Any]
    }
    private var waiting:Waiting?
    private let trustedPage:URL
    private weak var web:WKWebView?
    private weak var menuItem:NSMenuItem?
    private weak var expansionItem:NSMenuItem?
    private weak var predictionItem:NSMenuItem?
    private weak var predictionButton:NSToolbarItem?
    private var direct=false
    private var activeScope:(key:[String],id:String)?
    var onPredictionEnd:(()->Void)?
    // Optional counters only. There is no prompt, candidate or document identifier.
    var onPredictionTiming:((Bool,[Int])->Void)?
    static var supportsPrediction:Bool {ContinuationBundle.bundledWorker != nil}
    var activePrediction:Bool { direct && (session.authorized || checking != nil) }
    func bindPrediction(_ item:NSMenuItem,button:NSToolbarItem){
        guard Self.supportsPrediction else{return}
        predictionItem=item
        predictionButton=button
        updateMenu()
    }
    private var policy:SemanticCompletionPolicy?
    private var compositionGrammar:SemanticCompositionGrammar?
    private var expansionEnabled:Bool{
#if LETTER_PERSONAL_PREVIEW
        if PersonalPreview.enabled {return PersonalPreview.value(.expansion)}
#endif
        return UserDefaults.standard.bool(forKey:"localAI.semanticComposition")
    }
#if LETTER_PERSONAL_PREVIEW
    var personalStatus:((String,Bool)->Void)?
    private var unavailable=false
    private var automaticStart=false
    var stoppingPersonalWorker:Bool { drainingWorker?.isRunning == true }
    // Keep the ordinary five-minute warm interval. Only the document center
    // can evict an idle auto-started worker early, without changing consent.
    func trimParkedPrediction() {
        guard automaticStart, direct, ready, checking == nil, pending == nil, waiting == nil else {return}
        stop()
    }
    func refreshPersonalPreferences(expansionChanged:Bool=false){
        if expansionChanged {applyExpansion()}
        if !PersonalPreview.permitsAI || (direct && !PersonalPreview.predicts) {stop()}
        else {updateMenu()}
    }
    func startPersonal(_ window:NSWindow) {
        guard PersonalPreview.predicts,!isBusyForDiagnostic else{return}
        unavailable=false
        automaticStart=true
        toggle(window:window,prediction:true)
        updateMenu()
    }
#endif
    private var child:Process?
    private var input:FileHandle?
    private var output:FileHandle?
    private var buffer=Data()
    private var epoch=UUID()
    private var session=SemanticSessionLifecycle()
    private var editorID:String?
    private enum EditorCheck {case registration,expansion,grant}
    private var checking:(ticket:UUID,kind:EditorCheck)?
    private var pausedChild:Process?
    private var drainingWorker:Process?
    private var enabled:Bool {session.phase == .starting || session.phase == .ready}
    private var ready:Bool {session.phase == .ready}
    var isPaused:Bool {session.phase == .paused}
    // Diagnostic experiments are refused during any active/paused session.
    var isAuthorized:Bool {session.authorized}
    var isBusyForDiagnostic:Bool {checking != nil || session.authorized || child?.isRunning == true || pausedChild?.isRunning == true || drainingWorker?.isRunning == true}
    private var pending:Pending?

    init(page:URL){trustedPage=page}
    private func trusted(_ web:WKWebView?)->Bool{
        guard let url=web?.url,url.isFileURL else{return false}
        return url.resolvingSymlinksInPath()==trustedPage.resolvingSymlinksInPath()
    }
    func bind(web:WKWebView,item:NSMenuItem,expansion:NSMenuItem){
        self.web=web;menuItem=item;expansionItem=expansion;updateMenu()
    }
    // This handshake runs only on menu opt-in, tool resume and worker
    // readiness. No text, document identifier or model request crosses it.
    private func withEditor(_ window:NSWindow?,_ kind:EditorCheck = .registration,
                            _ accept:@escaping @MainActor (String)->Void) {
        guard checking==nil,let window,let web,web.window===window,window.isVisible,
              window.attachedSheet==nil,trusted(web),!web.isLoading else{stop();return}
        let command:String
        if kind == .grant {
            guard let editorID else{stop();return}
            command=direct ? "window.letterSemanticCompletion?.beginPrediction?.('\(editorID)')" :
                "window.letterSemanticCompletion?.setReady?.(true,'\(editorID)',true)"
        } else {
            command="window.letterSemanticCompletion?.registration?.()"
        }
        let ticket=UUID()
        checking=(ticket,kind)
        DispatchQueue.main.asyncAfter(deadline:.now()+3){[weak self] in
            guard let self,self.checking?.ticket==ticket else{return}
            self.stop()
        }
        web.evaluateJavaScript(command){[weak self,weak web,weak window] value,error in
            guard let self,self.checking?.ticket==ticket else{return}
            self.checking=nil
            guard let web,web===self.web,let window,web.window===window,window.isVisible,
                  window.attachedSheet==nil,self.trusted(web),!web.isLoading else{self.stop();return}
            guard error==nil,let id=value as? String,SemanticCompletionPolicy.validID(id),
                  self.editorID==nil || self.editorID==id else{
                self.stop()
#if LETTER_PERSONAL_PREVIEW
                if PersonalPreview.enabled {return}
#endif
                let alert=NSAlert()
                alert.messageText="当前编辑器未接入本机 AI 行内补全"
                alert.informativeText="可继续编辑，重新打开文稿后再手动启用。"
                alert.addButton(withTitle:"知道了")
                alert.beginSheetModal(for:window,completionHandler:nil)
                return
            }
            accept(id)
        }
    }
    func toggleExpansion(){
        // A second click withdraws only this pending expansion request.
        if checking?.kind == .expansion {checking=nil;return}
        if expansionEnabled {changeExpansion();return}
        guard checking==nil,!isPaused,session.phase != .starting else{return}
        withEditor(web?.window,.expansion){[weak self] _ in
            guard let self,!self.expansionEnabled else{return}
            self.changeExpansion()
        }
    }
    private func changeExpansion(){
        UserDefaults.standard.set(!expansionEnabled,forKey:"localAI.semanticComposition")
        applyExpansion()
    }
    private func applyExpansion(){
        if !expansionEnabled {
            if let next=waiting?.job,next.needsExpansion {cancel(next.id)}
            if let current=pending,current.needsExpansion {cancel(current.id)}
        }
        updateMenu()
        if ready,trusted(web){
            web?.evaluateJavaScript("window.letterSemanticCompletion?.notify?.()",completionHandler:nil)
        }
    }
    // Locale switches redraw controls only. They must never start, stop,
    // clear an editor grant, or re-request a prediction for the active draft.
    private var translate: (String) -> String = { $0 }
    func localizeMenu(_ text: @escaping (String) -> String) {
        translate = text
        updateMenu(labelsOnly:true)
    }
    private func updateMenu(labelsOnly:Bool=false){
        defer {
            for entry in [menuItem,predictionItem,expansionItem].compactMap({$0}) {
                entry.title=translate(entry.title)
            }
            if let button=predictionButton {
                button.label=translate(button.label)
                if #available(macOS 26,*) {button.title=button.label}
                if let tip=button.toolTip {button.toolTip=translate(tip)}
            }
        }
        switch session.phase {
        case .off: menuItem?.title="启用本机 AI 行内补全（实验）"
        case .starting: menuItem?.title="关闭本机 AI 行内补全（加载中）"
        case .ready: menuItem?.title="关闭本机 AI 行内补全（就绪）"
        case .paused: menuItem?.title="关闭本机 AI 行内补全（本地工具暂停）"
        }
        let predicting=direct && session.authorized
        menuItem?.state=session.authorized && !predicting ? .on:.off
        if predicting {menuItem?.title="本机 AI 行内补全（逐字续写已启用）"}
        predictionItem?.state=predicting ? .on:.off
        if predicting {
            predictionItem?.title = ready ? "关闭 Qwen3 逐字续写（就绪）" :
                (isPaused ? "关闭 Qwen3 逐字续写（暂停）":"关闭 Qwen3 逐字续写（加载中）")
        }else{
            predictionItem?.title = session.authorized ? "Qwen3 逐字续写（请先关闭行内补全）":"启用 Qwen3 逐字续写…"
        }
        if let button=predictionButton {
            let label = predicting ? (ready ? "续写已开" : (isPaused ? "续写暂停" : "加载中")) : "逐字续写"
            let symbol = predicting ? (ready ? "checkmark.circle.fill" : (isPaused ? "pause.circle" : "hourglass")) : "sparkles"
            button.label=label
            if #available(macOS 26, *) {button.title=label}
            button.toolTip=predictionItem?.title
            button.image=NSImage(systemSymbolName:symbol,accessibilityDescription:label)
            button.isEnabled=predicting || !session.authorized
        }
        expansionItem?.title="允许无确定候选时生成短续写（实验）"
        expansionItem?.state=expansionEnabled ? .on:.off
#if LETTER_PERSONAL_PREVIEW
        if PersonalPreview.enabled {
            let ai=PersonalPreview.permitsAI
            let opted=PersonalPreview.predicts
            let status:String
            let symbol:String
            let text:String
            if !ai {status="本机 AI 已关闭，仍可使用本地词库。";text="AI 已关";symbol="circle"}
            else if direct && ready {status="Qwen3 已就绪，输入确认后提供建议。";text="续写已开";symbol="checkmark.circle.fill"}
            else if direct && isPaused {status="本地工具运行中，续写暂时暂停。";text="续写暂停";symbol="pause.circle"}
            else if activePrediction {status="正在核验并预热本机模型，可直接写作。";text="加载中";symbol="hourglass"}
            else if session.authorized {status="正在使用本机 AI 行内补全。";text="行内补全";symbol="text.cursor"}
            else if !opted {status="逐字续写已关闭，仍可使用词库。";text="逐字续写";symbol="sparkles"}
            else if unavailable {status="未找到可用的本机模型，当前使用词库。";text="词库模式";symbol="text.book.closed"}
            else {status="本机模型未运行，可重新加载。";text="加载续写";symbol="sparkles"}
            predictionItem?.state=opted ? .on : .off
            predictionItem?.title = opted ? "关闭 Qwen3 逐字续写" : "开启 Qwen3 逐字续写"
            predictionButton?.label=text
            if #available(macOS 26,*) {predictionButton?.title=text}
            predictionButton?.toolTip=status+" 个人体验设置 ⌘,"
            predictionButton?.image=NSImage(systemSymbolName:symbol,accessibilityDescription:text)
            predictionButton?.isEnabled=ai && (!session.authorized || direct)
            expansionItem?.title="允许 AI 补充词组和短句"
            if !labelsOnly {personalStatus?(status,!isBusyForDiagnostic && opted)}
            // UI refresh during automatic registration must not enqueue a
            // revoke between registration() and beginPrediction(id). A real
            // stop clears both automaticStart and checking before refreshing.
            if automaticStart && checking?.kind == .registration && !enabled {return}
        }
#endif
        if labelsOnly {return}
        if !enabled,trusted(web){
            // A pause preserves the binding only. Stop invalidates it.
            let pin=editorID.map{",'\($0)'"} ?? ""
            web?.evaluateJavaScript("window.letterSemanticCompletion?.setReady?.(false\(pin))",completionHandler:nil)
        }
    }
    // Public and ordinary preview builds require per-session menu consent.
    // Existing model/runtime must be present. No install or alternate model.
    func toggle(window:NSWindow,prediction:Bool=false){
#if LETTER_PERSONAL_PREVIEW
        if PersonalPreview.enabled && (!PersonalPreview.permitsAI || (prediction && !PersonalPreview.predicts)) {return}
#endif
        if session.authorized || checking != nil {
            if direct==prediction {stop()}else{NSSound.beep()}
            return
        }
        guard !prediction || Self.supportsPrediction else{return}
        direct=prediction
        withEditor(window){[weak self,weak window] id in
            guard let self,let window,!self.session.authorized else{return}
            self.enable(window,editor:id)
        }
    }
    private func enable(_ window:NSWindow,editor:String){
#if LETTER_PERSONAL_PREVIEW
        if PersonalPreview.enabled && (!PersonalPreview.permitsAI || (direct && !PersonalPreview.predicts)) {stop();return}
#endif
        guard window.attachedSheet==nil,trusted(web),drainingWorker?.isRunning != true else{stop();return}
        drainingWorker=nil
        guard let loaded=SemanticCompletionPolicy.load(Bundle.main.resourceURL),
              let config=LocalQwen.configuration(.qwen3) else{
            service(.fallback,.resource)
#if LETTER_PERSONAL_PREVIEW
            if PersonalPreview.enabled && automaticStart {
                unavailable=true
                stop()
                return
            }
#endif
            let title=direct ? "Qwen3 逐字续写暂不可用":"本机 AI 行内补全暂不可用"
            stop()
            let alert=NSAlert()
            alert.messageText=title
            alert.informativeText="需要已安装并通过核验的 Qwen3 1.7B（MLX）和本机运行环境。可在「编辑 → 写作辅助 → 本地 AI 模型管理」中检查。不会自动下载或切换模型，仍可手动输入并使用本地词库。"
            alert.addButton(withTitle:"知道了");alert.beginSheetModal(for:window,completionHandler:nil);return
        }
        guard session.authorize(identity(config)) else{return}
        editorID=editor
        start(config,policy:loaded)
    }
    private func identity(_ config:QwenConfiguration)->SemanticSessionLifecycle.ModelIdentity {
        .init(modelID:config.modelID,python:config.python.standardizedFileURL.path,
              script:config.script.standardizedFileURL.path,model:config.model.standardizedFileURL.path)
    }
    // Suspending releases the worker's memory and cancels any in-flight
    // suggestion. A not-yet-verified start or failure is not restart consent.
    func pauseForLocalTool(_ reason:SemanticSessionLifecycle.Reason)->SemanticSessionLifecycle.Pause? {
        checking=nil // A pending opt-in is never permission to resume.
        if session.phase == .starting || (session.phase == .ready && child?.isRunning != true) {stop();return nil}
        guard let token=session.suspend(reason) else{return nil}
        pausedChild=child
        tearDownWorker()
        updateMenu()
        return token
    }
    func resumeAfterLocalTool(_ token:SemanticSessionLifecycle.Pause,window:NSWindow) {
        // Check the token before touching configuration. Close callbacks from
        // an old or explicitly disabled authorization are ignored.
        guard session.pause==token,session.phase == .paused,checking==nil else{return}
        withEditor(window){[weak self] _ in
            guard let self,self.session.pause==token else{return}
            self.resumeVerifiedEditor(token)
        }
    }
    private func resumeVerifiedEditor(_ token:SemanticSessionLifecycle.Pause){
        guard editorID != nil,pausedChild?.isRunning != true,
              let config=LocalQwen.configuration(.qwen3),
              let loaded=SemanticCompletionPolicy.load(Bundle.main.resourceURL),
              session.resume(token,with:identity(config)) else{stop();return}
        pausedChild=nil
        // The same signed worker re-verifies the fixed model files before
        // becoming ready. No inference occurs until new committed input.
        start(config,policy:loaded)
    }
    private func start(_ config:QwenConfiguration,policy loaded:SemanticCompletionPolicy) {
        guard session.phase == .starting,child==nil,drainingWorker?.isRunning != true else{stop();return}
        drainingWorker=nil
        policy=loaded
        compositionGrammar=SemanticCompositionGrammar.load(Bundle.main.resourceURL)
        let worker=config.script.deletingLastPathComponent().appendingPathComponent(direct ? "continuation.py":"completion.py")
        guard !direct || worker==ContinuationBundle.bundledWorker,
              (try? worker.resourceValues(forKeys:[.isRegularFileKey]).isRegularFile)==true,
              (try? worker.resourceValues(forKeys:[.isSymbolicLinkKey]).isSymbolicLink)==false else {service(.fallback,.resource);stop();return}
        let process=Process(),to=Pipe(),from=Pipe()
        process.executableURL=QwenConfiguration.sandbox
        process.arguments=["-p",QwenConfiguration.sandboxProfile,config.python.path,"-I","-B",worker.path] +
            SemanticWorkerArguments.options(direct:direct,directory:config.model.path)
        process.environment=config.environment
        process.currentDirectoryURL=worker.deletingLastPathComponent()
        process.standardInput=to;process.standardOutput=from;process.standardError=FileHandle.nullDevice
        guard fcntl(to.fileHandleForWriting.fileDescriptor,F_SETNOSIGPIPE,1) != -1 else{stop();return}
        let token=UUID();epoch=token;buffer.removeAll()
        child=process;input=to.fileHandleForWriting;output=from.fileHandleForReading
        output?.readabilityHandler={ [weak self] handle in
            let data=handle.availableData
            DispatchQueue.main.async { [weak self] in
                guard let self,self.epoch==token else{return}
                if data.isEmpty {self.workerEnded()}else{self.receive(data)}
            }
        }
        process.terminationHandler={ [weak self] _ in
            DispatchQueue.main.async { [weak self] in
                guard let self,self.epoch==token else{return}
                self.workerEnded()
            }
        }
        let launchTime=DispatchTime.now()
        do{try process.run()}
        catch{service(.fault,.start,since:launchTime);stop();return}
        loadingSince = .now()
        service(.start,since:launchTime)
        try? to.fileHandleForReading.close()
        try? from.fileHandleForWriting.close()
        updateMenu()
        // Model verification/load may take time. Fail closed if not ready;
        // no user's keystroke will launch another process.
        DispatchQueue.main.asyncAfter(deadline:.now()+60){[weak self] in
            guard let self,self.epoch==token,!self.ready else{return}
            self.service(.timeout,.load,since:self.loadingSince);self.stop()
        }
    }
    private func workerEnded(){
        if let start=loadingSince {service(.fault,.load,since:start)}
        else if pending?.reply != nil || waiting != nil {
            pending?.receipt?.outcome(6);waiting?.job.receipt?.outcome(6)
        }
        stop()
    }
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,
                               replyHandler:@escaping @MainActor @Sendable (Any?,String?)->Void){
        guard !direct,message.name=="letterSemantic",message.frameInfo.isMainFrame,
              message.webView===web,trusted(message.webView),
              let item=message.body as? [String:Any] else {replyHandler(NSNull(),nil);return}
        guard item["action"] as? String=="suggest" else{handle(item,replyHandler:replyHandler);return}
        let receipt=StageReceipt()
        handle(item,receipt:receipt){value,error in
            replyHandler(["suffix":value ?? NSNull(),"stages":[receipt.nativeWait]+receipt.vector],error)
        }
    }
    private func handle(_ item:[String:Any],receipt:StageReceipt?=nil,replyHandler:@escaping Reply){
        guard let action=item["action"] as? String,let id=item["id"] as? String,SemanticCompletionPolicy.validID(id)
        else {replyHandler(NSNull(),nil);return}
        if action=="cancel",Set(item.keys)==Set(["action","id"]){
            cancel(id);replyHandler(true,nil);return
        }
        // An unrelated concurrent request cannot supersede a live owner.
        // The page must explicitly cancel the previous id before replacing it.
        if pending?.reply != nil || waiting != nil {receipt?.outcome(8)}
        guard enabled,ready,pending?.reply==nil,pending?.id != id,waiting==nil,action=="suggest",
              (Set(item.keys)==Set(["action","id","kind","prefix"]) || Set(item.keys)==Set(["action","id","kind","prefix","recent"])),
              let kind=item["kind"] as? String,let prefix=item["prefix"] as? String,let policy
        else {replyHandler(NSNull(),nil);return}
        let choices=Set(policy.candidates(kind:kind,prefix:prefix))
        let recent=item["recent"] as? String
        if item.keys.contains("recent") && recent==nil {replyHandler(NSNull(),nil);return}
        if !choices.isEmpty {
            guard let grammar=compositionGrammar,!grammar.suppressFixedRoute(prefix:prefix,recent:recent)
            else{replyHandler(NSNull(),nil);return}
        }
        // Recent raw text is used only transiently here; the model receives
        // the mapped signed public lexical cues, never these sentences.
        let context=choices.isEmpty && recent != nil ? compositionGrammar?.contextual(kind:kind,prefix:prefix,recent:recent!,policy:policy):nil
        // If supplied prior context was private or ambiguous, do not
        // silently fall back to a generic generated continuation.
        let group=choices.isEmpty && expansionEnabled && recent==nil ? compositionGrammar?.group(kind:kind,prefix:prefix,policy:policy):nil
        guard !choices.isEmpty || group != nil || context != nil else{replyHandler(NSNull(),nil);return}
        // The same signed positive-evidence shortlist is checked in the worker.
        // Unique high-confidence choices never consume a model request or slot.
        if let context,let grammar=compositionGrammar {
            let shortlist=grammar.contextualShortlist(context)
            if let candidate=shortlist.first {
                let accepted = !prefix.hasSuffix(candidate) && grammar.acceptsContext(candidate,context:context)
                receipt?.vector[0]=4
                receipt?.outcome(accepted ? 0 : 4)
                replyHandler(accepted ? candidate as Any : NSNull(),nil)
                return
            }
            // Existing global generated-continuation opt-in controls only
            // an explicitly bounded fallback when no deterministic result exists.
            guard expansionEnabled,!grammar.contextualFallbackOptions(context).isEmpty else{replyHandler(NSNull(),nil);return}
        }
        let job=Pending(id:id,choices:choices,composeGroup:group,contextual:context,receipt:receipt,reply:replyHandler)
        var request:[String:Any]=["id":id,"kind":kind,"prefix":prefix]
        if group != nil {request["mode"]="compose"}
        if let context {request["mode"]="context-fallback";request["hints"]=context.hints;request["used"]=context.used}
        enqueue(job,request:request)
    }
    // Invoked only from the live native text view. WebKit cannot dispatch a
    // prediction by posting an action to letterSemantic. Scope is opaque
    // outside the host and changes on field/session/kind or language switch.
    func predict(owner:String,request:[String:String],
                 measure:(@MainActor (Bool,[Int])->Void)?=nil,
                 notify:Observe?=nil,
                 receive:@escaping @MainActor @Sendable ([String],Bool)->Void)->(@MainActor ()->Void)? {
        guard direct,ready,trusted(web),web?.isLoading==false,
              let editorID,request["grant"]==editorID,
              let field=request["field"],field=="body" || field=="title",
              let kind=request["kind"],policy?.kinds.contains(kind)==true,kind != "纪要",
              let prefix=request["prefix"],ContinuationPolicy.allowed(prefix) else{return nil}
        let language=NSTextInputContext.current?.selectedKeyboardInputSource ?? ""
        let scopeKey=[owner,field,kind,language]
        if scopeKey != activeScope?.key {activeScope=(scopeKey,identifier())}
        guard let scope=activeScope?.id else{return nil}
        if let old=waiting?.job.id {cancel(old)}
        if let old=pending?.id {cancel(old)}
        guard direct,ready else{return nil}
        let id=identifier()
        let job=Pending(id:id,choices:[],composeGroup:nil,contextual:nil,reply:{ value,_ in
            guard let receipt=value as? PredictionReceipt else{receive([],true);return}
            measure?(receipt.finished,receipt.times)
            receive(receipt.words,receipt.finished)
        },predictionLeft:String(prefix.filter{ !$0.isWhitespace }.suffix(16)),notify:notify)
        enqueue(job,request:["id":id,"scope":scope,"kind":kind,"field":field,"prefix":prefix])
        return { [weak self] in self?.cancel(id) }
    }
    private func identifier()->String {
        UUID().uuidString.replacingOccurrences(of:"-",with:"").lowercased()
    }
    private struct PredictionReceipt {
        let times:[Int]
        let words:[String]
        let finished:Bool
    }
    private func consumePrediction(_ item:[String:Any])->Bool {
        guard ready,Set(item.keys)==Set(["id","phase","options","timing"]),
              let id=item["id"] as? String,var current=pending,current.id==id,
              let left=current.predictionLeft,let phase=item["phase"] as? String,
              phase=="first" || phase=="end",let values=item["options"] as? [String],
              values.count<=(phase=="first" ? 3:4),Set(values).count==values.count,
              let timing=ContinuationPolicy.timings(item["timing"]) else{return false}
        let end=phase=="end"
        if end {
            // Further generation may append a longer alternative. A timeout
            // may omit the entire list. A chosen or visible word cannot change.
            let first=current.firstOptions ?? []
            guard values.isEmpty || (values.starts(with:first) && values.count<=first.count+1) else{return false}
            pending=nil
        }else{
            guard current.firstOptions==nil,!values.isEmpty else{return false}
            current.firstOptions=values
            pending=current
        }
        guard let reply=current.reply else{return true}
        guard DispatchTime.now()<current.deadline,trusted(web),web?.isLoading==false else {
            let expired=DispatchTime.now()>=current.deadline
            if end {current.notify?(expired ? .timeout:.cancelled);reply(NSNull(),nil)}
            else{cancel(id,timeout:expired)}
            return true
        }
        var safe=values.filter{ContinuationPolicy.permitted($0,after:left)}
#if LETTER_PERSONAL_PREVIEW
        if PersonalPreview.enabled && !expansionEnabled {
            // The first batch can already contain words. Keep only model-proposed
            // single characters, never cut a multi-character answer to fit.
            safe.removeAll{$0.count != 1}
        }
#endif
        if end && timing[0]==0 {current.notify?(.unavailable)}
        onPredictionTiming?(end,timing)
        reply(PredictionReceipt(times:timing,words:safe,finished:end),nil)
        return true
    }
    private func enqueue(_ job:Pending,request:[String:Any]){
        let id=job.id
        // Count any wait against the same end-to-end reply budget. Timers
        // hold only opaque identifiers, never text, choices or callbacks.
        let ticket=job.ticket
        DispatchQueue.main.asyncAfter(deadline:job.deadline){[weak self] in
            guard let self,self.pending?.ticket==ticket || self.waiting?.job.ticket==ticket else{return}
            self.cancel(id,timeout:true)
        }
        let next=Waiting(job:job,payload:request)
        if pending != nil {waiting=next;return}
        launch(next)
    }
    private func launch(_ next:Waiting){
        let ticket=next.job.ticket
        pending=next.job
        next.job.receipt?.launched()
        guard send(next.payload) else{next.job.notify?(.writeFailed);next.job.receipt?.outcome(6);stop();return}
        next.job.notify?(.sent)
        // A single stuck token/kernel is a session failure, not an excuse to
        // spawn another model. Explicit opt-in is needed again.
        DispatchQueue.main.asyncAfter(deadline:.now()+5){[weak self] in
            guard let self,self.pending?.ticket==ticket else{return}
            self.service(.fallback,.inference);self.stop()
        }
    }
    private func send(_ value:[String:Any])->Bool{
        guard let input,let bytes=try? JSONSerialization.data(withJSONObject:value),bytes.count<=2047 else{return false}
        do {var line=bytes;line.append(10);try input.write(contentsOf:line);return true}
        catch{return false}
    }
    private func cancel(_ id:String,timeout:Bool=false){
        if let next=waiting,next.job.id==id {
            waiting=nil
            next.job.notify?(timeout ? .timeout:.cancelled)
            next.job.receipt?.outcome(timeout ? 1 : 2)
            next.job.reply?(NSNull(),nil)
            return // This id never reached the worker.
        }
        guard var current=pending,current.id==id,current.reply != nil else{return}
        current.notify?(timeout ? .timeout:.cancelled)
        current.receipt?.outcome(timeout ? 1 : 2)
        let reply=current.reply;current.reply=nil;pending=current
        reply?(NSNull(),nil)
        if !send(["cancel":id]){stop()}
    }
    private func receive(_ data:Data){
        consume(data)
        if pending==nil,waiting != nil {resumeWaiting(pageTrusted:trusted(web))}
    }
    private func resumeWaiting(pageTrusted:Bool,now:DispatchTime = .now()){
        guard pending==nil,let next=waiting else{return}
        waiting=nil
        guard buffer.isEmpty else{next.job.notify?(.unavailable);next.job.receipt?.outcome(7);next.job.reply?(NSNull(),nil);stop();return}
        guard pageTrusted,ready,now<next.job.deadline,!next.job.needsExpansion || expansionEnabled
        else{next.job.notify?(now>=next.job.deadline ? .timeout:.cancelled);next.job.receipt?.outcome(now>=next.job.deadline ? 1 : 2);next.job.reply?(NSNull(),nil);return}
        launch(next)
    }
    private func consume(_ data:Data){
        guard enabled,buffer.count+data.count<=4096 else{stop();return}
        buffer.append(data)
        while let newline=buffer.firstIndex(of:10){
            let line=Data(buffer.prefix(upTo:newline));buffer.removeSubrange(...newline)
            guard line.count<=2048,let item=try? JSONSerialization.jsonObject(with:line) as? [String:Any] else{stop();return}
            if !ready,Set(item.keys)==Set(["ready"]),let flag=item["ready"] as? NSNumber,
               CFGetTypeID(flag)==CFBooleanGetTypeID(),flag.boolValue {
                guard session.phase == .starting,checking==nil else{stop();return}
                if let start=loadingSince {service(.loaded,since:start);loadingSince=nil}
                withEditor(web?.window,.grant){[weak self] _ in
                    guard let self else{return}
                    guard self.child?.isRunning==true,self.session.verified() else{self.stop();return}
                    self.updateMenu()
                }
                continue
            }
            if direct {
                guard consumePrediction(item) else{stop();return}
                continue
            }
            guard ready,let id=item["id"] as? String,let current=pending,current.id==id else {
                pending?.receipt?.outcome(7);stop();return
            }
            if let receipt=current.receipt {
                let route = current.contextual != nil ? 3 : current.composeGroup != nil ? 2 : 1
                guard Set(item.keys)==Set(["id","suffix","stages"]),
                      receipt.read(item["stages"],route:route,selected:item["suffix"] is String)
                else{receipt.outcome(7);stop();return}
            } else if Set(item.keys) != Set(["id","suffix"]) {stop();return}
            pending=nil
            if item["suffix"] is NSNull {current.reply?(NSNull(),nil);continue}
            guard let suffix=item["suffix"] as? String else{current.receipt?.outcome(7);current.reply?(NSNull(),nil);stop();return}
            let permitted:Bool
            if let context=current.contextual {permitted=compositionGrammar?.acceptsContextFallback(suffix,context:context)==true}
            else if let group=current.composeGroup {permitted=compositionGrammar?.accepts(suffix,group:group)==true}
            else{permitted=current.choices.contains(suffix)}
            guard permitted else{current.receipt?.outcome(7);current.reply?(NSNull(),nil);stop();return}
            // Revoking expansion can cross an already-written, valid reply.
            // Still validate it, but do not revoke the independent base session.
            if (current.needsExpansion && !expansionEnabled) || DispatchTime.now()>=current.deadline {
                current.receipt?.outcome(DispatchTime.now()>=current.deadline ? 1 : 2)
                current.reply?(NSNull(),nil);continue
            }
            current.reply?(suffix,nil)
        }
    }
    func stop(){
#if LETTER_PERSONAL_PREVIEW
        if automaticStart && session.phase == .starting {unavailable=true}
        automaticStart=false
#endif
        checking=nil;editorID=nil;loadingSince=nil
        session.revoke()
        if let pausedChild,pausedChild.isRunning{drainingWorker=pausedChild}
        pausedChild=nil
        tearDownWorker()
        direct=false
        updateMenu()
    }
    private func tearDownWorker(){
        epoch=UUID()
        pending?.notify?(.unavailable);waiting?.job.notify?(.unavailable)
        let reply=pending?.reply,next=waiting?.job.reply
        pending=nil;waiting=nil
        activeScope=nil
        if direct {onPredictionEnd?()}
        reply?(NSNull(),nil);next?(NSNull(),nil)
        output?.readabilityHandler=nil
        try? input?.close();try? output?.close();input=nil;output=nil
        if let child,child.isRunning{drainingWorker=child;_ = Darwin.kill(child.processIdentifier,SIGKILL)}
        child=nil;buffer.removeAll();policy=nil;compositionGrammar=nil
    }
}
