import Cocoa
import CoreFoundation
import Darwin
import Foundation
import WebKit

// One signed, neutral suffix vocabulary shared with the Python worker.
// The model never supplies arbitrary text: the native bridge independently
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

@MainActor
final class NativeSemanticCompletion:NSObject,WKScriptMessageHandlerWithReply {
    typealias Reply = @MainActor @Sendable (Any?,String?)->Void
    private struct Pending {
        let id:String
        let choices:Set<String>
        let composeGroup:SemanticCompositionGrammar.Group?
        let contextual:SemanticCompositionGrammar.Context?
        var reply:Reply?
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
    private var policy:SemanticCompletionPolicy?
    private var compositionGrammar:SemanticCompositionGrammar?
    private var expansionEnabled:Bool{UserDefaults.standard.bool(forKey:"localAI.semanticComposition")}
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
            command="window.letterSemanticCompletion?.setReady?.(true,'\(editorID)')"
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
        if !expansionEnabled {
            if let next=waiting?.job,next.needsExpansion {cancel(next.id)}
            if let current=pending,current.needsExpansion {cancel(current.id)}
        }
        updateMenu()
        if ready,trusted(web){
            web?.evaluateJavaScript("window.letterSemanticCompletion?.notify?.()",completionHandler:nil)
        }
    }
    private func updateMenu(){
        switch session.phase {
        case .off: menuItem?.title="启用本机 AI 行内补全（实验）"
        case .starting: menuItem?.title="关闭本机 AI 行内补全（加载中）"
        case .ready: menuItem?.title="关闭本机 AI 行内补全（就绪）"
        case .paused: menuItem?.title="关闭本机 AI 行内补全（本地工具暂停）"
        }
        menuItem?.state=session.authorized ? .on:.off
        expansionItem?.title="允许无确定候选时生成短续写（实验）"
        expansionItem?.state=expansionEnabled ? .on:.off
        if !enabled,trusted(web){
            // A pause preserves the binding only. Stop invalidates it.
            let pin=editorID.map{",'\($0)'"} ?? ""
            web?.evaluateJavaScript("window.letterSemanticCompletion?.setReady?.(false\(pin))",completionHandler:nil)
        }
    }
    // Never starts at app launch or on keystrokes; only explicit menu consent.
    // Existing model/runtime must be present. No install or alternate model.
    func toggle(window:NSWindow){
        if session.authorized || checking != nil {stop();return}
        withEditor(window){[weak self,weak window] id in
            guard let self,let window,!self.session.authorized else{return}
            self.enable(window,editor:id)
        }
    }
    private func enable(_ window:NSWindow,editor:String){
        guard window.attachedSheet==nil,trusted(web),drainingWorker?.isRunning != true else{return}
        drainingWorker=nil
        guard let loaded=SemanticCompletionPolicy.load(Bundle.main.resourceURL),
              let config=LocalQwen.configuration(.qwen3) else{
            let alert=NSAlert()
            alert.messageText="本机 AI 行内补全暂不可用"
            alert.informativeText="此实验功能只使用已安装并核验的 Qwen3 1.7B（MLX）本机模型。请通过原模型管理功能主动准备；不会自动下载或切换。"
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
        let worker=config.script.deletingLastPathComponent().appendingPathComponent("completion.py")
        guard (try? worker.resourceValues(forKeys:[.isRegularFileKey]).isRegularFile)==true,
              (try? worker.resourceValues(forKeys:[.isSymbolicLinkKey]).isSymbolicLink)==false else {stop();return}
        let process=Process(),to=Pipe(),from=Pipe()
        process.executableURL=QwenConfiguration.sandbox
        process.arguments=["-p",QwenConfiguration.sandboxProfile,config.python.path,"-I","-B",worker.path,"--model-dir",config.model.path]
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
                if data.isEmpty {self.stop()}else{self.receive(data)}
            }
        }
        process.terminationHandler={ [weak self] _ in
            DispatchQueue.main.async { [weak self] in
                guard let self,self.epoch==token else{return}
                self.stop()
            }
        }
        do{try process.run()}
        catch{stop();return}
        try? to.fileHandleForReading.close()
        try? from.fileHandleForWriting.close()
        updateMenu()
        // Model verification/load may take time. Fail closed if not ready;
        // no user's keystroke will launch another process.
        DispatchQueue.main.asyncAfter(deadline:.now()+60){[weak self] in
            guard let self,self.epoch==token,!self.ready else{return};self.stop()
        }
    }
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,
                               replyHandler:@escaping @MainActor @Sendable (Any?,String?)->Void){
        guard message.name=="letterSemantic",message.frameInfo.isMainFrame,
              message.webView===web,trusted(message.webView),
              let item=message.body as? [String:Any] else {replyHandler(NSNull(),nil);return}
        handle(item,replyHandler:replyHandler)
    }
    private func handle(_ item:[String:Any],replyHandler:@escaping Reply){
        guard let action=item["action"] as? String,let id=item["id"] as? String,SemanticCompletionPolicy.validID(id)
        else {replyHandler(NSNull(),nil);return}
        if action=="cancel",Set(item.keys)==Set(["action","id"]){
            cancel(id);replyHandler(true,nil);return
        }
        // An unrelated concurrent request cannot supersede a live owner.
        // The page must explicitly cancel the previous id before replacing it.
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
                replyHandler(!prefix.hasSuffix(candidate) && grammar.acceptsContext(candidate,context:context) ? candidate as Any : NSNull(),nil)
                return
            }
            // Existing global generated-continuation opt-in controls only
            // an explicitly bounded fallback when no deterministic result exists.
            guard expansionEnabled,!grammar.contextualFallbackOptions(context).isEmpty else{replyHandler(NSNull(),nil);return}
        }
        let job=Pending(id:id,choices:choices,composeGroup:group,contextual:context,reply:replyHandler)
        var request:[String:Any]=["id":id,"kind":kind,"prefix":prefix]
        if group != nil {request["mode"]="compose"}
        if let context {request["mode"]="context-fallback";request["hints"]=context.hints;request["used"]=context.used}
        // Count any wait against the same end-to-end reply budget. Timers
        // hold only opaque identifiers, never text, choices or callbacks.
        let ticket=job.ticket
        DispatchQueue.main.asyncAfter(deadline:job.deadline){[weak self] in
            guard let self,self.pending?.ticket==ticket || self.waiting?.job.ticket==ticket else{return}
            self.cancel(id)
        }
        let next=Waiting(job:job,payload:request)
        if pending != nil {waiting=next;return}
        launch(next)
    }
    private func launch(_ next:Waiting){
        let ticket=next.job.ticket
        pending=next.job
        guard send(next.payload) else{stop();return}
        // A single stuck token/kernel is a session failure, not an excuse to
        // spawn another model. Explicit opt-in is needed again.
        DispatchQueue.main.asyncAfter(deadline:.now()+5){[weak self] in
            guard let self,self.pending?.ticket==ticket else{return};self.stop()
        }
    }
    private func send(_ value:[String:Any])->Bool{
        guard let input,let bytes=try? JSONSerialization.data(withJSONObject:value),bytes.count<=2047 else{return false}
        do {var line=bytes;line.append(10);try input.write(contentsOf:line);return true}
        catch{return false}
    }
    private func cancel(_ id:String){
        if let next=waiting,next.job.id==id {
            waiting=nil
            next.job.reply?(NSNull(),nil)
            return // This id never reached the worker.
        }
        guard var current=pending,current.id==id,current.reply != nil else{return}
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
        guard buffer.isEmpty else{next.job.reply?(NSNull(),nil);stop();return}
        guard pageTrusted,ready,now<next.job.deadline,!next.job.needsExpansion || expansionEnabled
        else{next.job.reply?(NSNull(),nil);return}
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
                withEditor(web?.window,.grant){[weak self] _ in
                    guard let self else{return}
                    guard self.child?.isRunning==true,self.session.verified() else{self.stop();return}
                    self.updateMenu()
                }
                continue
            }
            guard ready,Set(item.keys)==Set(["id","suffix"]),let id=item["id"] as? String,
                  let current=pending,current.id==id else {stop();return}
            pending=nil
            if item["suffix"] is NSNull {current.reply?(NSNull(),nil);continue}
            guard let suffix=item["suffix"] as? String else{current.reply?(NSNull(),nil);stop();return}
            let permitted:Bool
            if let context=current.contextual {permitted=compositionGrammar?.acceptsContextFallback(suffix,context:context)==true}
            else if let group=current.composeGroup {permitted=compositionGrammar?.accepts(suffix,group:group)==true}
            else{permitted=current.choices.contains(suffix)}
            guard permitted else{current.reply?(NSNull(),nil);stop();return}
            // Revoking expansion can cross an already-written, valid reply.
            // Still validate it, but do not revoke the independent base session.
            if (current.needsExpansion && !expansionEnabled) || DispatchTime.now()>=current.deadline {
                current.reply?(NSNull(),nil);continue
            }
            current.reply?(suffix,nil)
        }
    }
    func stop(){
        checking=nil;editorID=nil
        session.revoke()
        if let pausedChild,pausedChild.isRunning{drainingWorker=pausedChild}
        pausedChild=nil
        tearDownWorker()
        updateMenu()
    }
    private func tearDownWorker(){
        epoch=UUID()
        let reply=pending?.reply,next=waiting?.job.reply
        pending=nil;waiting=nil
        reply?(NSNull(),nil);next?(NSNull(),nil)
        output?.readabilityHandler=nil
        try? input?.close();try? output?.close();input=nil;output=nil
        if let child,child.isRunning{drainingWorker=child;_ = Darwin.kill(child.processIdentifier,SIGKILL)}
        child=nil;buffer.removeAll();policy=nil;compositionGrammar=nil
    }
}
