import AppKit

// The CLI lists personal shortcuts, not the full catalogue of App Intents.
// Never log titles, execute a match, or count a title as a verified action.
@main
struct LaunchPreview {
    enum Failure: Error { case busy, unexpectedApp, startup, cleanup }

    @MainActor static func observe() async throws {
        let cli = Process()
        cli.executableURL = URL(fileURLWithPath: "/usr/bin/shortcuts")
        cli.arguments = ["list"]
        let pipe = Pipe()
        cli.standardOutput = pipe
        cli.standardError = FileHandle.nullDevice
        try cli.run()
        let output = Task.detached {
            pipe.fileHandleForReading.readDataToEndOfFile()
        }
        for _ in 0..<200 where cli.isRunning {
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        if cli.isRunning {
            cli.terminate()
            print("Shortcuts CLI timed out. Actual system discovery unverified.")
            return
        }
        let data = await output.value
        let match = cli.terminationStatus == 0 &&
            String(decoding: data, as: UTF8.self).split(whereSeparator: { $0.isNewline }).contains("工作联系函模板")
        print(match ? "Title match only. System action identity unverified." :
                        "No title match. Actual system discovery unverified.")
    }

    @MainActor static func main() async throws {
        let id = "com.xxtx.letter-assistant.intents-preview"
        let path = URL(fileURLWithPath: CommandLine.arguments[1]).resolvingSymlinksInPath()
        guard NSRunningApplication.runningApplications(withBundleIdentifier: id).isEmpty else {
            throw Failure.busy
        }
        let config = NSWorkspace.OpenConfiguration()
        config.createsNewApplicationInstance = true
        let app = try await NSWorkspace.shared.openApplication(at: path, configuration: config)
        guard app.bundleIdentifier == id, app.bundleURL?.resolvingSymlinksInPath().path == path.path else {
            throw Failure.unexpectedApp
        }
        var error: Error?
        do {
            try await Task.sleep(nanoseconds: 5_000_000_000)
            let executable = path.appendingPathComponent("Contents/MacOS/LetterIntentsPreview")
            guard app.isFinishedLaunching, !app.isTerminated,
                  app.executableURL?.resolvingSymlinksInPath().path == executable.path else { throw Failure.startup }
            print("Preview launch verified against the built application.")
            try await observe()
        } catch let problem { error = problem }
        if !app.isTerminated { app.terminate() }
        for _ in 0..<100 where !app.isTerminated {
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        guard app.isTerminated else { throw Failure.cleanup }
        print("Preview exited. No shortcut invoked.")
        if let problem = error { throw problem }
    }
}
