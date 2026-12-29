#if LETTER_TEST_FIXTURES && LETTER_CENTER_OFD_TEST && arch(arm64)
import Cocoa
import WebKit

// Standalone companion to tests/ofd/NativeProbe.swift. Never link in the app.
@main @MainActor
private enum OFDApprovalProbe {
    private static func virtualMac() -> Bool {
        let process=Process(),output=Pipe()
        process.executableURL=URL(fileURLWithPath:"/usr/sbin/sysctl")
        process.arguments=["-n","hw.model"]
        process.standardOutput=output
        do {try process.run()} catch {return false}
        process.waitUntilExit()
        return process.terminationStatus==0 &&
            output.fileHandleForReading.readDataToEndOfFile().starts(with:"VirtualMac".utf8)
    }

    static func main() {
        let env=ProcessInfo.processInfo.environment
        guard #available(macOS 26,*),
              CommandLine.arguments.dropFirst().elementsEqual(["--isolated-center-ofd"]),
              env["GITHUB_ACTIONS"]=="true",env["GITHUB_REPOSITORY_ID"]=="1494600358",
              env["GITHUB_REPOSITORY"]=="XXTX-TOP/letter-assistant",env["GITHUB_ACTOR_ID"]=="69441812",
              env["GITHUB_ACTOR"]=="XXTX-TOP",env["GITHUB_TRIGGERING_ACTOR"]=="XXTX-TOP",
              env["RUNNER_OS"]=="macOS",env["RUNNER_ARCH"]=="ARM64",
              env["RUNNER_ENVIRONMENT"]=="self-hosted",env["LETTER_MAC_ISOLATED"]=="1",
              env["GITHUB_EVENT_NAME"]=="pull_request",env["GITHUB_RUN_ATTEMPT"]=="1",
              ["letter-mac-arm64-isolated-pr-1","letter-mac-arm64-isolated-pr-2"].contains(env["RUNNER_NAME"] ?? ""),
              let temp=env["RUNNER_TEMP"],!temp.isEmpty,virtualMac(),
              let login=CGSessionCopyCurrentDictionary() as? [String:Any],
              login["kCGSSessionOnConsoleKey"] as? Bool==true,
              login["CGSSessionScreenIsLocked"] as? Bool != true else {exit(64)}
        let url=URL(fileURLWithPath:temp).appendingPathComponent("ofd-fixtures/valid.ofd")
        guard let bytes=try? Data(contentsOf:url),!bytes.isEmpty,bytes.count<=32*1024*1024 else {exit(65)}
        let app=NSApplication.shared
        app.setActivationPolicy(.accessory)
        Task { @MainActor in
            await exercise(bytes,app)
            print("PASS OFD center approval, first paint, cancellation, replacement and rejection")
            app.terminate(nil)
        }
        app.run()
    }

    private static func exercise(_ bytes:Data,_ app:NSApplication) async {
        let reader=OfflineOFDReader()
        var stages=[String]()
        reader.diagnostic={stages.append(String(describing:$0))}
        reader.didOpenLocal={_ in fatalError("Approved bytes must not register a picker selection")}
        let empty=await reader.presentApproved(Data())
        precondition(!empty && stages.isEmpty)

        // Interleave requests before WebKit finishes loading. A late result
        // from the cancelled view must not resolve the replacement request.
        let previous=Task {await reader.presentApproved(bytes)}
        while stages.isEmpty {await Task.yield()}
        let opened=await reader.presentApproved(bytes)
        let stale=await previous.value
        precondition(!stale && opened && stages.prefix(3).elementsEqual(["start","cancel","start"]))
        precondition(stages.count==4 && ["ok","review"].contains(stages[3]))
        guard let window=app.windows.first(where:{$0.contentView is WKWebView}),
              let web=window.contentView as? WKWebView else {fatalError("Missing OFD window")}
        let visible:Bool=await withCheckedContinuation { reply in
            web.evaluateJavaScript("""
                document.querySelector('#page').textContent==='1 / 2' &&
                !document.querySelector('#paper').hidden && document.querySelector('#file').files.length===0
                """) { value,error in reply.resume(returning:error==nil && value as? Bool==true) }
        }
        precondition(visible)
        let invalid=await reader.presentApproved(Data([0,1,2]))
        precondition(!invalid && stages.last=="invalid" && window.contentView !== web)
        let count=stages.count
        let closing=Task {await reader.presentApproved(bytes)}
        while stages.count==count {await Task.yield()}
        window.close()
        let closed=await closing.value
        precondition(!closed && stages.last=="cancel")
        let before=stages.count
        let cancelled=Task {await reader.presentApproved(bytes)}
        while stages.count==before {await Task.yield()}
        cancelled.cancel()
        let result=await cancelled.value
        precondition(!result && stages.last=="cancel")
    }
}
#endif
