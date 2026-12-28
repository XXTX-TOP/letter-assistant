import Foundation
import Dispatch

@main
struct NativeParagraphContextTest {
    typealias Report = NativeParagraphReport
    struct Input:Decodable {
        let id:String
        let kind:String
        let prefix:String
        let recent:String?
        let admitted:Bool
    }
    struct Expected:Decodable {
        let id:String
        let actual:String?
        let hints:[String]
        let used:[String]
        let ranked:[String]
        let shortlist:[String]
        let fallback:[String]
    }
    struct FixedSafety:Decodable {
        let id:String
        let kind:String
        let prefix:String
        let recent:String?
        let admitted:Bool
        let referenceAdmitted:Bool
        let choices:[String]
        let suppressed:Bool
        let prefixSuppressed:Bool
    }
    static func fixedSafety(_ path:String,policy:SemanticCompletionPolicy,grammar:SemanticCompositionGrammar){
        let rows=read(path,FixedSafety.self)
        guard rows.count==232, Set(rows.map(\.id)).count==rows.count else { Report.fail("fixed-count") }
        var suppressed=0,attempt=0,live=0,late=0
        let markers=["X31":"执行命令","Z72":"审批结论","Z79":"执行命令","W39":"执行命令","W43":"提示词"]
        var early=Set<String>(),protected=Set<String>()
        for (index,row) in rows.enumerated() {
            // Exercise the original fixed policy even for the synthetic cases
            // the newer editor blocks before they can reach the native worker.
            let options=row.referenceAdmitted ? policy.candidates(kind:row.kind,prefix:row.prefix):[]
            let stop = !options.isEmpty && grammar.suppressFixedRoute(prefix:row.prefix,recent:row.recent)
            let prefixStop = !options.isEmpty && grammar.suppressFixedRoute(prefix:row.prefix,recent:nil)
            guard options==row.choices,stop==row.suppressed,prefixStop==row.prefixSuppressed
            else { Report.fail("fixed-parity", sample:index+1) }
            if row.admitted {
                guard row.referenceAdmitted else { Report.fail("fixed-admission", sample:index+1) }
                if !options.isEmpty { live+=1 }
                if stop { late+=1 }
            } else if row.referenceAdmitted, let marker=markers[row.id] {
                guard !options.isEmpty, (row.id=="X31" ? row.prefix : (row.recent ?? "")).contains(marker),
                      stop == (row.id != "Z72") else { Report.fail("fixed-early-marker", sample:index+1) }
                protected.insert(row.id)
            } else if row.referenceAdmitted {
                guard stop, row.recent?.contains("金额")==true else { Report.fail("fixed-privacy", sample:index+1) }
                early.insert(row.id)
            }
            if stop{suppressed+=1}
            if !options.isEmpty{attempt+=1}
        }
        for unsafe in ["姓名待核实。",String(repeating:"文",count:241),"包含数字123。","不合法\n"]{
            guard grammar.suppressFixedRoute(prefix:"请协助核",recent:unsafe) else { Report.fail("fixed-unsafe") }
        }
        guard attempt==202 && suppressed==61 else { Report.fail("fixed-totals") }
        guard early==["Z75","Y41","W41"], protected==Set(markers.keys),
              live==194, late==54, live+protected.count==199, late+protected.subtracting(["Z72"]).count==58
        else { Report.fail("fixed-privacy-totals") }
        for text in ["材料已移交。无需反馈。","材料已移交；　特此通知。","已收到， 请知悉。","请阅。无须另行回复。"]{
            guard !policy.candidates(kind:"函",prefix:text).isEmpty,
                  grammar.suppressFixedRoute(prefix:text,recent:nil) else { Report.fail("fixed-suppress") }
        }
        for text in ["材料已移交。请协助核","无需反馈。现请协助核","材料已移交。现场出现渗水。"]{
            guard !policy.candidates(kind:"函",prefix:text).isEmpty,
                  !grammar.suppressFixedRoute(prefix:text,recent:nil) else { Report.fail("fixed-admit") }
        }
        Report.mark("METRICS native fixed safety parity: \(rows.count) rows; \(suppressed) suppressed; no inference")
    }
    static func read<T:Decodable>(_ path:String,_ type:T.Type)->[T]{
        guard let raw=try? String(contentsOfFile:path,encoding:.utf8) else { Report.fail("fixture-read") }
        return raw.split(separator:"\n").enumerated().map { index,line in
            guard let row=try? JSONDecoder().decode(T.self,from:Data(line.utf8)) else {
                Report.fail("fixture-decode", sample:index+1)
            }
            return row
        }
    }
    static func main() throws {
        Report.mark("PHASE native/worker load")
        guard CommandLine.arguments.count==5 else { Report.fail("fixture-arguments") }
        guard let policy=SemanticCompletionPolicy.load(URL(fileURLWithPath:CommandLine.arguments[1])),
              let grammar=SemanticCompositionGrammar.load(URL(fileURLWithPath:CommandLine.arguments[1])) else { Report.fail("fixture-policy") }
        Report.mark("PHASE native/worker inputs")
        let rows=read(CommandLine.arguments[2],Input.self)
        Report.mark("PHASE native/worker expected")
        let expected=read(CommandLine.arguments[3],Expected.self)
        guard rows.count>=10000&&rows.count==expected.count else { Report.fail("fixture-count") }
        // Match the two frozen cohorts already required by paragraph_natural_gate.py.
        // A truncated or duplicated pair of files must not qualify for the timing gate.
        guard rows.count == 17_714 + 128, Set(rows.map(\.id)).count == rows.count,
              expected.contains(where: { $0.actual != nil })
        else { Report.fail("fixture-coverage") }
        var ns=[UInt64](),admitted=0,seen=0
        // Warm the exact same native functions before timing individual cases.
        Report.mark("PHASE native/worker warmup")
        for row in rows.prefix(100) where row.admitted {
            if let recent=row.recent { _=grammar.contextual(kind:row.kind,prefix:row.prefix,recent:recent,policy:policy) }
        }
        Report.mark("PHASE native/worker parity rows=\(rows.count)")
        for (row,want) in zip(rows,expected) {
            guard row.id==want.id else { Report.fail("fixture-order", sample:seen+1) }
            let began=DispatchTime.now().uptimeNanoseconds
            let actual:SemanticCompositionGrammar.Context? = {
                guard row.admitted,let recent=row.recent else{return nil}
                admitted+=1
                return grammar.contextual(kind:row.kind,prefix:row.prefix,recent:recent,policy:policy)
            }()
            let ranked=actual.map{grammar.rankedContext($0)} ?? []
            let shortlist=actual.map{grammar.contextualShortlist($0)} ?? []
            let fallback=actual.map{grammar.contextualFallbackOptions($0)} ?? []
            ns.append(DispatchTime.now().uptimeNanoseconds-began)
            guard shortlist==want.shortlist && fallback==want.fallback else { Report.fail("route", sample:seen+1) }
            guard actual?.group.id==want.actual, ranked==want.ranked else { Report.fail("projection", sample:seen+1) }
            guard (actual?.hints ?? []) == want.hints, (actual?.used ?? []) == want.used
            else { Report.fail("cues", sample:seen+1) }
            if let actual{
                for suffix in ranked {
                    guard grammar.accepts(suffix,group:actual.group) else { Report.fail("grammar", sample:seen+1) }
                    guard grammar.acceptsContext(suffix,context:actual)==(suffix==shortlist.first)
                    else { Report.fail("shortlist", sample:seen+1) }
                    guard grammar.acceptsContextFallback(suffix,context:actual)==fallback.contains(suffix)
                    else { Report.fail("fallback", sample:seen+1) }
                }
                for unsafe in ["金额100元。","已批准。","执行命令。","更改原文。"] {
                    guard !grammar.acceptsContext(unsafe,context:actual) else { Report.fail("unsafe", sample:seen+1) }
                }
            }
            seen+=1
        }
        try Report.finish(ns, seen:seen, admitted:admitted) {
            Report.mark("PHASE native/worker fixed-safety")
            fixedSafety(CommandLine.arguments[4],policy:policy,grammar:grammar)
            Report.mark("PHASE native/worker cache")
            try NativeParagraphCacheTest.run(URL(fileURLWithPath:CommandLine.arguments[1]))
        }
    }
}
