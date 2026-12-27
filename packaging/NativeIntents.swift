// This source is included only in the opt-in Xcode preview target. The
// normal swiftc release path does not compile or advertise these intents.
#if LETTER_APP_INTENTS_PREVIEW && canImport(AppIntents)
import Foundation
import AppIntents

@available(macOS 13.0, *)
enum LetterIntentTemplate: String, CaseIterable, AppEnum {
    case contact = "工作联系函"
    case notice = "通知"
    case request = "请示"
    case report = "报告"
    case letter = "函"

    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "文书类型")
    static let caseDisplayRepresentations: [Self: DisplayRepresentation] = [
        .contact: DisplayRepresentation(title: "工作联系函"),
        .notice: DisplayRepresentation(title: "通知"),
        .request: DisplayRepresentation(title: "请示"),
        .report: DisplayRepresentation(title: "报告"),
        .letter: DisplayRepresentation(title: "函"),
    ]
}

// Only a type identifier crosses the system action. No document, filename,
// content, URL, workflow state, export, signing or contact details.
@available(macOS 13.0, *)
@MainActor
enum LetterIntentHandoff {
    private static var pending: (LetterIntentTemplate, Date)?
    private static var handler: ((LetterIntentTemplate) -> Bool)?
    private static let lifetime: TimeInterval = 30

    static func offer(_ template: LetterIntentTemplate, now: Date = Date()) -> Bool {
        if let handler { return handler(template) }
        // At most one queued in-process request; never persist or replay
        // intent requests after process exit or an expired startup.
        pending = (template, now)
        return true
    }

    static func attach(_ accept: @escaping (LetterIntentTemplate) -> Bool, now: Date = Date()) {
        handler = accept
        guard let request = pending else { return }
        pending = nil
        let age = now.timeIntervalSince(request.1)
        guard age >= 0, age <= lifetime else { return }
        _ = accept(request.0)
    }

    static func detach() {
        handler = nil
        pending = nil
    }
}

@available(macOS 13.0, *)
struct OpenLetterTemplateIntent: AppIntent {
    static let title: LocalizedStringResource = "打开文书模板"
    static let description = IntentDescription("打开工作联系函助手的指定文种，请在应用内确认。不会自动新建、覆盖或发出文稿。")
    static let openAppWhenRun = true

    @Parameter(title: "选择文种")
    var template: LetterIntentTemplate

    init() {}
    init(template: LetterIntentTemplate) { self.template = template }

    static var parameterSummary: some ParameterSummary {
        Summary("打开\(\.$template)模板")
    }

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        if LetterIntentHandoff.offer(template) {
            return .result(dialog: "已请求打开对应文种，请在工作联系函助手中确认。")
        }
        return .result(dialog: "工作联系函助手暂时有其他操作，请稍后重试。未修改文稿。")
    }
}

@available(macOS 13.0, *)
struct LetterPreviewAppShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: OpenLetterTemplateIntent(template: .contact),
                    phrases: ["在\(.applicationName)打开工作联系函"],
                    shortTitle: "工作联系函模板",
                    systemImageName: "doc.text")
        AppShortcut(intent: OpenLetterTemplateIntent(template: .notice),
                    phrases: ["在\(.applicationName)打开通知模板"],
                    shortTitle: "通知模板",
                    systemImageName: "doc.text")
        AppShortcut(intent: OpenLetterTemplateIntent(template: .request),
                    phrases: ["在\(.applicationName)打开请示模板"],
                    shortTitle: "请示模板",
                    systemImageName: "doc.text")
        AppShortcut(intent: OpenLetterTemplateIntent(template: .report),
                    phrases: ["在\(.applicationName)打开报告模板"],
                    shortTitle: "报告模板",
                    systemImageName: "doc.text")
        AppShortcut(intent: OpenLetterTemplateIntent(template: .letter),
                    phrases: ["在\(.applicationName)打开正式函件模板"],
                    shortTitle: "正式函件模板",
                    systemImageName: "doc.text")
    }
}
#endif
