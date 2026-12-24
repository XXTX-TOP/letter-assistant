import AppKit
import Foundation
import NaturalLanguage

@main
struct NativeLanguageTest {
    @MainActor static func main() async throws {
        let sample="请核对移交资料和 PDF 文件。请确认资料已送达，涉及 AC-100 与费用 3.14。👨‍👩‍👧‍👦 请反馈。"
        let result=try OfficeTextReview.analyze(sample)
        precondition(result.characters==sample.count)
        precondition(result.han>0 && result.latin>0 && result.sentences.count>=2 && !result.words.isEmpty)
        precondition(result.display().contains("检测到汉字与拉丁字母混合"))
        for span in result.sentences+result.words {
            guard let r=Range(span.range,in:sample) else {preconditionFailure("invalid UTF16 range")}
            precondition(String(sample[r])==span.value && span.length==span.value.count)
        }
        if let language=result.language {
            let available=NLTagger.availableTagSchemes(for:.word,language:language)
            precondition(result.schemes.allSatisfy { available.contains($0) })
            precondition(result.tags.allSatisfy { result.schemes.contains($0.scheme) })
        } else { precondition(result.schemes.isEmpty && result.tags.isEmpty) }
        let english=try OfficeTextReview.analyze("The document should be reviewed before it is sent to the other office.")
        precondition(english.han==0 && english.latin>0)
        let emoji=try OfficeTextReview.analyze("👨‍👩‍👧‍👦🙂")
        precondition(emoji.characters==2)
        do { _=try OfficeTextReview.analyze(" \n\t ");preconditionFailure("empty accepted") }
        catch OfficeTextReviewError.empty {}
        do { _=try OfficeTextReview.analyze(String(repeating:"🙂",count:10001));preconditionFailure("large accepted") }
        catch OfficeTextReviewError.tooLong {}
        try OfficeTextReview.validate(String(repeating:"🙂",count:10000))
        // Actual AppKit controls and actual local framework: no private data.
        _=NSApplication.shared
        let sheet=LanguageReviewSheet()
        sheet.fixtureSet(sample)
        sheet.fixtureAnalyze()
        while sheet.fixtureBusy {try await Task.sleep(nanoseconds:20_000_000)}
        precondition(sheet.fixtureInput==sample && sheet.fixtureOutput.contains("文本概况"))
        let selection=(sample as NSString).range(of:"PDF")
        sheet.fixtureSet(sample,selection:selection)
        sheet.fixtureAnalyze()
        while sheet.fixtureBusy {try await Task.sleep(nanoseconds:20_000_000)}
        precondition(sheet.fixtureInput==sample && sheet.fixtureOutput.contains("用户可见字符）：3"))
        sheet.fixtureReset()
        precondition(sheet.fixtureInput.isEmpty && sheet.fixtureOutput.isEmpty)
        sheet.fixtureAnalyze()
        precondition(sheet.fixtureStatus.contains("为空"))
        print("NaturalLanguage actual Chinese/English segments, supported tag schemes, safe UTF16/emoji ranges, bounds and native UI PASS")
    }
}
