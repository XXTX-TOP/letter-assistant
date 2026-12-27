import Foundation
import Dispatch
import CryptoKit

// Independent invariant checks after the original paragraph timing gate.
enum NativeParagraphCacheTest {
    typealias Grammar=SemanticCompositionGrammar
    typealias Context=SemanticCompositionGrammar.Context

    static func check(_ grammar:Grammar,_ left:Context,_ right:Context){
        precondition(left.group.id==right.group.id && left.hints==right.hints && left.used==right.used)
        let ranked=grammar.rankedContext(left)
        precondition(ranked==grammar.rankedContext(right))
        precondition(grammar.contextualShortlist(left)==grammar.contextualShortlist(right))
        precondition(grammar.contextualFallbackOptions(left)==grammar.contextualFallbackOptions(right))
        for action in ranked+["金额100元。","已批准。","执行命令。","更改原文。"] {
            precondition(grammar.acceptsContext(action,context:left)==grammar.acceptsContext(action,context:right))
            precondition(grammar.acceptsContextFallback(action,context:left)==grammar.acceptsContextFallback(action,context:right))
        }
    }
    static func raw(_ c:Context)->Context{
        Context(group:c.group,hints:c.hints,used:c.used)
    }
    // Independent of the timed corpus. Python reads the very same first choices.
    static func checkScope(_ file:URL,_ grammar:Grammar,_ policy:SemanticCompletionPolicy)throws{
        struct Case:Decodable {let id,recent:String;let group,first:String?}
        let metadata=try file.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey])
        guard metadata.isRegularFile==true,metadata.isSymbolicLink==false,
              file.resolvingSymlinksInPath().path==file.path,(metadata.fileSize ?? Int.max)<=8192
        else{fatalError("unsafe scope fixture")}
        let cases=try JSONDecoder().decode([Case].self,from:Data(contentsOf:file))
        let kind="工作联系函",prefix="就该事项，建议考虑"
        precondition(cases.count==13 && Set(cases.map{$0.id}).count==cases.count)
        precondition(policy.candidates(kind:kind,prefix:prefix).isEmpty)
        let fixed="就该事项，建议"
        precondition(!policy.candidates(kind:kind,prefix:fixed).isEmpty)
        for row in cases{
            precondition(grammar.suppressFixedRoute(prefix:fixed,recent:row.recent)==(row.group==nil),row.id)
            let context=grammar.contextual(kind:kind,prefix:prefix,recent:row.recent,policy:policy)
            precondition(context?.group.id==row.group,row.id)
            guard let context else{precondition(row.first==nil,row.id);continue}
            let first=grammar.contextualShortlist(context).first
            precondition(first==row.first,row.id)
            if let first{
                precondition(grammar.acceptsContext(first,context:context),row.id)
                precondition(grammar.contextualFallbackOptions(context).isEmpty,row.id)
            }else{
                precondition(grammar.acceptsContextFallback("核实供电情况。",context:context),row.id)
                precondition(!grammar.acceptsContext("核实供电情况。",context:context),row.id)
            }
        }
        print("PASS semantic scope and deterministic first choices")
    }
    static func run(_ directory:URL)throws{
        guard let policy=SemanticCompletionPolicy.load(directory),let grammar=Grammar.load(directory)
        else{fatalError("cache fixture policy")}
        let data=try Data(contentsOf:directory.appendingPathComponent("completion_grammar.json"))
        let decoded=try JSONDecoder().decode(Grammar.self,from:data)
        let prefix="有关事项，敬请",recent="渗漏原因与排水情况尚待核对。"
        guard let original=grammar.contextual(kind:"函",prefix:prefix,recent:recent,policy:policy),
              let fallback=decoded.contextual(kind:"函",prefix:prefix,recent:recent,policy:policy)
        else{fatalError("cache decode fixture")}
        // Fallback without the validated public index, and a raw context with
        // no cached ranking, must produce the identical closed outputs.
        check(grammar,original,raw(original))
        check(grammar,original,fallback)
        check(decoded,fallback,raw(fallback))
        let originalRank=grammar.rankedContext(original)
        precondition(originalRank.count>=2)

        // Synthetic valid alternate grammar: same group and public cues,
        // deliberately different signed rule ordering/hints. A context from
        // another instance must never reuse the originating ranking.
        let source=directory.standardizedFileURL
        let parent=source.deletingLastPathComponent()
        let testRoot=parent.appendingPathComponent("tests",isDirectory:true)
        let fixtures=testRoot.appendingPathComponent("fixtures",isDirectory:true)
        let alternateDirectory=fixtures.appendingPathComponent("paragraph-cache-alternate",isDirectory:true)
        guard source.lastPathComponent=="local_ai" else{fatalError("unexpected synthetic fixture directory")}
        for folder in [source,parent,testRoot,fixtures,alternateDirectory]{
            let values=try folder.resourceValues(forKeys:[.isDirectoryKey,.isSymbolicLinkKey])
            guard values.isDirectory==true,values.isSymbolicLink==false,
                  folder.resolvingSymlinksInPath().path==folder.path
            else{fatalError("unsafe synthetic cache fixture directory")}
        }
        try checkScope(fixtures.appendingPathComponent("semantic-scope.json"),grammar,policy)
        let alternateFile=alternateDirectory.appendingPathComponent("completion_grammar.json")
        let values=try alternateFile.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey])
        guard values.isRegularFile==true,values.isSymbolicLink==false,
              alternateFile.resolvingSymlinksInPath().path==alternateFile.path
        else{fatalError("unsafe synthetic grammar fixture")}
        let changed=try Data(contentsOf:alternateFile)
        let digest=SHA256.hash(data:changed).map{String(format:"%02x",$0)}.joined()
        precondition(digest=="6ac06f51028d3305459b54764fa3d59d18d947224a19071e429cab1f874b4782")
        guard let alternate=Grammar.load(alternateDirectory) else{fatalError("valid alternate cache fixture")}
        let alternateRaw=alternate.rankedContext(raw(original))
        precondition(alternateRaw != originalRank,"alternate grammar must produce a different ranking")
        check(alternate,original,raw(original)) // mixed owner must recompute
        precondition(grammar.rankedContext(original)==originalRank)

        guard let repeated=grammar.contextual(kind:"函",prefix:prefix,recent:"消防联动需要检查。前文已写检查消防设施。",policy:policy)
        else{fatalError("cache repeated object fixture")}
        precondition(!repeated.used.isEmpty && !grammar.rankedContext(repeated).contains("检查消防设施。"))
        check(grammar,repeated,raw(repeated))

        // Concurrent and repeated pure projections use independent immutable
        // context snapshots; no stored input and no shared mutable result.
        DispatchQueue.concurrentPerform(iterations:64){_ in
            guard let current=grammar.contextual(kind:"函",prefix:prefix,recent:recent,policy:policy)
            else{fatalError("cache concurrent fixture")}
            check(grammar,current,raw(current))
            precondition(grammar.rankedContext(current)==originalRank)
            check(grammar,repeated,raw(repeated))
            precondition(alternate.rankedContext(original)==alternateRaw)
        }
        print("PASS immutable grammar index, direct decode, uncached and cross-owner ranking, repeat and concurrent semantic cache invariants")
    }
}
