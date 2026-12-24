import AppKit
import Foundation
#if compiler(>=6.2) && canImport(Speech)
import Speech
#endif

@main
struct NativeSpeechTest {
    @MainActor static func main() async throws {
        // Actual metadata validation; no recording or generated audio.
        let check=SpeechFileLimits.accepted
        precondition(check(1024,48000,48000,1))
        precondition(check(200*1024*1024,86400000,48000,2))
        precondition(!check(200*1024*1024+1,48000,48000,1))
        precondition(!check(100,0,48000,1))
        precondition(!check(100,86400001,48000,2))
        precondition(!check(100,48000,0,1))
        precondition(!check(100,48000,.infinity,1))
        precondition(!check(100,48000,48000,3))
        let wrong=URL(string:"https://example.invalid/file.wav")!
        do { _=try SpeechFileLimits.inspect(wrong);preconditionFailure("remote URL accepted") }
        catch LocalSpeechError.invalid {}
        let missing=URL(fileURLWithPath:"/this-test-audio-does-not-exist.wav")
        do { _=try SpeechFileLimits.inspect(missing);preconditionFailure("missing file accepted") }
        catch {}
        _ = NSApplication.shared
        // Real sheet controls, mock result only. No speech inference or pasteboard.
        let panel=SpeechSheet(run:{ _,locale in
            precondition(locale=="zh-CN")
            return "合成文字，仅测试界面状态。"
        })
        precondition(!panel.fixtureBusy && !panel.fixtureCopyEnabled)
        panel.fixtureSelect(missing);precondition(panel.fixtureText.isEmpty && !panel.fixtureCopyEnabled)
        panel.fixtureStart()
        while panel.fixtureBusy {try await Task.sleep(nanoseconds:20_000_000)}
        precondition(panel.fixtureText=="合成文字，仅测试界面状态。" && panel.fixtureCopyEnabled)
        panel.fixtureSelect(missing);precondition(panel.fixtureText.isEmpty && !panel.fixtureCopyEnabled)
        let cancelled=SpeechSheet(run:{_,_ in
            try await Task.sleep(nanoseconds:10_000_000_000)
            return "不得显示"
        })
        cancelled.fixtureSelect(missing);cancelled.fixtureStart();cancelled.fixtureCancel()
        while cancelled.fixtureBusy {try await Task.sleep(nanoseconds:20_000_000)}
        precondition(cancelled.fixtureText.isEmpty && !cancelled.fixtureCopyEnabled && cancelled.fixtureStatus.contains("取消"))
#if compiler(>=6.2) && canImport(Speech)
        if #available(macOS 26.0, *) {
            print("SpeechTranscriber hardware availability:",SpeechTranscriber.isAvailable)
            if SpeechTranscriber.isAvailable {
                print("Installed locale count:",await SpeechTranscriber.installedLocales.count)
            }
        } else { print("Older macOS: runtime guard active") }
#else
        print("Older compiler: runtime guard compiled without SpeechAnalyzer")
#endif
        print("Limits and native sheet state PASS (mock transcription only; no audio inference)")
    }
}
