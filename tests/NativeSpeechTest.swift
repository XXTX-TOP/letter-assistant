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
        // Actual native controls with synthetic asset state only. No request
        // to AssetInventory or reading of an audio file is made by this fixture.
        var states:[String:SpeechAssetState]=["zh-CN":.needsPreparation,"en-US":.needsPreparation]
        var consent=false,confirmationCount=0,prepareCount=0,transcribeCount=0
        var finishPreparation:CheckedContinuation<Void,Never>?
        let managed=SpeechSheet(run:{_,locale in
            precondition(locale=="zh-CN")
            transcribeCount+=1;return "合成文字"
        },checkAssets:{locale in states[locale] ?? .unsupported},prepareAssets:{locale,report in
            precondition(locale=="zh-CN");prepareCount+=1
            report(.downloading(0.4))
            await withCheckedContinuation{(continuation:CheckedContinuation<Void,Never>) in finishPreparation=continuation}
            report(.verifying);states[locale] = .ready
        },confirmAssets:{locale in
            precondition(locale=="zh-CN");confirmationCount+=1;return consent
        })
        managed.fixtureSelect(missing)
        for _ in 0..<100 where managed.fixtureAssetChecking {try await Task.sleep(nanoseconds:20_000_000)}
        precondition(managed.fixtureAssetState == .needsPreparation && managed.fixtureEnableAssetEnabled &&
                     !managed.fixtureStartEnabled && prepareCount==0 && transcribeCount==0)
        // Reading model status, selecting a file, and a denied confirmation
        // cannot trigger model preparation or transcription.
        managed.fixtureStart();managed.fixtureEnableAsset()
        precondition(confirmationCount==1 && prepareCount==0 && transcribeCount==0 && !managed.fixtureBusy)
        consent=true;managed.fixtureEnableAsset()
        for _ in 0..<100 where finishPreparation==nil {try await Task.sleep(nanoseconds:20_000_000)}
        precondition(confirmationCount==2 && prepareCount==1 && transcribeCount==0 &&
                     managed.fixtureBusy && managed.fixtureAssetLabel.contains("40%") && !managed.fixtureStartEnabled)
        finishPreparation?.resume();finishPreparation=nil
        for _ in 0..<100 where managed.fixtureBusy {try await Task.sleep(nanoseconds:20_000_000)}
        precondition(managed.fixtureAssetState == .ready && managed.fixtureStartEnabled &&
                     !managed.fixtureEnableAssetEnabled && transcribeCount==0)
        // Already-ready status does not start another request or read the file.
        managed.fixtureEnableAsset()
        precondition(prepareCount==1 && confirmationCount==2)
        managed.fixtureStart()
        for _ in 0..<100 where managed.fixtureBusy || managed.fixtureAssetChecking {try await Task.sleep(nanoseconds:20_000_000)}
        precondition(transcribeCount==1 && managed.fixtureText=="合成文字" && managed.fixtureCopyEnabled)
        managed.fixtureLanguage(1)
        for _ in 0..<100 where managed.fixtureAssetChecking {try await Task.sleep(nanoseconds:20_000_000)}
        precondition(managed.fixtureAssetState == .needsPreparation && !managed.fixtureStartEnabled &&
                     managed.fixtureText.isEmpty && prepareCount==1)
        // System asset operations can finish after app-side cancellation.
        // The sheet must stop waiting at once and ignore the stale completion.
        var finishCancelled:CheckedContinuation<Void,Never>?
        let cancelAsset=SpeechSheet(run:{_,_ in preconditionFailure("cancelled preparation started recognition")},
            checkAssets:{_ in .needsPreparation},prepareAssets:{_,report in
                report(.downloading(nil))
                await withCheckedContinuation{(continuation:CheckedContinuation<Void,Never>) in finishCancelled=continuation}
                report(.verifying)
            },confirmAssets:{_ in true})
        cancelAsset.fixtureSelect(missing)
        for _ in 0..<100 where cancelAsset.fixtureAssetChecking {try await Task.sleep(nanoseconds:20_000_000)}
        cancelAsset.fixtureEnableAsset()
        for _ in 0..<100 where finishCancelled==nil {try await Task.sleep(nanoseconds:20_000_000)}
        precondition(cancelAsset.fixtureBusy && cancelAsset.fixtureAssetLabel.contains("暂未提供确定进度"))
        cancelAsset.fixtureCancel()
        precondition(!cancelAsset.fixtureBusy && cancelAsset.fixtureStatus.contains("系统可能继续"))
        finishCancelled?.resume();finishCancelled=nil
        for _ in 0..<100 where cancelAsset.fixtureAssetChecking {try await Task.sleep(nanoseconds:20_000_000)}
        try await Task.sleep(nanoseconds:50_000_000)
        precondition(cancelAsset.fixtureAssetState == .needsPreparation && !cancelAsset.fixtureStartEnabled &&
                     !cancelAsset.fixtureCopyEnabled && cancelAsset.fixtureStatus.contains("系统可能继续"))
        let failedAsset=SpeechSheet(run:{_,_ in preconditionFailure("failed preparation started recognition")},
            checkAssets:{_ in .needsPreparation},prepareAssets:{_,_ in throw LocalSpeechError.assetPreparation},
            confirmAssets:{_ in true})
        failedAsset.fixtureSelect(missing)
        for _ in 0..<100 where failedAsset.fixtureAssetChecking {try await Task.sleep(nanoseconds:20_000_000)}
        failedAsset.fixtureEnableAsset()
        for _ in 0..<100 where failedAsset.fixtureBusy {try await Task.sleep(nanoseconds:20_000_000)}
        precondition(!failedAsset.fixtureStartEnabled && failedAsset.fixtureAssetState == .needsPreparation &&
                     failedAsset.fixtureStatus.contains("尚未准备完成") && !failedAsset.fixtureCopyEnabled)
        let blocked=SpeechSheet(run:{_,_ in preconditionFailure("unsupported language started recognition")},
            checkAssets:{_ in .unsupported},prepareAssets:{_,_ in preconditionFailure("unsupported language requested assets")},
            confirmAssets:{_ in preconditionFailure("unsupported language offered confirmation")})
        blocked.fixtureSelect(missing)
        for _ in 0..<100 where blocked.fixtureAssetChecking {try await Task.sleep(nanoseconds:20_000_000)}
        blocked.fixtureEnableAsset();blocked.fixtureStart()
        precondition(blocked.fixtureAssetState == .unsupported && !blocked.fixtureEnableAssetEnabled &&
                     !blocked.fixtureStartEnabled && !blocked.fixtureBusy)
        print("Native speech asset explicit confirmation, progress, language switch, cancellation/stale completion and error UI PASS (synthetic asset state only; no asset download or audio inference)")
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
