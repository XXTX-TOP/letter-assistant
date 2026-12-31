// Standalone synthetic checks. No NSApplication, window, file handles, preferences or network.
import Foundation

@main @MainActor
struct NativeCenterCheck {
    static func main() async {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/Los_Angeles")!
        let now = calendar.date(from: DateComponents(year: 2026, month: 3, day: 13, hour: 16))!
        func stamp(_ days: Int) -> Double {
            calendar.date(byAdding: .day, value: -days, to: calendar.startOfDay(for: now))!.timeIntervalSince1970 * 1000
        }

        var rows: [[String: Any]] = []
        for i in 0..<14 {
            rows.append(["id": "d\(i)", "title": "Aviso \(i)", "project": "Área", "kind": "公告",
                         "format": "PDF", "version": "v1", "accessed": stamp(i), "modified": stamp(25 - i),
                         "favorite": i == 13, "missing": i == 2])
        }
        rows.append(["id": "draft", "title": "未打开", "modified": stamp(0), "accessed": 0, "favorite": true])
        rows.append(["id": "migrated", "accessed": stamp(29), "accessOrigin": "saved"])
        rows.append(["id": "older", "accessed": stamp(30)])
        rows.append(["id": "unknown", "accessed": false, "modified": -1])
        rows.append(["id": "d0", "title": "重复标识"])
        rows.append(["id": ""])
        let payload: [String: Any] = [
            "ui": "pt-MO", "language": "auto", "theme": "light", "rows": rows,
            "templates": [["id": "tpl", "label": "Notificação", "group": "Empresa"],
                          ["id": "tpl-2", "label": "Notificação", "group": "Obras"]]
        ]
        let index = DocumentCenterIndex(payload)
        let translated = DocumentCenterIndex([
            "ui":"pt-MO", "templates":[["id":"工作联系函","label":"Carta de serviço"]],
            "rows":[["id":"fixture","kind":"工作联系函","title":"合成稿件","format":"JSON"]]
        ])
        precondition(translated.kindName("工作联系函") == "Carta de serviço")
        precondition(translated.kindName("custom-1") == "custom-1")
        precondition(translated.documents(.all,.init(text:"servico",kind:"工作联系函")).map(\.id) == ["fixture"])
        precondition(translated.documents(.all,.init(text:"工作联系函")).first?.title == "合成稿件")
        precondition(translated.documents(.all,.init(kind:"Carta de serviço")).isEmpty)
        // An external "File" marker is translated for display and searching.
        // User kinds with identical text keep their own canonical filter.
        let labelled = DocumentCenterIndex([
            "ui":"pt-MO", "strings":["fileKind":"Ficheiro"],
            "rows":[["id":"external","source":"external","kind":"文件","title":"Dept.docx"],
                    ["id":"custom","source":"shelf","kind":"文件","title":"Note"],
                    ["id":"named","source":"external","kind":"Ficheiro","title":"Leaf"]]
        ])
        let defaultKind = DocumentCenterIndex.Row.externalFileKey
        precondition(labelled.kindName(defaultKind) == "Ficheiro" && labelled.kindName("文件") == "文件")
        precondition(labelled.documents(.all,.init(text:"ficheiro",kind:defaultKind)).map(\.id) == ["external"])
        precondition(labelled.documents(.all,.init(kind:"文件")).map(\.id) == ["custom"])
        precondition(labelled.documents(.all,.init(kind:"Ficheiro")).map(\.id) == ["named"])
        precondition(labelled.byID["external"]?.kind == "文件")
        precondition(index.count(.recent) == 12 && index.count(.history) == 16)
        precondition(index.count(.favorites) == 2 && index.count(.all) == 18)
        precondition(index.documents(.recent, .init(text: "Aviso 13")).isEmpty)
        precondition(index.documents(.recent, .init(order: .byTitle)).map(\.id) == (0..<12).map { "d\($0)" })
        precondition(index.documents(.all, .init(order: .byModified)).first?.id == "draft")
        precondition(index.documents(.favorites, .init()).map(\.id) == ["d13", "draft"])
        precondition(index.documents(.all, .init(text: "AREA", project: "Área", kind: "公告", format: "PDF")).count == 14)
        precondition(index.documents(.all, .init(project: "Área", format: "DOCX")).isEmpty)
        precondition(index.documents(.all, .init(period: .today), now: now, calendar: calendar).map(\.id) == ["d0","draft"])
        precondition(index.documents(.history, .init(period: .week), now: now, calendar: calendar).count == 7)
        precondition(index.documents(.all, .init(period: .month), now: now, calendar: calendar).count == 16)
        precondition(index.byID["migrated"]!.displayedDate(.byAccessed).key == "savedAt")
        precondition(index.byID["unknown"]!.displayedDate(.byModified).key == "unknownTime")
        let sources = DocumentCenterIndex(["rows": [
            ["id": "a", "source": "photo"], ["id": "b", "source": "shelf", "pinned": true],
            ["id": "c", "source": "shelf"], ["id": "d", "source": "recovery"]
        ] as [[String: Any]]])
        precondition(sources.rows.compactMap(\.sourceLabel) == ["recovery", "manual", "version", "recovery"])
        precondition(index.matchingTemplates("notificacao", group: "Obras").map(\.id) == ["tpl-2"])
        print("PASS native center: history, calendar boundaries, localized search and template identity")

        var sent: [String] = []
        let state = DocumentCenterState(action: { sent.append($0 + "/" + $1) }, thumbnail: { _, _ in nil })
        let d0 = index.byID["d0"]!, broken = index.byID["d2"]!
        state.update(payload)
        state.open(d0)
        state.focus()
        state.resume()
        state.query.text = "unrelated"
        state.open(d0)
        state.favorite(d0)
        state.reset(includingSearch: true)
        state.selectLanguage("invalid")
        state.selectTheme("invalid")
        state.create(index.templates[0])
        let token = state.revision
        state.update(payload.merging(["busy": true]) { _, new in new })
        state.pick()
        state.create()
        state.open(d0)
        state.favorite(d0)
        state.selectLanguage("en-GB")
        state.update(payload.merging(["active": true]) { _, new in new })
        state.clearConfirmed(token)
        precondition(sent.isEmpty)
        state.open(d0)
        state.open(broken)
        state.favorite(broken)
        state.pick()
        state.resume()
        state.clearConfirmed(state.revision)
        state.chooseTemplate(true)
        state.open(d0)
        state.group = "Obras"
        state.create(index.templates[0])
        state.create(index.templates[1])
        state.chooseTemplate(false)
        state.create()
        state.selectLanguage("pt-MO")
        state.selectTheme("dark")
        rows[0]["version"] = "v2"
        state.update(payload.merging(["rows": rows]) { _, new in new })
        state.open(d0)
        state.favorite(d0)
        state.query.kind = "公告"
        rows[0]["kind"] = "Announcement"
        state.update(payload.merging(["rows": rows, "ui": "en-GB"]) { _, new in new })
        precondition(state.query.kind == "Announcement" && state.results.map(\.id) == ["d0"])
        let firstSurface = state.surface
        state.hide()
        precondition(state.surface != firstSurface)
        state.pick()
        state.clearConfirmed(state.revision)
        precondition(sent == ["open/d0", "pick/d2", "favorite/d2", "pick/", "resume/", "clear/",
                              "create/tpl-2", "create/", "language/pt-MO", "theme/dark"])
        print("PASS native center: stale, missing, busy, hidden, confirmed history and opaque actions")

        // An uncooperative provider must occupy its slot until it really returns.
        var gates = [String: CheckedContinuation<Void, Never>]()
        var delivered: [String] = []
        let loader = CenterThumbnails { id, version in
            precondition(version == "v1")
            await withCheckedContinuation { gates[id] = $0 }
            return nil
        }
        precondition(loader.load(broken) { _ in fatalError("missing source") } == nil)
        precondition(loader.load(index.byID["draft"]!) { _ in fatalError("missing version") } == nil)
        var tokens = [UUID]()
        for id in ["d0", "d1", "d3", "d4", "d5"] {
            tokens.append(loader.load(index.byID[id]!) { _ in delivered.append(id) }!)
        }
        await until { gates.count == 3 }
        precondition(Set(gates.keys) == ["d0", "d1", "d3"])
        loader.cancel(tokens[0])
        loader.cancel(tokens[3])
        gates.removeValue(forKey: "d0")!.resume()
        await until { gates["d5"] != nil }
        precondition(gates.count == 3 && delivered.isEmpty)
        gates.removeValue(forKey: "d1")!.resume()
        await until { !delivered.isEmpty }
        loader.cancelAll()
        for continuation in gates.values { continuation.resume() }
        gates.removeAll()
        for _ in 0..<8 { await Task.yield() }
        precondition(delivered == ["d1"] && gates.isEmpty)
        print("PASS native center: bounded thumbnail work, cancelled queue and stale result rejection")
    }

    private static func until(_ condition: () -> Bool) async {
        for _ in 0..<256 {
            if condition() { return }
            await Task.yield()
        }
        preconditionFailure("thumbnail queue did not advance")
    }
}
