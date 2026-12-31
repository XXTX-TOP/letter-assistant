import AppKit
import CryptoKit
import Darwin
import ImageIO
import PDFKit
import zlib

// No URL, path, bookmark, digest or system error is ever a web-message value.
private enum CenterFileError: Error { case unavailable, changed, storage, capacity }
private func centerUUID(_ id: String) -> Bool {
    id.utf8.count == 36 && UUID(uuidString: id)?.uuidString.lowercased() == id
}

private func centerLocalPath(_ path: String) -> String {
    // These two system aliases have fixed targets. Do not follow user symlinks.
    path.hasPrefix("/tmp/") || path.hasPrefix("/var/") ? "/private" + path : path
}

private struct CenterFileStamp: Codable, Equatable, Sendable {
    let pathDigest: Data
    let volume: String
    let inode: UInt64
    let size: Int64
    let birth, modified, changed: [Int]
    let format: String

    init(_ url: URL, volume: String, _ info: stat) {
        self.volume = volume
        pathDigest = Self.pathKey(url)
        inode = info.st_ino
        size = info.st_size
        birth = [info.st_birthtimespec.tv_sec, info.st_birthtimespec.tv_nsec]
        modified = [info.st_mtimespec.tv_sec, info.st_mtimespec.tv_nsec]
        changed = [info.st_ctimespec.tv_sec, info.st_ctimespec.tv_nsec]
        format = url.pathExtension.lowercased()
    }

    static func pathKey(_ url: URL) -> Data {
        Data(SHA256.hash(data: Data(url.path.precomposedStringWithCanonicalMapping.utf8)))
    }
}

private struct CenterGrant: Codable, Equatable, Sendable {
    let uuid: String
    let bookmark: Data
    let stamp: CenterFileStamp
    let digest: Data
    static let maximum = 96

    var valid: Bool {
        centerUUID(uuid) && (1...65_536).contains(bookmark.count) && digest.count == 32 &&
        stamp.pathDigest.count == 32 && stamp.birth.count == 2 && stamp.modified.count == 2 &&
        stamp.changed.count == 2 && stamp.size > 0
    }
}

// MARK: - A private, bundle-specific index. Never write alongside source documents.

private struct CenterGrantStore {
    let directory: URL
    private let file = "local-files-v1.plist"
    private let maximumBytes = 2 * 1024 * 1024

    static func standard() -> Self? {
        guard let bundle = Bundle.main.bundleIdentifier,
              ["com.xxtx.letter-assistant", "com.xxtx.letter-assistant.preview"].contains(bundle),
              let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
        else { return nil }
        return Self(directory: support.appendingPathComponent(bundle, isDirectory: true)
            .appendingPathComponent("PrivateDocumentCenter", isDirectory: true))
    }

    private func folder(create: Bool) throws -> Int32? {
        try secureDirectory(directory, create: create, levels: 2)
    }

    // Creation must not traverse a link inserted since the index was loaded.
    // Only our bundle directory and its private subfolder may be created.
    private func secureDirectory(_ url: URL, create: Bool, levels: Int) throws -> Int32? {
        var fd = Darwin.open(centerLocalPath(url.path), O_RDONLY | O_CLOEXEC | O_NOFOLLOW_ANY | O_DIRECTORY)
        if fd < 0 && errno == ENOENT {
            guard create else { return nil }
            guard levels > 0,
                  let parent = try secureDirectory(url.deletingLastPathComponent(), create: true, levels: levels - 1)
            else { throw CenterFileError.storage }
            defer { close(parent) }
            guard mkdirat(parent, url.lastPathComponent, 0o700) == 0 || errno == EEXIST else {
                throw CenterFileError.storage
            }
            fd = openat(parent, url.lastPathComponent, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_DIRECTORY)
        }
        var s = stat(), mount = statfs()
        let forbidden: mode_t = levels == 2 ? 0o077 : 0o022
        guard fd >= 0, fstat(fd, &s) == 0, s.st_uid == geteuid(), s.st_mode & forbidden == 0,
              fstatfs(fd, &mount) == 0, mount.f_flags & UInt32(MNT_LOCAL) != 0 else {
            if fd >= 0 { close(fd) }
            throw CenterFileError.storage
        }
        return fd
    }

    // Only a private, ordinary, single-link registry is eligible for replacement.
    private func current(in folder: Int32) throws -> FileHandle? {
        let fd = openat(folder, file, O_RDONLY | O_CLOEXEC | O_NONBLOCK | O_NOFOLLOW)
        if fd < 0 && errno == ENOENT { return nil }
        var s = stat()
        guard fd >= 0, fstat(fd, &s) == 0, s.st_uid == geteuid(),
              s.st_mode & S_IFMT == S_IFREG, s.st_mode & 0o077 == 0, s.st_nlink == 1,
              s.st_size > 0, s.st_size <= maximumBytes else {
            if fd >= 0 { close(fd) }
            throw CenterFileError.storage
        }
        return FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    }

    func read() throws -> [CenterGrant] {
        guard let fd = try folder(create: false) else { return [] }
        defer { close(fd) }
        guard let source = try current(in: fd) else { return [] }
        defer { try? source.close() }
        guard let data = try source.read(upToCount: maximumBytes + 1), data.count <= maximumBytes else {
            throw CenterFileError.storage
        }
        let grants = try PropertyListDecoder().decode([CenterGrant].self, from: data)
        guard grants.count <= CenterGrant.maximum, grants.allSatisfy(\.valid),
              Set(grants.map(\.uuid)).count == grants.count else { throw CenterFileError.storage }
        return grants
    }

    func save(_ grants: [CenterGrant]) throws {
        let encoder = PropertyListEncoder()
        encoder.outputFormat = .binary
        let data = try encoder.encode(grants)
        guard grants.count <= CenterGrant.maximum, data.count <= maximumBytes else { throw CenterFileError.capacity }
        guard let fd = try folder(create: true) else { throw CenterFileError.storage }
        defer { close(fd) }
        try current(in: fd)?.close()
        let temp = UUID().uuidString + ".tmp"
        let out = openat(fd, temp, O_WRONLY | O_CLOEXEC | O_CREAT | O_EXCL | O_NOFOLLOW, 0o600)
        guard out >= 0 else { throw CenterFileError.storage }
        let dest = FileHandle(fileDescriptor: out, closeOnDealloc: true)
        do {
            try dest.write(contentsOf: data)
            try dest.close()
            guard renameat(fd, temp, fd, file) == 0 else { throw CenterFileError.storage }
        } catch {
            try? dest.close()
            _ = unlinkat(fd, temp, 0) // the failed private transaction, never a document
            throw CenterFileError.storage
        }
    }
}

// MARK: - Local source checks and reads

private enum CenterFileInput {
    static func canonical(_ input: URL) throws -> URL {
        guard input.isFileURL, input.baseURL == nil, (input.host ?? "").isEmpty || input.host == "localhost",
              input.user == nil, input.password == nil, input.port == nil,
              input.query == nil, input.fragment == nil else { throw CenterFileError.unavailable }
        let path = centerLocalPath(input.path)
        let components = path.dropFirst().components(separatedBy: "/")
        let rejected: Set<String> = ["", ".", "..", "cloudstorage", "mobile documents", "icloud drive",
                                     "clouddocs", "fileprovider", "onedrive", "dropbox", "google drive"]
        guard path.hasPrefix("/"), !path.utf8.contains(0), components.allSatisfy({
            let name = $0.lowercased()
            return !rejected.contains(name) && !name.hasPrefix("onedrive - ") && !name.hasSuffix(".icloud")
        }) else { throw CenterFileError.unavailable }
        let url = URL(fileURLWithPath: path, isDirectory: false)
        let title = url.lastPathComponent
        guard !title.isEmpty, title.utf16.count <= 220, !title.contains(":"), !title.contains("\\"),
              title.rangeOfCharacter(from: .controlCharacters) == nil else { throw CenterFileError.unavailable }
        _ = try limit(url)
        return url
    }

    private static func limit(_ url: URL) throws -> Int64 {
        let mib: Int64 = 1_048_576
        switch url.pathExtension.lowercased() {
        case "docx", "dotx": return 120 * mib
        case "json": return (url.lastPathComponent.lowercased().hasSuffix(".模板.json") ? 2 : 120) * mib
        case "md", "txt": return mib / 2
        case "pdf": return 100 * mib
        case "ofd": return 32 * mib
        default: throw CenterFileError.unavailable
        }
    }

    // Refuse remote mount points before probing their files. Walk without
    // following any symlinks, including the parent components of a local file.
    private static func local(_ url: URL) throws -> (stat, String) {
        var list: UnsafeMutablePointer<statfs>?
        let count = getmntinfo_r_np(&list, MNT_NOWAIT)
        guard count > 0, let list else { throw CenterFileError.unavailable }
        defer { free(list) }
        let folded = url.path.lowercased()
        for i in 0..<Int(count) where list[i].f_flags & UInt32(MNT_LOCAL) == 0 {
            let mount = withUnsafeBytes(of: list[i].f_mntonname) {
                String(decoding: $0.prefix(while: { $0 != 0 }), as: UTF8.self).lowercased()
            }
            if folded == mount || folded.hasPrefix(mount + "/") { throw CenterFileError.unavailable }
        }
        var s = stat(), path = ""
        let parts = url.path.split(separator: "/")
        for (i, part) in parts.enumerated() {
            path += "/" + part
            guard lstat(path, &s) == 0, s.st_flags & UInt32(SF_DATALESS) == 0,
                  s.st_mode & S_IFMT == (i == parts.count - 1 ? S_IFREG : S_IFDIR) else {
                throw CenterFileError.unavailable
            }
        }
        guard s.st_size > 0, s.st_size <= (try limit(url)) else { throw CenterFileError.unavailable }
        let metadata = try url.resourceValues(forKeys: [.volumeIsLocalKey, .isUbiquitousItemKey, .isAliasFileKey,
                                                        .isSymbolicLinkKey, .volumeUUIDStringKey])
        guard metadata.volumeIsLocal == true, metadata.isUbiquitousItem != true, metadata.isAliasFile != true,
              metadata.isSymbolicLink != true, let volume = metadata.volumeUUIDString, !volume.isEmpty else {
            throw CenterFileError.unavailable
        }
        return (s, volume)
    }

    // Recheck the same descriptor and its directory entry on both sides of each read.
    static func inspect<T>(_ url: URL, expecting: CenterFileStamp? = nil,
                           body: (FileHandle, CenterFileStamp) throws -> T) throws -> T {
        try Task.checkCancellation()
        let (initial, volume) = try local(url)
        let stamp = CenterFileStamp(url, volume: volume, initial)
        if let expecting, expecting != stamp { throw CenterFileError.changed }
        let fd = Darwin.open(url.path, O_RDONLY | O_CLOEXEC | O_NONBLOCK | O_NOFOLLOW_ANY)
        guard fd >= 0 else { throw CenterFileError.unavailable }
        let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        defer { try? handle.close() }
        func same(_ s: stat) -> Bool {
            s.st_mode & S_IFMT == S_IFREG && s.st_dev == initial.st_dev && s.st_flags & UInt32(SF_DATALESS) == 0 &&
                CenterFileStamp(url, volume: volume, s) == stamp
        }
        var current = stat()
        guard fstat(fd, &current) == 0, same(current) else { throw CenterFileError.changed }
        let result = try body(handle, stamp)
        try Task.checkCancellation()
        guard fstat(fd, &current) == 0, same(current), lstat(url.path, &current) == 0, same(current) else {
            throw CenterFileError.changed
        }
        return result
    }

    static func read(_ handle: FileHandle, _ stamp: CenterFileStamp, capture: Bool = false) throws -> (Data, Data) {
        var bytes = Data(), digest = SHA256(), total: Int64 = 0
        while total < stamp.size {
            try Task.checkCancellation()
            let amount = min(Int(stamp.size - total), 512 * 1024)
            guard let part = try handle.read(upToCount: amount), !part.isEmpty else { throw CenterFileError.changed }
            digest.update(data: part)
            if capture { bytes.append(part) }
            total += Int64(part.count)
        }
        return (Data(digest.finalize()), bytes)
    }
}

// MARK: - File access stays off the UI actor. The worker serializes large reads.

private actor CenterFileReader {
    func bytes(_ source: URL, expecting stamp: CenterFileStamp, digest: Data?) throws -> Data {
        let url = try CenterFileInput.canonical(source)
        return try CenterFileInput.inspect(url, expecting: stamp) { handle, checked in
            let (actual, data) = try CenterFileInput.read(handle, checked, capture: true)
            if let digest, actual != digest { throw CenterFileError.changed }
            return data
        }
    }
    func preflight(_ source: URL) throws -> CenterFileStamp {
        let url = try CenterFileInput.canonical(source)
        return try CenterFileInput.inspect(url) { _, stamp in stamp }
    }

    func register(_ source: URL, expected: CenterFileStamp?) throws -> CenterGrant {
        let url = try CenterFileInput.canonical(source)
        return try CenterFileInput.inspect(url, expecting: expected) { handle, stamp in
            let digest = try CenterFileInput.read(handle, stamp).0
            let bookmark = try url.bookmarkData(options: [.minimalBookmark, .withoutImplicitSecurityScope],
                                                includingResourceValuesForKeys: nil, relativeTo: nil)
            let grant = CenterGrant(uuid: UUID().uuidString.lowercased(), bookmark: bookmark, stamp: stamp, digest: digest)
            guard grant.valid else { throw CenterFileError.storage }
            return grant
        }
    }

    private func location(_ grant: CenterGrant) throws -> URL {
        try Task.checkCancellation()
        var stale = false
        let restored = try URL(resolvingBookmarkData: grant.bookmark, options: [.withoutUI, .withoutMounting],
                               relativeTo: nil, bookmarkDataIsStale: &stale)
        let url = try CenterFileInput.canonical(restored)
        guard !stale, CenterFileStamp.pathKey(url) == grant.stamp.pathDigest else { throw CenterFileError.changed }
        return url
    }

    func verify(_ grant: CenterGrant, contents: Bool) throws -> URL {
        let url = try location(grant)
        return try CenterFileInput.inspect(url, expecting: grant.stamp) { handle, stamp in
            if contents {
                guard try CenterFileInput.read(handle, stamp).0 == grant.digest else { throw CenterFileError.changed }
            }
            return url
        }
    }

    func render(_ grant: CenterGrant) throws -> CGImage? {
        // A preview is optional. Larger files remain eligible for ordinary opening.
        guard ["pdf", "docx", "dotx"].contains(grant.stamp.format),
              grant.stamp.size <= 32 * 1_048_576 else { return nil }
        let url = try location(grant)
        return try CenterFileInput.inspect(url, expecting: grant.stamp) { handle, stamp in
            let (digest, bytes) = try CenterFileInput.read(handle, stamp, capture: true)
            try Task.checkCancellation()
            guard digest == grant.digest else { throw CenterFileError.changed }
            return autoreleasepool {
                stamp.format == "pdf" ? CenterPage.pdf(bytes) : CenterPage.word(bytes)
            }
        }
    }
}

@MainActor
final class CenterLocalFiles {
    // The editor's WebKit chooser may also be used for attachments. Keep one
    // short-lived selection in memory until the document reader confirms it.
    struct PanelChoice {
        let url: URL
        fileprivate let stamp: CenterFileStamp
        private let started = ProcessInfo.processInfo.systemUptime
        func matches(_ data: [String:Any]) -> Bool {
            let modified = stamp.modified[0] * 1000 + stamp.modified[1] / 1_000_000
            let age = ProcessInfo.processInfo.systemUptime - started
            return age >= 0 && age < 180 && data["name"] as? String == url.lastPathComponent &&
                data["size"] as? Int64 == stamp.size && data["modified"] as? Int == modified
        }
    }

    func stagePanel(_ url: URL) async -> PanelChoice? {
        guard ["json","docx","dotx","txt","md"].contains(url.pathExtension.lowercased()),
              let stamp = try? await reader.preflight(url), !Task.isCancelled else { return nil }
        return PanelChoice(url:url,stamp:stamp)
    }

    func discardPending() { pending = nil }
    private let store: CenterGrantStore?
    private let reader = CenterFileReader()
    private var grants: [CenterGrant]
    private var pending: CenterFileStamp?
    private var generation: UInt = 0
    private var dirty = false
    private var previews: [(id: String, image: NSImage, bytes: Int)] = []

    convenience init() { self.init(store: CenterGrantStore.standard()) }

    #if LETTER_TEST_FIXTURES
    convenience init(testDirectory: URL) { self.init(store: CenterGrantStore(directory: testDirectory)) }
    #endif

    private init(store: CenterGrantStore?) {
        if let store, let loaded = try? store.read() {
            self.store = store
            grants = loaded
        } else {
            self.store = nil
            grants = []
        }
    }

    private func grant(_ id: String) -> CenterGrant? {
        guard centerUUID(id) else { return nil }
        return grants.first { $0.uuid == id }
    }

    // Call after the native single-file panel and before giving anything to a reader.
    // A cancelled or failed read creates neither a persistent grant nor history.
    func preflight(_ url: URL) async throws {
        pending = nil
        let epoch = generation
        // A damaged history index must not prevent manual opening of a valid local file.
        do {
            let stamp = try await reader.preflight(url)
            guard !Task.isCancelled, epoch == generation else { throw CenterFileError.changed }
            pending = stamp
        } catch { throw CenterFileError.unavailable }
    }

    // A recent item must still match its registered content at the time of
    // the actual read, including a replacement between preflight and reading.
    func approvedBytes(_ url: URL, id: String?) async throws -> Data {
        guard let stamp = pending else { throw CenterFileError.unavailable }
        let generationBefore = generation
        let prior = id.flatMap { grant($0) }
        if id != nil, prior?.stamp != stamp { throw CenterFileError.changed }
        let data = try await reader.bytes(url, expecting: stamp, digest: prior?.digest)
        guard generation == generationBefore, pending == stamp, !Task.isCancelled else { throw CenterFileError.changed }
        return data
    }

    // Only the native host calls this, after a confirmed successful read. There is
    // deliberately no registration-by-string or registration-by-script entry.
    func record(_ url: URL, panel: PanelChoice? = nil) async throws -> [String: Any] {
        guard let store else { throw CenterFileError.storage }
        if let panel, panel.url != url { throw CenterFileError.unavailable }
        let epoch = generation, staged = panel?.stamp ?? pending
        pending = nil
        let item: CenterGrant
        do { item = try await reader.register(url, expected: staged) }
        catch { throw CenterFileError.unavailable }
        guard !Task.isCancelled, epoch == generation else { throw CenterFileError.changed }
        let existing = grants.first { $0.stamp == item.stamp && $0.digest == item.digest }
        let uuid = existing?.uuid ?? item.uuid
        let nextItem = CenterGrant(uuid: uuid, bookmark: item.bookmark, stamp: item.stamp, digest: item.digest)
        if existing != nextItem || dirty {
            let next = grants.filter { $0.uuid != uuid } + [nextItem]
            guard next.count <= CenterGrant.maximum else { throw CenterFileError.capacity }
            do { try store.save(next) } catch { throw CenterFileError.storage }
            grants = next
            dirty = false
        }
        let stamp = item.stamp
        let modified = stamp.modified[0] * 1000 + stamp.modified[1] / 1_000_000
        return ["uuid": uuid, "title": url.lastPathComponent, "format": stamp.format,
                "modified": max(0, modified), "missing": false]
    }

    func resolve(_ id: String) async throws -> URL {
        guard let entry = grant(id) else { throw CenterFileError.unavailable }
        do {
            let url = try await reader.verify(entry, contents: true)
            guard !Task.isCancelled, grant(id) == entry else { throw CenterFileError.changed }
            return url
        } catch { throw CenterFileError.unavailable }
    }

    // Availability is a metadata check, never permission to save or skip resolve().
    func check(_ id: String) async -> Bool {
        guard let entry = grant(id), (try? await reader.verify(entry, contents: false)) != nil else { return false }
        return !Task.isCancelled && grant(id) == entry
    }

    func thumbnail(_ id: String) async -> NSImage? {
        guard let entry = grant(id), !Task.isCancelled else { return nil }
        if previews.contains(where: { $0.id == id }) {
            guard await check(id), grant(id) == entry else {
                previews.removeAll { $0.id == id }
                return nil
            }
            if let hit = previews.firstIndex(where: { $0.id == id }) {
                let item = previews.remove(at: hit)
                previews.append(item)
                return item.image
            }
        }
        guard let bitmap = try? await reader.render(entry), !Task.isCancelled, grant(id) == entry else { return nil }
        let image = NSImage(cgImage: bitmap, size: NSSize(width: bitmap.width, height: bitmap.height))
        let bytes = bitmap.bytesPerRow * bitmap.height
        previews.removeAll { $0.id == id }
        previews.append((id, image, bytes))
        while previews.count > 24 || previews.reduce(0, { $0 + $1.bytes }) > 12 * 1_048_576 {
            previews.removeFirst()
        }
        return image
    }

    @discardableResult
    func keepOnly(_ ids: Set<String>) -> Bool {
        guard let store, ids.allSatisfy(centerUUID) else { return false }
        generation &+= 1
        pending = nil
        previews.removeAll { !ids.contains($0.id) }
        let next = grants.filter { ids.contains($0.uuid) }
        if next == grants && !dirty { return true }
        // Revoke in memory immediately. If disk writes fail, tell the caller
        // and retry on the next cleanup, even if its retained IDs are identical.
        grants = next
        do {
            try store.save(next)
            dirty = false
            return true
        } catch {
            dirty = true
            return false
        }
    }

    @discardableResult
    func forget(_ id: String) -> Bool {
        guard centerUUID(id) else { return false }
        return keepOnly(Set(grants.lazy.map(\.uuid).filter { $0 != id }))
    }
}

// MARK: - Static first page only. No Quick Look, external converters, PDF actions or XML execution.

private enum CenterPage {
    static let side = 480

    private static func bitmap(_ size: CGSize, draw: (CGContext, CGRect) -> Void) -> CGImage? {
        guard size.width.isFinite, size.height.isFinite, size.width >= 1, size.height >= 1,
              size.width <= 20_000, size.height <= 20_000, !Task.isCancelled else { return nil }
        let ratio = CGFloat(side) / max(size.width, size.height)
        let w = Int((size.width * ratio).rounded()), h = Int((size.height * ratio).rounded())
        guard w > 0, h > 0, w <= side, h <= side,
              let canvas = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8,
                                     bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                     bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        let box = CGRect(x: 0, y: 0, width: w, height: h)
        canvas.setFillColor(gray: 1, alpha: 1)
        canvas.fill(box)
        draw(canvas, box)
        return Task.isCancelled ? nil : canvas.makeImage()
    }

    static func pdf(_ data: Data) -> CGImage? {
        guard data.count >= 8, data.starts(with: "%PDF-".utf8), (49...50).contains(data[5]),
              data[6] == 46, (48...57).contains(data[7]), let pdf = PDFDocument(data: data),
              !pdf.isEncrypted, !pdf.isLocked, (1...1000).contains(pdf.pageCount),
              let page = pdf.page(at: 0)?.pageRef else { return nil }
        let crop = page.getBoxRect(.cropBox)
        guard !crop.isEmpty, crop.origin.x.isFinite, crop.origin.y.isFinite,
              page.rotationAngle % 90 == 0 else { return nil }
        let size = page.rotationAngle % 180 == 0 ? crop.size : CGSize(width: crop.height, height: crop.width)
        // Quartz may leave a small source at 1:1 inside a larger target. Rotate
        // in source units first, then fit the whole crop to the actual bitmap.
        let rotation = page.getDrawingTransform(.cropBox, rect: CGRect(origin: .zero, size: size),
                                                rotate: 0, preserveAspectRatio: true)
        let bounds = crop.applying(rotation)
        guard !bounds.isEmpty, !bounds.isInfinite, bounds.midX.isFinite, bounds.midY.isFinite else { return nil }
        return bitmap(size) { canvas, target in
            let scale = min(target.width / bounds.width, target.height / bounds.height)
            canvas.translateBy(x: target.midX - bounds.midX * scale, y: target.midY - bounds.midY * scale)
            canvas.scaleBy(x: scale, y: scale)
            canvas.concatenate(rotation)
            canvas.drawPDFPage(page)
        }
    }

    static func word(_ data: Data) -> CGImage? {
        guard let (type, raw) = CenterWordPreview(data: data).picture() else { return nil }
        let signature: [UInt8] = type == "public.png" ? [137,80,78,71,13,10,26,10] : [255,216,255]
        guard raw.starts(with: signature), !Task.isCancelled,
              let source = CGImageSourceCreateWithData(raw as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
              CGImageSourceGetType(source) as String? == type, CGImageSourceGetCount(source) == 1,
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let w = properties[kCGImagePropertyPixelWidth] as? Int,
              let h = properties[kCGImagePropertyPixelHeight] as? Int,
              (1...8192).contains(w), (1...8192).contains(h), w * h <= 16_777_216 else { return nil }
        let options: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true,
                                        kCGImageSourceCreateThumbnailWithTransform: true,
                                        kCGImageSourceThumbnailMaxPixelSize: side,
                                        kCGImageSourceShouldCacheImmediately: true]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
              image.width <= side, image.height <= side else { return nil }
        return bitmap(CGSize(width: image.width, height: image.height)) { $0.draw(image, in: $1) }
    }
}

// A narrow, in-memory ZIP reader for Word's own embedded package thumbnail.
// Never enumerate an archive onto disk or use arbitrary document illustrations.
private struct CenterWordPreview {
    let data: Data
    private let maximum = 3 * 1_048_576

    private func u16(_ position: Int) -> Int {
        Int(data[position]) | (Int(data[position + 1]) << 8)
    }

    private func u32(_ position: Int) -> Int {
        u16(position) | (u16(position + 2) << 16)
    }

    func picture() -> (String, Data)? {
        guard data.count >= 22, u32(0) == 0x04034b50 else { return nil }
        let offsets = stride(from: data.count - 22, through: max(0, data.count - 65557), by: -1)
        guard let end = offsets.first(where: { u32($0) == 0x06054b50 && $0 + 22 + u16($0 + 20) == data.count }),
              u32(end + 4) == 0, u16(end + 8) == u16(end + 10),
              (1...4096).contains(u16(end + 10)), u32(end + 16) + u32(end + 12) == end else { return nil }
        let directory = u32(end + 16)
        var position = directory, word = false, types = false
        var thumbnail: (Int, String, String)?
        for _ in 0..<u16(end + 10) {
            guard !Task.isCancelled, position + 46 <= end, u32(position) == 0x02014b50,
                  u16(position + 34) == 0 else { return nil }
            let n = u16(position + 28)
            let next = position + 46 + n + u16(position + 30) + u16(position + 32)
            guard n > 0, n <= 1024, next <= end else { return nil }
            let name = String(decoding: data[(position + 46)..<(position + 46 + n)], as: UTF8.self)
            switch name {
            case "word/document.xml": word = true
            case "[Content_Types].xml": types = true
            case "docProps/thumbnail.jpeg", "docProps/thumbnail.jpg", "docProps/thumbnail.png":
                guard thumbnail == nil else { return nil }
                thumbnail = (position, name, name.hasSuffix(".png") ? "public.png" : "public.jpeg")
            default: break
            }
            position = next
        }
        guard position == end, word, types, let (entry, name, type) = thumbnail,
              let data = extract(entry, name: name, before: directory) else { return nil }
        return (type, data)
    }

    private func extract(_ entry: Int, name: String, before directory: Int) -> Data? {
        let flags = u16(entry + 8), method = u16(entry + 10), expected = u32(entry + 16)
        let compressed = u32(entry + 20), length = u32(entry + 24), local = u32(entry + 42)
        guard flags & ~0x080e == 0, method == 0 || method == 8,
              compressed > 0, compressed <= maximum, length > 0, length <= maximum, length <= compressed * 200,
              local + 30 <= directory, u32(local) == 0x04034b50, u16(local + 6) == flags,
              u16(local + 8) == method, u16(local + 26) == name.utf8.count else { return nil }
        if flags & 8 == 0 {
            guard u32(local + 14) == expected, u32(local + 18) == compressed,
                  u32(local + 22) == length else { return nil }
        }
        let first = local + 30, last = first + name.utf8.count
        let payload = last + u16(local + 28)
        guard payload + compressed <= directory, data[first..<last].elementsEqual(name.utf8) else { return nil }
        let packed = data.subdata(in: payload..<(payload + compressed))
        let raw: Data
        if method == 0 {
            guard compressed == length else { return nil }
            raw = packed
        } else {
            var stream = z_stream()
            guard inflateInit2_(&stream, -MAX_WBITS, ZLIB_VERSION, Int32(MemoryLayout<z_stream>.size)) == Z_OK
                else { return nil }
            defer { inflateEnd(&stream) }
            var result = Data(count: length)
            let status = packed.withUnsafeBytes { source in
                result.withUnsafeMutableBytes { output in
                    stream.next_in = UnsafeMutablePointer(mutating: source.bindMemory(to: UInt8.self).baseAddress)
                    stream.avail_in = uInt(compressed)
                    stream.next_out = output.bindMemory(to: UInt8.self).baseAddress
                    stream.avail_out = uInt(length)
                    return inflate(&stream, Z_FINISH)
                }
            }
            guard status == Z_STREAM_END, stream.total_out == length, stream.total_in == compressed else { return nil }
            raw = result
        }
        let checksum = raw.withUnsafeBytes { crc32(0, $0.bindMemory(to: UInt8.self).baseAddress, uInt(length)) }
        return checksum == expected ? raw : nil
    }
}
