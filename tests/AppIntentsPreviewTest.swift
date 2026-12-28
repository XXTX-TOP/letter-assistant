#if LETTER_APP_INTENTS_PREVIEW && canImport(AppIntents)
import Foundation
import AppIntents

@main
struct AppIntentsPreviewTest {
    @MainActor
    static func main() async throws {
        guard #available(macOS 13.0, *) else { return }
        let now = Date(timeIntervalSince1970: 100)
        precondition(Set(LetterIntentTemplate.allCases.map(\.rawValue)) ==
                     Set(["工作联系函", "通知", "请示", "报告", "函"]))
        for invalid in ["", "notice", "对外通知", "项目请示", "通知 ", "未知文种"] {
            precondition(LetterIntentTemplate(rawValue: invalid) == nil)
        }
        LetterIntentHandoff.detach()
        var applied: [LetterIntentTemplate] = []
        precondition(LetterIntentHandoff.offer(.contact, now: now))
        precondition(LetterIntentHandoff.offer(.notice, now: now))
        LetterIntentHandoff.attach({ applied.append($0); return true }, now: now.addingTimeInterval(1))
        precondition(applied == [.notice]) // only latest startup request
        precondition(LetterIntentHandoff.offer(.request))
        precondition(applied == [.notice, .request])
        LetterIntentHandoff.detach()
        precondition(LetterIntentHandoff.offer(.report, now: now))
        LetterIntentHandoff.attach({ applied.append($0); return true }, now: now.addingTimeInterval(31))
        precondition(applied == [.notice, .request]) // expired, never replayed
        LetterIntentHandoff.attach({ _ in false })
        precondition(!LetterIntentHandoff.offer(.contact)) // existing modal/busy
        LetterIntentHandoff.attach({ applied.append($0); return true })
        for template in LetterIntentTemplate.allCases {
            _ = try await OpenLetterTemplateIntent(template: template).perform()
        }
        precondition(applied == [.notice, .request] + LetterIntentTemplate.allCases)
        // An unattached process may queue, but cannot navigate by itself.
        let count = applied.count
        LetterIntentHandoff.detach()
        precondition(LetterIntentHandoff.offer(.notice, now: now))
        precondition(applied.count == count)
        LetterIntentHandoff.detach()
        LetterIntentHandoff.attach({ applied.append($0); return true }, now: now)
        precondition(applied.count == count)
        LetterIntentHandoff.detach()
        print("App Intent typed dispatch, latest/expired startup, busy and direct perform fixture passed; no system Shortcut invoked")
    }
}
#endif
