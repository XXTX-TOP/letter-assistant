import Foundation
import Darwin

@main
struct NativeAITest {
    @MainActor static func main() {
        func request(_ text: String, field: String = "body") -> LocalAIRequest? {
            LocalAIRequest(selection: ["field":field,"text":text])
        }
        precondition(request("原文（示例）")?.text == "原文（示例）")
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
        // Fixed paths/argv, explicit backend, bounded JSON, non-executable
        // mock files only. The actual inference smoke is a separate job.
        let fm = FileManager.default
        let root = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try! fm.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? fm.removeItem(at: root) }
        let resources = root.appendingPathComponent("resources")
        let venv = root.appendingPathComponent(".letter-qwen-env")
        let bin = venv.appendingPathComponent("bin")
        let model = root.appendingPathComponent(".letter-qwen25-model")
        for directory in [resources, bin, model] { try! fm.createDirectory(at: directory, withIntermediateDirectories: true) }
        for path in [venv.appendingPathComponent("pyvenv.cfg"), resources.appendingPathComponent("qwen.py"), resources.appendingPathComponent("requirements-macos-arm64-py312.txt")] {
            try! Data("fixture".utf8).write(to: path)
        }
        let python = bin.appendingPathComponent("python")
        try! Data("fixture, never executed".utf8).write(to: python)
        precondition(chmod(python.path, 0o700) == 0)
        try! Data("abc".utf8).write(to: model.appendingPathComponent("config.json"))
        try! Data(#"{"qwen25":{"files":{"config.json":{"size":3}}}}"#.utf8).write(to: resources.appendingPathComponent("qwen_manifest.json"))
        let config = LocalQwen.discover(.qwen25, home: root, resources: resources)
        precondition(config != nil && config?.python.path == python.path && config?.model.path == model.path)
        precondition(config?.arguments == ["-I", "-B", resources.appendingPathComponent("qwen.py").path,
                                          "review", "--model", "qwen25", "--model-dir", model.path])
        precondition(config?.environment["HF_HUB_OFFLINE"] == "1" && config?.environment["HF_TOKEN"] == nil)
        precondition(LocalQwen.discover(.qwen3, home: root, resources: resources) == nil)
        precondition(LocalQwen.discover(.apple, home: root, resources: resources) == nil)
        try! Data("more".utf8).write(to: model.appendingPathComponent("config.json"))
        precondition(LocalQwen.discover(.qwen25, home: root, resources: resources) == nil)
        let payload = try! LocalQwen.requestData(request("示例2026年12月25日，100.20元，尚未审批。")!, action: .polish)
        let json = try! JSONSerialization.jsonObject(with: payload) as! [String: String]
        precondition(json == ["action": "polish", "text": "示例2026年12月25日，100.20元，尚未审批。"])
        precondition((try? LocalQwen.decode(Data(#"{"ok":true,"suggestion":"待核对"}"#.utf8))) == "待核对")
        for response in [#"{"ok":false,"error":"cancelled"}"#, #"{"ok":true,"suggestion":"<think>错</think>"}"#,
                         #"{"ok":true,"suggestion":"文字","send":true}"#, #"{"ok":true,"suggestion":""}"#, #"{"ok":1,"suggestion":"数值不是布尔值"}"#] {
            precondition((try? LocalQwen.decode(Data(response.utf8))) == nil)
        }
        precondition((try? LocalQwen.decode(Data(repeating: 65, count: 32769))) == nil)
        if fm.isExecutableFile(atPath: QwenConfiguration.sandbox.path),
           fm.isExecutableFile(atPath: "/usr/bin/python3") {
            let script = resources.appendingPathComponent("fixture-process.py")
            let base = QwenConfiguration(python: URL(fileURLWithPath: "/usr/bin/python3"),
                                         script: script, model: model, modelID: "qwen25", home: root)
            // These are synthetic process/pipe fixtures, not model outputs.
            try! Data("import json,sys; d=json.load(sys.stdin); assert d['action']=='polish'; print(json.dumps({'ok':True,'suggestion':'fixed fixture'}))".utf8).write(to: script)
            let fixture = try! QwenProcess().execute(base, input: payload)
            precondition((try? LocalQwen.decode(fixture)) == "fixed fixture")
            try! Data("import sys; sys.stdin.read(); print('x'*40000)".utf8).write(to: script)
            precondition((try? QwenProcess().execute(base, input: payload)) == nil)
            try! Data("import sys,time; sys.stdin.read(); time.sleep(30)".utf8).write(to: script)
            let cancellable = QwenProcess()
            DispatchQueue.global().asyncAfter(deadline: .now() + 1) { cancellable.stop() }
            let start = Date()
            precondition((try? cancellable.execute(base, input: payload)) == nil)
            precondition(Date().timeIntervalSince(start) < 10)
            print("Qwen OS-sandboxed synthetic subprocess, byte limit and cancellation checks passed")
        }
        print("Qwen fixed local backend discovery, bounded JSON and error/suggestion decoding passed; no inference performed")
        print("Local AI input bounds, output validation, cancellation and availability checks passed; no inference performed")
    }
}
