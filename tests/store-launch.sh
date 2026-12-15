#!/bin/bash
# Only launch a locally built CI archive on a disposable runner.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" = true && "${RUNNER_ENVIRONMENT:-}" = github-hosted ]]
app="${1:?archive bundle required}"
[[ "$app" == "$RUNNER_TEMP"/Store/LetterStore.xcarchive/Products/Applications/*.app ]]
[[ "$(plutil -extract CFBundleIdentifier raw -o - "$app/Contents/Info.plist")" = com.xxtx.letter-assistant.store ]]
codesign --verify --strict --deep "$app"
mkdir -p "$RUNNER_TEMP/Store/DerivedData/ModuleCache.noindex"
open -n "$app"
swift -module-cache-path "$RUNNER_TEMP/Store/DerivedData/ModuleCache.noindex" - "$app" <<'SWIFT'
import AppKit
import Foundation
let url = URL(fileURLWithPath:CommandLine.arguments[1]).resolvingSymlinksInPath()
let end = Date().addingTimeInterval(25)
func resolve() -> NSRunningApplication? {
    NSRunningApplication.runningApplications(withBundleIdentifier:"com.xxtx.letter-assistant.store")
        .first { $0.bundleURL?.resolvingSymlinksInPath().path == url.path && $0.isFinishedLaunching }
}
while resolve() == nil && Date() < end {RunLoop.current.run(until:Date().addingTimeInterval(0.2))}
guard let app = resolve() else {print("No running store application");exit(3)}
RunLoop.current.run(until:Date().addingTimeInterval(5))
guard !app.isTerminated && app.terminate() else {print("Store application quit prematurely or denied termination");exit(4)}
let deadline=Date().addingTimeInterval(25)
while !app.isTerminated && Date() < deadline { RunLoop.current.run(until:Date().addingTimeInterval(0.2)) }
guard app.isTerminated else {print("Store application did not exit cleanly");exit(5)}
print("Actual Xcode archive opened and exited without an AppleScript request.")
SWIFT
