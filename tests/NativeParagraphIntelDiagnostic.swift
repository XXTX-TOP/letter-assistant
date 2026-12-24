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
    static func read<T:Decodable>(_ path:String,_ type:T.Type)throws->[T]{
        let raw=try String(contentsOfFile:path,encoding:.utf8)
        return try raw.split(separator:"\n").map{try JSONDecoder().decode(T.self,from:Data($0.utf8))}
    }
    // Diagnostic-only: keep original optimized assertions; make failures and
    // progress visible on stderr even when SIGILL aborts buffered stdout.
    @inline(never) static func mark(_ value:String){
        FileHandle.standardError.write(Data((value+"\n").utf8))
    }
    @inline(never) static func checked(_ condition:Bool,_ label:String){
        if !condition {mark("ASSERTION_FAILED "+label)}
        precondition(condition,label)
    }
    static func main() throws {
        let wholeStart=DispatchTime.now().uptimeNanoseconds
        mark("PHASE start")
        guard CommandLine.arguments.count==4,
              let policy=SemanticCompletionPolicy.load(URL(fileURLWithPath:CommandLine.arguments[1])),
              let grammar=SemanticCompositionGrammar.load(URL(fileURLWithPath:CommandLine.arguments[1])) else{mark("ASSERTION_FAILED fixture policy invalid");fatalError("fixture policy invalid")}
        mark("PHASE policy and grammar loaded")
        let rows=try read(CommandLine.arguments[2],Input.self)
        let expected=try read(CommandLine.arguments[3],Expected.self)
        mark("PHASE fixture decoded rows=\(rows.count) expected=\(expected.count)")
        checked(rows.count>=10000&&rows.count==expected.count,"fixture count")
        var ns=[UInt64](),admitted=0,seen=0,flushed=0
        var timingHandle:FileHandle?=nil
        if let path=ProcessInfo.processInfo.environment["PARAGRAPH_DIAG_TIMINGS"]{
            guard FileManager.default.createFile(atPath:path,contents:nil) else{fatalError("diagnostic timing file")}
            timingHandle=try FileHandle(forWritingTo:URL(fileURLWithPath:path))
        }
        defer {try? timingHandle?.close()}
        func flushTimings() throws {
            guard let timingHandle,flushed<ns.count else{return}
            let chunk=(flushed..<ns.count).map{"\(rows[$0].id)\t\(ns[$0])\n"}.joined()
            try timingHandle.write(contentsOf:Data(chunk.utf8))
            flushed=ns.count
        }
        // Warm the exact same native functions before timing individual cases.
        mark("PHASE warmup begin")
        for row in rows.prefix(100) where row.admitted {
            if let recent=row.recent { _=grammar.contextual(kind:row.kind,prefix:row.prefix,recent:recent,policy:policy) }
        }
        mark("PHASE warmup finished")
        for (row,want) in zip(rows,expected) {
            if seen%512==0 {try flushTimings();mark("PROGRESS seen=\(seen)/\(rows.count) next=\(row.id) elapsed_ms=\(Double(DispatchTime.now().uptimeNanoseconds-wholeStart)/1e6)")}
            checked(row.id==want.id,"ordered fixture id "+row.id)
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
            guard shortlist==want.shortlist && fallback==want.fallback else{mark("ASSERTION_FAILED route parity "+row.id);fatalError("Native/worker route parity mismatch at "+row.id)}
            guard actual?.group.id==want.actual, ranked==want.ranked else{mark("ASSERTION_FAILED projection parity "+row.id);fatalError("Native/worker projection parity mismatch at "+row.id)}
            if let actual{
                guard actual.hints==want.hints,actual.used==want.used else{mark("ASSERTION_FAILED cue parity "+row.id);fatalError("Cue parity mismatch at "+row.id)}
                for suffix in ranked{checked(grammar.accepts(suffix,group:actual.group),"ranked grammar acceptance "+row.id);checked(grammar.acceptsContext(suffix,context:actual)==(suffix==shortlist.first),"context shortlist acceptance "+row.id);checked(grammar.acceptsContextFallback(suffix,context:actual)==fallback.contains(suffix),"context fallback acceptance "+row.id)}
                for unsafe in ["金额100元。","已批准。","执行命令。","更改原文。"]{checked(!grammar.acceptsContext(unsafe,context:actual),"unsafe refusal "+row.id)}
            }
            seen+=1
        }
        try flushTimings()
        mark("PHASE loop finished seen=\(seen) admitted=\(admitted)")
        let sorted=ns.sorted()
        let p50=Double(sorted[(sorted.count-1)/2])/1e6
        let p95=Double(sorted[Int(Double(sorted.count-1)*0.95)])/1e6
        mark("METRICS native/worker seen=\(seen) admitted=\(admitted) P50_ms=\(p50) P95_ms=\(p95) max_ms=\(Double(sorted.last!)/1e6)")
        checked(p95<10,"Native deterministic paragraph analysis exceeded 10 ms P95")
        mark("PASS native/worker parity and unchanged P95 gate")
    }
}
