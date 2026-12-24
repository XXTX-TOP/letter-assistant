import Foundation

@main
struct NativeAITest {
    @MainActor static func main() {
        func request(_ text: String, field: String = "body") -> LocalAIRequest? {
            LocalAIRequest(selection: ["field":field,"text":text])
        }
        precondition(request("原文（示例）")?.text == "原文（示例）")
        let factualFixture = "拟于2026年12月25日办理，金额100.20元，尚未审批。"
        precondition(request(factualFixture)?.text == factualFixture) // input preserved, not an inference claim
        for field in LocalAIRequest.allowedFields { precondition(request("示例",field:field) != nil) }
        for field in ["password","sender","docDate","wordAfter","rawLetter"] {
            precondition(request("示例",field:field) == nil)
        }
        precondition(LocalAIRequest(selection:nil) == nil)
        precondition(LocalAIRequest(selection:["field":"body","text":1]) == nil)
        precondition(request(" \n ") == nil)
        precondition(request("a\0b") == nil)
        precondition(request(String(repeating:"文",count:800)) != nil)
        precondition(request(String(repeating:"文",count:801)) == nil)
        precondition(request(String(repeating:"😀",count:401)) == nil) // UTF-16 boundary
        precondition(LocalAIRequest.checkedSuggestion(" \n ") == nil)
        precondition(LocalAIRequest.checkedSuggestion(String(repeating:"文",count:1601)) == nil)
        precondition(LocalAIRequest.checkedSuggestion(" 建议内容 \n") == "建议内容")
        var state = LocalAIReviewState()
        let cancelled = state.start()
        state.cancel()
        precondition(state.result == nil)
        precondition(!state.complete(cancelled,suggestion:"不应出现"))
        let older = state.start()
        let active = state.start()
        precondition(!state.complete(older,suggestion:"过期内容"))
        precondition(state.result == nil)
        precondition(state.complete(active,suggestion:" 当前建议 "))
        precondition(state.result == "当前建议")
        precondition(!state.complete(active,suggestion:"不可二次完成"))
        state.cancel()
        precondition(state.result == nil)
        for action in LocalAIAction.allCases {
            precondition(!action.instruction.isEmpty && !action.label.isEmpty)
        }
#if LETTER_DISABLE_FOUNDATION_MODELS || arch(x86_64)
        precondition(LocalAIProvider.unavailableReason() != nil)
#else
        if #available(macOS 26.0, *) {
            // Never send even a synthetic prompt from CI: Apple Intelligence
            // hardware, download, locale and region remain device-specific.
            _ = LocalAIProvider.unavailableReason()
        } else {
            precondition(LocalAIProvider.unavailableReason() != nil)
        }
#endif
        print("Local AI input bounds, output validation, cancellation and availability checks passed; no inference performed")
    }
}
