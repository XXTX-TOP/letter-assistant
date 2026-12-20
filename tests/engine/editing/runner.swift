import Foundation
import JavaScriptCore

// Dedicated JSContext and process per case. No web content, disk or IPC in the timed edits.
guard CommandLine.arguments.count == 5,
      ProcessInfo.processInfo.environment["RUNNER_ENVIRONMENT"] == "github-hosted",
      let context = JSContext() else { exit(64) }
let arguments = Array(CommandLine.arguments.dropFirst(2))
let clock: @convention(block) () -> Double = { Double(DispatchTime.now().uptimeNanoseconds) / 1000 }
context.setObject(clock, forKeyedSubscript: "tick" as NSString)
context.setObject(arguments, forKeyedSubscript: "params" as NSString)
let script = try String(contentsOfFile: CommandLine.arguments[1], encoding: .utf8)
let result = context.evaluateScript(script)
if let error = context.exception {
    print(error.toString() ?? "JavaScriptCore error")
    exit(1)
}
guard let line = result?.toString(), line.hasPrefix("{") else { exit(1) }
var data = try JSONSerialization.jsonObject(with: Data(line.utf8)) as! [String: Any]
var usage = rusage()
guard getrusage(RUSAGE_SELF, &usage) == 0 else { exit(1) }
data["processRssBytes"] = usage.ru_maxrss
data["processCpuMs"] = Double(usage.ru_utime.tv_sec + usage.ru_stime.tv_sec)*1000 +
                       Double(usage.ru_utime.tv_usec + usage.ru_stime.tv_usec)/1000
print(String(decoding: try JSONSerialization.data(withJSONObject: data, options: [.sortedKeys]), as: UTF8.self))
