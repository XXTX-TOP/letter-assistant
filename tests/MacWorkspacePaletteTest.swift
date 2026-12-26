// Pure synthetic checks. No window, web view or user documents.
// swiftc -parse-as-library packaging/Mac{Workspace,Inspector}.swift tests/MacWorkspacePaletteTest.swift -o "$tmp/palette" && "$tmp/palette"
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
