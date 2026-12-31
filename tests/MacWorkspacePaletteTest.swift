// Pure synthetic checks. No window, web view or user documents.
// swiftc -parse-as-library packaging/Mac{Workspace,Inspector}.swift packaging/WorkspaceLabels.swift tests/MacWorkspacePaletteTest.swift -o "$tmp/palette" && "$tmp/palette"
//
// Separate GUI acceptance on a reviewed isolated macOS 26+ environment:
// 1. Focus a synthetic body selection. 显示 → 命令面板… and ⇧⌘D each open one sheet.
//    Search 外观, use ↓ ↑ then Esc. Verify body focus, selection and undo state.
// 2. Type 拼音 in the search field. Candidate arrows, Return and Esc must
//    belong to the IME until committed. After commit select 深色 and Return.
//    Verify the theme menu; double-click 搜索模板 and check sidebar focus.
// 3. Repeat while a sheet, web dialog, guide or marked body text is active.
//    No palette should steal focus. Disable 最近草稿 during selection and
//    verify it cannot execute. Confirm only the five viewing commands when reading.
#if compiler(>=6.2)
@main
struct MacWorkspacePaletteTest {
    static func main() {
        typealias Command = WorkspaceCommand
        precondition(WorkspaceLabels.supported.count == 8)
        precondition(WorkspaceLabels("en-SG").text("外观") != "外观")
        precondition(WorkspaceLabels("pt-MO").text("搜索模板") == "Pesquisar modelos")
        for (key,caption) in [("常用文书","Documentos frequentes"), ("通知与提示","Avisos e lembretes"),
                              ("工程与报事","Obras e pedidos")] {
            precondition(WorkspaceLabels("pt-MO").text(key) == caption)
            precondition(WorkspaceLabels("en-GB").text(key) != key)
            precondition(WorkspaceLabels().text(key) == key)
        }
        precondition(WorkspaceLabels("en-US").text("工作联系函") != "工作联系函")
        precondition(WorkspaceLabels("unknown").text("保存草稿") == "保存草稿")
        precondition(WorkspaceLabels("en-US").text("custom-ID-17") == "custom-ID-17")
        precondition(WorkspaceLabels("en-GB").text("工作联系函助手") == "Letter Assistant")
        precondition(WorkspaceLabels("zh-Hant-HK").text("工作联系函助手 · 个人体验版") == "工作聯絡函助手 · 個人體驗版")
        precondition(WorkspaceLabels("pt-MO").text("工作联系函助手 · 预览版").hasSuffix("Pré-visualização"))
        let all = Command.available(reading:false) { _ in true }
        let allowed: Set<String> = ["templates","shelfButton","wordLibrary","filingButton","format",
                                    "document","paper","sidebar","system","light","dark"]
        precondition(all.count == allowed.count && Set(all.map(\.id)) == allowed)
        let read = Command.available(reading:true) { _ in true }
        precondition(read.map(\.id) == ["document","paper","system","light","dark"])
        precondition(Command.available(reading:false) { _ in false }.isEmpty)
        let gated = Command.available(reading:false) { $0.id != "shelfButton" }
        precondition(Command.matching("历史",in:gated).isEmpty)
        precondition(Command.matching("模板",in:read).isEmpty)
        precondition(Command.matching("  \n",in:all) == all)
        for (query, ids) in [
            ("模板",["templates","wordLibrary","sidebar"]),
            ("  外观\t暗色 ",["dark"]),
            ("页面",["document"]),
            ("ｗＯＲＤ",["wordLibrary"]),
            ("⌘r",["shelfButton"]),
            ("查询 发文",["filingButton"]),
            ("保存",[]), ("fresh",[]), ("');alert(1)//",[]), ("[.*]",[])
        ] {
            precondition(Command.matching(query,in:all).map(\.id) == ids,query)
        }
        print("PASS macOS palette allowlist, mode, disabled items and literal search")
    }
}
#endif
