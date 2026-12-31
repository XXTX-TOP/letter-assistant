// Standalone synthetic checks. No windows, Finder session or file access.
import AppKit

@main @MainActor
struct NativeCenterInteractionCheck {
    typealias Row = DocumentCenterIndex.Row
    typealias Key = Row.CoverKey

    static func main() async {
        await cancellation()
        await clearWhileLoading()
        await cache()
        drag()
    }

    private static func until(_ predicate: () -> Bool) async {
        for _ in 0..<512 {
            if predicate() { return }
            await Task.yield()
        }
        preconditionFailure("No progress")
    }

    private static func bitmap(_ side: Int = 12) -> NSImage {
        let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: side, pixelsHigh: side,
                                    bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                    colorSpaceName: .deviceRGB, bytesPerRow: side * 4, bitsPerPixel: 32)!
        let result = NSImage(size: rep.size)
        result.addRepresentation(rep)
        return result
    }

    private static func cancellation() async {
        var rows = (0...5).map { ["id": "r-\($0)", "version": "v1", "title": "Draft \($0)"] }
        var pending = [Key: CheckedContinuation<Void, Never>]()
        var cancelled = Set<Key>()
        var received = [Key]()
        let state = DocumentCenterState(action: { _,_ in fatalError("Unexpected action") }) { id, version in
            let key = Key(id: id, version: version)
            precondition(pending.count < 3)
            await withCheckedContinuation { pending[key] = $0 }
            if Task.isCancelled { cancelled.insert(key) }
            return bitmap() // intentionally returns a result after cancellation
        }
        state.update(["rows": rows])
        state.focus()
        state.section = .all
        let cells = state.results
        let keys = cells.compactMap(\.coverKey)
        precondition(keys.count == 6 && Set(keys).count == 6)
        let loader = state.thumbnails
        precondition(loader.load(cells[0], visible: false) { _ in fatalError("Hidden") } == nil)
        for _ in 0..<4 { await Task.yield() }
        precondition(pending.isEmpty)
        func request(_ cell: Row) -> UUID? {
            loader.load(cell, visible: true) { image in
                precondition(image != nil)
                received.append(cell.coverKey!)
            }
        }
        let tokens = cells.map { request($0) }
        await until { pending.count == 3 }
        precondition(Set(pending.keys) == Set(keys.prefix(3)))
        loader.cancel(tokens[1]) // scroll off-screen
        state.select(cells[0])
        precondition(state.selection == cells[0].id)
        state.query.text = "Draft 5"
        state.select(cells[0])
        precondition(state.selection.isEmpty && request(cells[0]) == nil)
        for _ in 0..<4 { await Task.yield() }
        precondition(pending.count == 3 && received.isEmpty)
        for key in keys.prefix(3) { pending.removeValue(forKey: key)!.resume() }
        await until { pending[keys[5]] != nil && cancelled.count == 3 }
        precondition(received.isEmpty && pending.count == 1)
        state.select(cells[5])
        rows[5]["version"] = "v2"
        state.update(["rows": rows])
        precondition(state.selection.isEmpty && request(cells[5]) == nil)
        let current = state.results[0]
        let currentKey = current.coverKey!
        precondition(request(current) != nil)
        await until { pending[currentKey] != nil }
        pending.removeValue(forKey: currentKey)!.resume()
        await until { received.count == 1 }
        pending.removeValue(forKey: keys[5])!.resume()
        await until { cancelled.contains(keys[5]) }
        precondition(received == [currentKey] && pending.isEmpty)
        state.hide()
        precondition(request(current) == nil)
        state.focus()
        precondition(request(current) != nil)
        state.chooseTemplate(true)
        for _ in 0..<4 { await Task.yield() }
        precondition(request(current) == nil && pending.isEmpty && received == [currentKey])
        print("PASS visible only, three actual slots, scrolling, search, selection, version replacement, template and hide")
    }

    // A favourite survives clearing history with its ID and version intact.
    private static func clearWhileLoading() async {
        var item: [String: Any] = ["id": "s-1", "title": "A", "version": "1", "accessed": 100, "favorite": true]
        var gate: CheckedContinuation<Void, Never>?
        var completed = false, delivered = false
        let state = DocumentCenterState(action: { action, _ in precondition(action == "clear") }) { _, _ in
            await withCheckedContinuation { gate = $0 }
            completed = true
            return bitmap()
        }
        state.update(["rows": [item]])
        state.focus()
        state.section = .favorites
        let row = state.results[0]
        _ = state.thumbnails.load(row) { _ in delivered = true }
        await until { gate != nil }
        let surface = state.surface
        state.clearConfirmed(state.revision)
        state.update(["rows": [item], "busy": true])
        precondition(state.thumbnails.load(row) { _ in fatalError("Pre-clear reload") } == nil)
        item["accessed"] = 0
        state.update(["rows": [item]])
        gate!.resume()
        await until { completed }
        precondition(!delivered && state.surface != surface)
        precondition(state.results.first?.coverKey == row.coverKey)
        let fresh = state.thumbnails.load(row) { _ in fatalError("Stale cache hit") }
        precondition(fresh != nil)
        state.thumbnails.cancel(fresh)
    }

    private static func cache() async {
        var fetches = 0
        let loader = CenterThumbnails { id,_ in
            fetches += 1
            return bitmap(id == "p-too-large" ? 361 : id.hasPrefix("p-") ? 360 : 12)
        }
        func load(_ id: String, _ version: String = "v1", hit: Bool = false) async {
            let row = Row(["id": id, "version": version])!
            let before = fetches
            let image = await withCheckedContinuation { (done: CheckedContinuation<NSImage?, Never>) in
                _ = loader.load(row) { done.resume(returning: $0) }
            }
            precondition(image != nil && fetches == before + (hit ? 0 : 1))
        }
        for i in 0..<12 { await load("s-\(i)") }
        await load("s-0", hit: true)
        await load("s-12")
        await load("s-0", hit: true)
        await load("s-1")
        await load("s-0", "v2")
        loader.prune(DocumentCenterIndex(["rows": [["id": "s-0", "version": "v2", "missing": true]]]))
        await load("s-0", "v2")
        await load("x-external")
        await load("x-external") // the grant must be checked again
        loader.clearImages()
        for i in 0..<9 { await load("p-\(i)") }
        await load("p-8", hit: true)
        await load("p-0")
        await load("p-too-large")
        await load("p-too-large")
        print("PASS draft LRU by count and decoded bytes, version, missing, external and outsize")
    }

    private static func drag() {
        func item(_ url: String) -> CenterFileDrop? { CenterFileDrop(Data(url.utf8)) }
        let valid = item("file:///tmp/%E6%A0%B7%E7%A8%BF.OFD")!
        for bad in ["", "/tmp/a.txt", "https://example.invalid/a.pdf", "file://server/a.txt",
                    "file:///tmp/a.exe", "file:///tmp/a.pdf/", "file:///tmp/a.txt?x",
                    "file:///tmp/a.md#x", "file:////host/share/a.json", "file:///tmp/%00.pdf",
                    "file:///tmp/%0A.pdf", "file:///tmp/a%2Fb.txt", "file:///tmp/../a.docx"] {
            precondition(item(bad) == nil)
        }
        var received = [URL]()
        let state = DocumentCenterState(action: { _,_ in fatalError("No JS path") }, thumbnail: { _,_ in nil })
        state.didDropFile = { received.append($0) }
        func single() { state.drop([valid], count: 1, external: true) }
        single()
        state.focus()
        state.drop([valid, valid], count: 2, external: true)
        state.drop([valid], count: 2, external: true)
        state.drop([valid], count: 1, external: false)
        state.update(["busy": true])
        single()
        state.update(["busy": false])
        state.chooseTemplate(true)
        single()
        state.chooseTemplate(false)
        precondition(received.isEmpty)
        single()
        state.hide()
        single()
        precondition(received.count == 1 && received.first?.lastPathComponent == "样稿.OFD")
        print("PASS external single local file callback and refusal of mixed, remote, unsupported, busy or hidden drops")
    }
}
