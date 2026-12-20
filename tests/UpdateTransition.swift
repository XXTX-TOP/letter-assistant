// One CLI check of two signed releases, using the shipping updater.
// Only expand into a new, disposable directory. Do not launch either app.
import Foundation
import CryptoKit

@main struct UpdateTransition {
    enum Failure: Error { case invalid(String) }

    static func require(_ ok: Bool, _ message: String) throws {
        if !ok { throw Failure.invalid(message) }
    }

    static func key(_ file: URL) throws -> Data {
        let raw = try MacRelease.data(file, maximum: 1024)
        guard let text = String(data: raw, encoding: .ascii),
              let bytes = Data(base64Encoded: text.trimmingCharacters(in: .whitespacesAndNewlines)),
              bytes.count == 32 else { throw Failure.invalid("update public key") }
        return bytes
    }

    static func snapshot(_ app: URL, version: String) throws -> [Data] {
        try MacRelease.inspect(app, version: version)
        return try ["Info.plist", "MacOS/LetterAssistant", "Resources/LetterAssistant.html",
                    "Resources/update-ed25519.pub", "_CodeSignature/CodeResources"].map {
            let bytes = try MacRelease.data(app.appendingPathComponent("Contents/" + $0), maximum: 100_000_000)
            return Data(SHA256.hash(data: bytes))
        }
    }

    static func run() throws {
        let args = CommandLine.arguments
        let online = args.count == 7 && args.last == "--public"
        guard args.count == 6 || online else {
            throw Failure.invalid("usage: UpdateTransition PUBLIC_KEY OLD_DIR OLD_VERSION NEW_DIR NEW_VERSION [--public]")
        }
        let trusted = try key(URL(fileURLWithPath: args[1]))
        let previous = URL(fileURLWithPath: args[2], isDirectory: true).resolvingSymlinksInPath()
        let candidate = URL(fileURLWithPath: args[4], isDirectory: true).resolvingSymlinksInPath()
        let fm = FileManager.default
        let temp = fm.temporaryDirectory.resolvingSymlinksInPath()
            .appendingPathComponent("letter-transition-"+UUID().uuidString, isDirectory: true)
        try fm.createDirectory(at: temp, withIntermediateDirectories: false, attributes: [.posixPermissions:0o700])
        defer { try? fm.removeItem(at: temp) }
        let app = temp.appendingPathComponent(MacRelease.name)
        let backups = temp.appendingPathComponent("previous.noindex")
        let old = try MacRelease(installed: app, current: "0.0.0", publicKey: trusted).verified(previous)
        try require(old.version == args[3], "predecessor")
        let expanded = temp.appendingPathComponent("expanded")
        try MacRelease.run("/usr/sbin/pkgutil", ["--expand-full", previous.appendingPathComponent(old.package).path, expanded.path])
        try fm.moveItem(at: expanded.appendingPathComponent("Payload/"+MacRelease.name), to: app)
        let original = try snapshot(app, version: old.version)
        let embedded = try key(app.appendingPathComponent("Contents/Resources/update-ed25519.pub"))
        try require(embedded == trusted, "predecessor public key")
        let updater = MacRelease(installed: app, current: old.version, publicKey: embedded)
        // Opt in only after release. A signed-in GitHub CLI must never rescue a broken public update.
        let next: URL
        if online {
            guard let (folder, version) = try updater.fetch(fallback: { _, _, _ in
                throw Failure.invalid("public update transport failed")
            }) else { throw Failure.invalid("no newer release offered") }
            next = folder
            print("Public channel offered \(version)")
        } else {
            next = candidate
        }
        defer { if online { try? fm.removeItem(at: next) } }
        if online {
            let expected = try MacRelease.data(candidate.appendingPathComponent(MacRelease.manifest),
                                               maximum: MacRelease.manifestLimit)
            let received = try MacRelease.data(next.appendingPathComponent(MacRelease.manifest),
                                               maximum: MacRelease.manifestLimit)
            try require(received == expected, "public manifest differs from approved release")
        }
        let new = try updater.verified(next)
        try require(new.version == args[5], "target")
        let damaged = temp.appendingPathComponent("partial")
        try fm.createDirectory(at: damaged, withIntermediateDirectories:false)
        try fm.copyItem(at: next.appendingPathComponent(MacRelease.manifest),
                        to: damaged.appendingPathComponent(MacRelease.manifest))
        let pkg = try MacRelease.data(next.appendingPathComponent(new.package), maximum:100_000_000)
        try pkg.prefix(512).write(to: damaged.appendingPathComponent(new.package))
        do {
            try updater.install(damaged, backupDirectory: backups)
            throw Failure.invalid("truncated payload accepted")
        } catch MacRelease.Problem.signature {
            // Only explicit validation rejection counts as protection from a partial download.
        }
        try require(!fm.fileExists(atPath: backups.path), "interrupted update created a backup")
        try require(try snapshot(app, version: old.version) == original, "old app changed on failure")
        try updater.install(next, backupDirectory: backups)
        let updated = try snapshot(app, version: new.version)
        try require(updated[2] != original[2], "preview unchanged")
        try require(try key(app.appendingPathComponent("Contents/Resources/update-ed25519.pub")) == trusted, "target key")
        let installed = MacRelease(installed: app, current: new.version, publicKey: embedded)
        for dir in [previous, next] {
            let envelope = try MacRelease.data(dir.appendingPathComponent(MacRelease.manifest),
                                               maximum: MacRelease.manifestLimit)
            try require(try installed.check(envelope) == nil, "update offered an old or already installed release")
        }
        let copies = try fm.contentsOfDirectory(at: backups, includingPropertiesForKeys: nil)
        try require(copies.count == 1 && copies[0].pathExtension == "backup", "backup count")
        try fm.moveItem(at: app, to: temp.appendingPathComponent("candidate.app"))
        try fm.moveItem(at: copies[0], to: app)
        try require(try snapshot(app, version: old.version) == original, "restored predecessor mismatch")
        print("PASS \(MacRelease.cpu) \(old.version) -> \(new.version) -> \(old.version), signatures, interrupted update, editor, no downgrade, backup restore")
    }

    static func main() {
        do { try run() }
        catch {
            FileHandle.standardError.write(Data("Transition failed: \(error)\n".utf8))
            exit(1)
        }
    }
}
