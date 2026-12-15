import Foundation

// A .letterdoc is UTF-8 draft JSON. There are no executable members, sidecars,
// absolute paths or new dependencies. The editor also validates every field.
enum DocumentData {
    static let type = "com.xxtx.letter-assistant.draft"
    static let limit = 120 * 1024 * 1024
    static let block = 192 * 1024
    static func validate(_ bytes: Data) throws {
        guard (1...limit).contains(bytes.count),
              let d = try? JSONSerialization.jsonObject(with: bytes) as? [String: Any] else {
            throw DocumentIssue.invalid
        }
        if let format = d["format"] as? String {
            guard format == "project-document/v1", let kind = d["kind"] as? String,
                  !kind.isEmpty, kind.utf8.count <= 240 else { throw DocumentIssue.invalid }
        } else {
            guard d["version"] as? Int == 1, d["subject"] is String,
                  d["body"] is String, d["blocks"] is [Any] else { throw DocumentIssue.invalid }
        }
    }

    // A large photo draft must not travel as one giant WebKit dictionary.
    // Only split at UTF-8 scalar boundaries, even for a four-byte emoji.
    static func part(_ bytes: Data, offset: Int) throws -> (String, Int) {
        guard offset >= 0, offset < bytes.count else { throw DocumentIssue.invalid }
        let first = bytes.startIndex + offset
        var end = min(first + block, bytes.endIndex)
        while end > first && end < bytes.endIndex && (bytes[end] & 0xc0) == 0x80 { end -= 1 }
        guard end > first, let text = String(data: bytes[first..<end], encoding: .utf8) else {
            throw DocumentIssue.invalid
        }
        return (text, end - bytes.startIndex)
    }
}

enum DocumentIssue: Error, LocalizedError {
    case invalid, changed, busy, replaced, unavailable, tooLarge, printFailed
    case missingPicture(Int,Int)
    var errorDescription: String? {
        switch self {
        case .invalid: return "无法读取这份文稿。请用助手保存的文稿文件打开，原件未改动。"
        case .missingPicture(let group,let item):
            return "第 \(group) 组的第 \(item) 张附图缺失或损坏。原稿和图注均保留，请打开完整的草稿副本。"
        case .changed: return "保存过程中又有修改，请重新保存最新内容。"
        case .busy: return "文稿还在处理，请稍候再操作。"
        case .replaced: return "磁盘上的文稿已被修改、移动或移除。请先另存副本，再对照原件。"
        case .unavailable: return "暂时无法取得编辑内容，请保留窗口并另存草稿。"
        case .tooLarge: return "文稿超过 120 MB，请减少附图或拆分文稿。"
        case .printFailed: return "打印前未能确认全部页面，请检查预览后重试。"
        }
    }
}

// One revision per document, not per template kind. Snapshot completion is
// never allowed to mark a later edit clean, even during an asynchronous save.
struct DocumentRevision {
    private(set) var generation = 0
    private(set) var captured = 0
    private(set) var data: Data?
    var pending: Bool { generation != captured }
    mutating func replace(_ bytes: Data?) {
        data = bytes; generation = 0; captured = 0
    }
    mutating func edit(_ number: Int) -> Bool {
        guard number > generation else { return false }
        generation = number
        return true
    }
    mutating func accept(_ bytes: Data, for version: Int) throws {
        guard generation == version else { throw DocumentIssue.changed }
        guard bytes.count <= DocumentData.limit else { throw DocumentIssue.tooLarge }
        guard !bytes.isEmpty else { throw DocumentIssue.invalid }
        data = bytes; captured = version
    }
    func contents() throws -> Data {
        guard let data, !pending else { throw DocumentIssue.changed }
        return data
    }
}

// Reading a draft for Duplicate or Export does not save it. Every save has a
// distinct receipt, including a retry at the same edit number.
struct DocumentSaves {
    struct Receipt: Equatable {
        fileprivate let id = UUID()
        let generation: Int
    }
    enum Outcome { case saved, recovery, copy, failed }
    private(set) var active: Receipt?
    private(set) var written = 0
    private var recovery: Int?
    private var failed: Int?

    mutating func begin(_ generation: Int) throws -> Receipt {
        guard active == nil else { throw DocumentIssue.busy }
        let receipt = Receipt(generation: generation)
        active = receipt
        failed = nil
        return receipt
    }
    @discardableResult
    mutating func finish(_ receipt: Receipt, _ outcome: Outcome) -> Bool {
        guard receipt == active else { return false }
        active = nil
        switch outcome {
        case .saved: written = receipt.generation; recovery = nil
        case .recovery: recovery = receipt.generation
        case .failed: failed = receipt.generation
        case .copy: break
        }
        return true
    }
    func status(_ generation: Int, edited: Bool, bound: Bool, recovered: Bool) -> String {
        if active?.generation == generation { return "正在保存…" }
        if failed == generation { return "未保存 · 请重试" }
        if !bound && recovery == generation && recovered { return "已暂存恢复副本" }
        if edited || generation != written { return "有未保存的修改" }
        if bound { return "已保存" }
        return recovered ? "已暂存恢复副本" : "新文稿"
    }
}
