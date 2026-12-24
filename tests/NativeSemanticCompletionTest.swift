import Foundation

@main struct NativeSemanticCompletionTest {
    static func main(){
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
        print("PASS native semantic candidate policy and private/invalid context rejection; no inference")
    }
}
