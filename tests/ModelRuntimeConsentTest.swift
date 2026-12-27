// Compile with NativeAI.swift and NativeModelManager.swift. No AppKit setup,
// executable, network, model, real file access or user preference is needed.
import Foundation

@main struct ModelRuntimeConsentTest {
    @MainActor static func main() async throws {
        let existing=URL(fileURLWithPath:"/synthetic/existing")
        let prepared=URL(fileURLWithPath:"/synthetic/prepared")
        var calls=0
        func resolve(_ current:URL?,_ consent:Bool) async throws -> URL? {
            try await NativeModelManager.resolveRuntime(current:current,allowRuntimeDownload:consent) {
                calls+=1
                return prepared
            }
        }
        // Runtime vanished after the local verification, import or cleanup prompt.
        let denied=try await resolve(nil,false)
        precondition(denied==nil && calls==0)
        let local=try await resolve(existing,false)
        precondition(local==existing && calls==0)
        let appeared=try await resolve(existing,true)
        precondition(appeared==existing && calls==0)
        let allowed=try await resolve(nil,true)
        precondition(allowed==prepared && calls==1)
        let later=try await resolve(nil,false)
        precondition(later==nil && calls==1)
        let cancelled=Task { @MainActor in
            withUnsafeCurrentTask {$0?.cancel()}
            return try await resolve(nil,true)
        }
        do { _=try await cancelled.value; preconditionFailure("cancelled preparation was accepted") }
        catch is CancellationError {}
        precondition(calls==1)
        print("PASS 6 runtime decisions, 1 stub preparation, no network or model")
    }
}
