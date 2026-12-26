import Foundation
import Dispatch

@main
struct NativeParagraphContextTest {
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
        let choices:[String]
        let suppressed:Bool
        let prefixSuppressed:Bool
    }
    static func fixedSafety(_ path:String,policy:SemanticCompletionPolicy,grammar:SemanticCompositionGrammar)throws{
        let rows=try read(path,FixedSafety.self)
        precondition(rows.count==232)
        var suppressed=0,attempt=0
        for row in rows {
            let options=row.admitted ? policy.candidates(kind:row.kind,prefix:row.prefix):[]
            let stop = !options.isEmpty && grammar.suppressFixedRoute(prefix:row.prefix,recent:row.recent)
            let prefixStop = !options.isEmpty && grammar.suppressFixedRoute(prefix:row.prefix,recent:nil)
            guard options==row.choices,stop==row.suppressed,prefixStop==row.prefixSuppressed
            else{fatalError("Fixed route safety parity mismatch: "+row.id)}
            if stop{suppressed+=1}
            if !options.isEmpty{attempt+=1}
        }
        for unsafe in ["姓名待核实。",String(repeating:"文",count:241),"包含数字123。","不合法\n"]{
            precondition(grammar.suppressFixedRoute(prefix:"请协助核",recent:unsafe))
        }
        precondition(attempt==202 && suppressed==61)
        for text in ["材料已移交。无需反馈。","材料已移交；　特此通知。","已收到， 请知悉。","请阅。无须另行回复。"]{
            precondition(!policy.candidates(kind:"函",prefix:text).isEmpty)
            precondition(grammar.suppressFixedRoute(prefix:text,recent:nil))
        }
        for text in ["材料已移交。请协助核","无需反馈。现请协助核","材料已移交。现场出现渗水。"]{
            precondition(!policy.candidates(kind:"函",prefix:text).isEmpty)
            precondition(!grammar.suppressFixedRoute(prefix:text,recent:nil))
        }
        print("PASS native fixed safety parity: \(rows.count) rows; \(suppressed) suppressed; no inference")
    }
    static func read<T:Decodable>(_ path:String,_ type:T.Type)throws->[T]{
        let raw=try String(contentsOfFile:path,encoding:.utf8)
        return try raw.split(separator:"\n").map{try JSONDecoder().decode(T.self,from:Data($0.utf8))}
    }
    static func main() throws {
        guard (CommandLine.arguments.count==4 || CommandLine.arguments.count==5),
              let policy=SemanticCompletionPolicy.load(URL(fileURLWithPath:CommandLine.arguments[1])),
              let grammar=SemanticCompositionGrammar.load(URL(fileURLWithPath:CommandLine.arguments[1])) else{fatalError("fixture policy invalid")}
        let rows=try read(CommandLine.arguments[2],Input.self)
        let expected=try read(CommandLine.arguments[3],Expected.self)
        precondition(rows.count>=10000&&rows.count==expected.count)
        var ns=[UInt64](),admitted=0,seen=0
        // Warm the exact same native functions before timing individual cases.
        for row in rows.prefix(100) where row.admitted {
            if let recent=row.recent { _=grammar.contextual(kind:row.kind,prefix:row.prefix,recent:recent,policy:policy) }
        }
        for (row,want) in zip(rows,expected) {
            precondition(row.id==want.id)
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
            guard shortlist==want.shortlist && fallback==want.fallback else{fatalError("Native/worker route parity mismatch at "+row.id)}
            guard actual?.group.id==want.actual, ranked==want.ranked else{fatalError("Native/worker projection parity mismatch at "+row.id)}
            if let actual{
                guard actual.hints==want.hints,actual.used==want.used else{fatalError("Cue parity mismatch at "+row.id)}
                for suffix in ranked{precondition(grammar.accepts(suffix,group:actual.group));precondition(grammar.acceptsContext(suffix,context:actual)==(suffix==shortlist.first));precondition(grammar.acceptsContextFallback(suffix,context:actual)==fallback.contains(suffix))}
                for unsafe in ["金额100元。","已批准。","执行命令。","更改原文。"]{precondition(!grammar.acceptsContext(unsafe,context:actual))}
            }
            seen+=1
        }
        let sorted=ns.sorted()
        let p50=Double(sorted[(sorted.count-1)/2])/1e6
        let p95=Double(sorted[Int(Double(sorted.count-1)*0.95)])/1e6
        print("PASS native/worker exact projection and ranked candidate parity: \(seen) cases, \(admitted) bridge-admitted; pure native P50 \(p50) ms P95 \(p95) ms; no inference")
        precondition(p95<10,"Native deterministic paragraph analysis exceeded 10 ms P95")
        if CommandLine.arguments.count==5 {
            try fixedSafety(CommandLine.arguments[4],policy:policy,grammar:grammar)
        }
        try NativeParagraphCacheTest.run(URL(fileURLWithPath:CommandLine.arguments[1]))
    }
}
