"""Offline transition proof on Apple Silicon. Optionally pass --staged DIR
to check the old public asset in a prepared release. No checkout history needed.
The Intel case selects the old CPU branch in an ARM process, not an Intel build.
No app, real installer, updater process, credentials or network are used.
"""
import argparse
import hashlib
from pathlib import Path
import platform
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parents[1]
FROZEN = "8eee77ba3808c6a4eb8f2f49ba9c26a52be153e5b9b4d75d924744171e247a21"
PUBLIC = "ece25f2e6c2138b0b5705dad20b41fece303c135add7ab1a85210849faa88d20"
# v1.6.18 265fcb0111917f8424f1b63eac97193e70e28082 packaging/Updates.swift
# git blob a6c943c6bc97ac07703d50907397e87f824bd509, sed -n '7,29p;37,84p;171,203p'
# Keep the original check, file limits, version comparison, routing and fetch.
SOURCE = "41a92b1ab67958a98223ffe2c7e2bc9cfaff910fc8a5482a00457612e0bb0086"
LEGACY = r"""
struct MacRelease {
    static let bundleID = "com.xxtx.letter-assistant"
    static let name = "工作联系函助手.app"
    static let manifest = "LetterAssistant-Updates.json"
    static let manifestLimit = 8192
    static let repository = "github.com/XXTX-TOP/letter-assistant"
    #if arch(arm64)
    static let cpu = "arm64"
    static let machine: Int32 = CPU_TYPE_ARM64
    #else
    static let cpu = "x86_64"
    static let machine: Int32 = CPU_TYPE_X86_64
    #endif

    enum Problem: String, LocalizedError {
        case download = "未能从 GitHub 下载正式版。请检查网络连接，或稍后从发布页下载。当前版本仍可离线使用。"
        case signature = "更新签名、版号或文件校验不符，已拒绝更新。"
        case package = "安装包与本机或当前应用不匹配，已保留现有版本。"
        case path = "请将助手放在“应用程序”目录并确认当前用户可以更新它。"
        case changed = "应用已被其他进程更新，请重新打开后检查。"
        case rollback = "更新后的校验或回退未完成。两个版本均已保留，请核对应用目录并重新安装已验证的正式版。"
        var errorDescription: String? { rawValue }
    }
    struct Envelope: Decodable { let payload: Data; let signature: Data }
    struct Asset: Decodable { let bytes: Int; let sha256: String }
    struct Index: Decodable {
        let app: String
        let schema: Int
        let version: String
        let files: [String: Asset]
        var package: String { "LetterAssistant-\(version)-macOS-\(MacRelease.cpu).pkg" }
    }
    let installed: URL
    let current: String
    let publicKey: Data

    static func version(_ value: String) throws -> [Int] {
        let parts = value.split(separator: ".", omittingEmptySubsequences: false)
        let components = parts.compactMap { Int($0) }
        guard parts.count == 3, components.count == 3,
              components.allSatisfy({ (0...999999).contains($0) }),
              components.map(String.init).joined(separator: ".") == value else { throw Problem.signature }
        return components
    }
    static func data(_ file: URL, maximum: Int) throws -> Data {
        let properties = try file.resourceValues(forKeys: [.fileSizeKey,.isRegularFileKey,.isSymbolicLinkKey])
        guard properties.isRegularFile == true, properties.isSymbolicLink != true,
              let n = properties.fileSize, n > 0, n <= maximum else { throw Problem.signature }
        let bytes = try Data(contentsOf: file)
        guard bytes.count == n else { throw Problem.signature }
        return bytes
    }
    func check(_ bytes: Data) throws -> Index? {
        let decoder = JSONDecoder()
        let envelope = try decoder.decode(Envelope.self, from: bytes)
        let key = try Curve25519.Signing.PublicKey(rawRepresentation: publicKey)
        guard key.isValidSignature(envelope.signature, for: envelope.payload) else { throw Problem.signature }
        let index = try decoder.decode(Index.self, from: envelope.payload)
        guard index.app == Self.bundleID, index.schema == 1, let asset = index.files[Self.cpu],
              (1_000_000...100_000_000).contains(asset.bytes), asset.sha256.utf8.count == 64,
              asset.sha256.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }) else { throw Problem.signature }
        return try Self.version(current).lexicographicallyPrecedes(Self.version(index.version)) ? index : nil
    }
    func verified(_ folder: URL) throws -> Index {
        guard let index = try check(Self.data(folder.appendingPathComponent(Self.manifest), maximum: Self.manifestLimit)),
              let asset = index.files[Self.cpu] else { throw Problem.signature }
        let bytes = try Self.data(folder.appendingPathComponent(index.package), maximum: asset.bytes)
        guard bytes.count == asset.bytes,
              SHA256.hash(data: bytes).map({String(format:"%02x",$0)}).joined() == asset.sha256 else { throw Problem.signature }
        return index
    }
    func fetch(download: (URL, Int, TimeInterval) throws -> Data = PublicDownload.get,
               fallback: (URL, String?, TimeInterval) throws -> Void = MacRelease.privateDownload) throws -> (URL, String)? {
        let fs = FileManager.default
        let folder = fs.temporaryDirectory.appendingPathComponent("letter-update-"+UUID().uuidString)
        try fs.createDirectory(at: folder, withIntermediateDirectories: false, attributes: [.posixPermissions:0o700])
        var keep = false
        defer { if !keep { try? fs.removeItem(at: folder) } }
        var useCLI = false
        func get(_ name: String, maximum: Int, tag: String? = nil) throws {
            let file = folder.appendingPathComponent(name)
            let timeout: TimeInterval = tag == nil ? 35 : 240
            if !useCLI {
                let path = tag.map { "download/" + $0 } ?? "latest/download"
                guard let url = URL(string: "https://\(Self.repository)/releases/\(path)/\(name)") else { throw Problem.signature }
                do {
                    let bytes = try download(url, maximum, timeout)
                    try bytes.write(to: file, options: .withoutOverwriting)
                    return
                } catch Problem.download {
                    // Only transport failures can select the legacy path, never a rejected release.
                    useCLI = true
                }
            }
            try fallback(file, tag, timeout)
        }
        try get(Self.manifest, maximum: Self.manifestLimit)
        guard let index = try check(Self.data(folder.appendingPathComponent(Self.manifest), maximum: Self.manifestLimit)),
              let asset = index.files[Self.cpu] else { return nil }
        try get(index.package, maximum: asset.bytes, tag: "v"+index.version)
        _ = try verified(folder)
        keep = true
        return (folder,index.version)
    }
"""[1:]

# Default transports cannot access the network, even if a probe omits a closure.
END = r"""
    private enum PublicDownload {
        static func get(_ u: URL, _ n: Int, _ t: TimeInterval) throws -> Data { throw Failure.unexpected }
    }
    private static func privateDownload(_ u: URL, _ tag: String?, _ t: TimeInterval) throws {
        throw Failure.unexpected
    }
}
"""

PROBE = r"""
import Foundation
import CryptoKit
import Darwin

enum Failure: Error { case unexpected, historicalStop, bad(String) }
func need(_ ok: Bool, _ label: String) throws {
    if !ok { throw Failure.bad(label) }
}
"""

SCENARIO = r"""
static func exercise(_ expectedCPU: String, bytes: Data, key: Data) throws {
    let root = FileManager.default.temporaryDirectory
    let base = "https://github.com/XXTX-TOP/letter-assistant/releases/"
    let manifest = "LetterAssistant-Updates.json"
    let latest = base + "latest/download/" + manifest
    let flat = "LetterAssistant-1.6.18-macOS-" + expectedCPU + ".pkg"
    let limit = expectedCPU == "arm64" ? 23612084 : 23955976
    let sizeAndHash = [
        "arm64": (23612084, "b92fe754172d8a82df9dfe44bb34ec755c0857a6a749a27696011b9251e4eabc"),
        "x86_64": (23955976, "0b70a1e05159accbea512459572bd606e054ffe2f87df7dfc80ae7a3cd8cd0cf")
    ]
    func client(_ current: String) -> MacRelease {
        MacRelease(installed: root, current: current, publicKey: key)
    }
    guard let index = try client("1.6.17").check(bytes) else { throw Failure.unexpected }
    try need(index.version == "1.6.18" && index.package == flat && index.files.count == 2, "historical mapping")
    for (cpu, pair) in sizeAndHash {
        try need(index.files[cpu]?.bytes == pair.0 && index.files[cpu]?.sha256 == pair.1, "asset " + cpu)
    }
    // Success and transport fallback must request exactly the same pinned files.
    for current in ["1.6.17", "1.6.18", "1.6.19"] {
        for cli in [false, true] {
            var calls = [String]()
            let older = current == "1.6.17"
            do {
                let result = try client(current).fetch(download: { url, maximum, timeout in
                    calls.append(url.absoluteString)
                    if url.absoluteString == latest {
                        try need(maximum == 8192 && timeout == 35, "index limits")
                        if cli { throw MacRelease.Problem.download }
                        return bytes
                    }
                    try need(older && !cli && maximum == limit && timeout == 240, "package limits")
                    throw Failure.historicalStop
                }, fallback: { file, tag, timeout in
                    calls.append("cli " + (tag ?? "latest") + " " + file.lastPathComponent)
                    try need(cli, "unexpected fallback")
                    if tag == nil {
                        try bytes.write(to: file, options: .withoutOverwriting)
                        return
                    }
                    try need(older && timeout == 240, "fallback package")
                    throw Failure.historicalStop
                })
                try need(!older && result == nil, "false upgrade or missing historical download")
            } catch Failure.historicalStop {
                try need(older, "new package before migration")
            }
            var expected = [latest]
            if cli { expected.append("cli latest " + manifest) }
            if older {
                expected.append(cli ? "cli v1.6.18 " + flat : base + "download/v1.6.18/" + flat)
            }
            try need(calls == expected, "unexpected request: " + calls.joined(separator: ", "))
        }
    }
    // Keep valid JSON and alter only one byte of the signature.
    let envelope = try JSONDecoder().decode(MacRelease.Envelope.self, from: bytes)
    var sig = envelope.signature
    sig[0] ^= 1
    let damaged = try JSONSerialization.data(withJSONObject: [
        "payload": envelope.payload.base64EncodedString(), "signature": sig.base64EncodedString()])
    var requests = [String]()
    do {
        _ = try client("1.6.17").fetch(download: { url, _, _ in
            requests.append(url.absoluteString)
            return damaged
        }, fallback: { _, _, _ in throw Failure.unexpected })
        throw Failure.bad("accepted changed signature")
    } catch MacRelease.Problem.signature {
        try need(requests == [latest], "fallback or download after damaged signature")
    }
    print("PASS", expectedCPU, "legacy metadata, fixed feed, package request boundaries and signature rejection")
}
"""


def pinned(path, expected):
    if path.is_symlink() or not path.is_file() or not 0 < path.stat().st_size <= 8192:
        raise ValueError(f"Missing or invalid {path.name}")
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(f"Unexpected bytes in {path.name}")
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--staged", type=Path, help="Release directory containing LetterAssistant-Updates.json")
    args = parser.parse_args()
    if hashlib.sha256(LEGACY.encode()).hexdigest() != SOURCE:
        raise ValueError("Frozen v1.6.18 source changed")
    data = pinned(ROOT / "packaging/legacy-updates-1.6.18.json", FROZEN)
    public = pinned(ROOT / "packaging/update-ed25519.pub", PUBLIC)
    if args.staged is not None:
        data = pinned(args.staged / "LetterAssistant-Updates.json", FROZEN)
    if platform.system() != "Darwin" or platform.machine() != "arm64":
        raise SystemExit("The offline Swift probe requires native Apple Silicon")
    # Both cases use the same unmodified 1.6.18 methods. Only CPU selection differs.
    intel = LEGACY.replace("#if arch(arm64)", "#if false")
    if intel == LEGACY:
        raise ValueError("Missing legacy CPU switch")
    probe = PROBE
    for name, source in [("Native", LEGACY), ("HistoricalIntel", intel)]:
        probe += "enum " + name + " {\n" + source + END + SCENARIO + "}\n"
    probe += r"""
do {
    let data = try Data(contentsOf: URL(fileURLWithPath: "frozen.json"))
    let text = try String(contentsOfFile: "historical.pub", encoding: .ascii)
    guard let key = Data(base64Encoded: text.trimmingCharacters(in: .whitespacesAndNewlines))
        else { throw Failure.unexpected }
    try Native.exercise("arm64", bytes: data, key: key)
    try HistoricalIntel.exercise("x86_64", bytes: data, key: key)
} catch {
    print("FAIL", error)
    exit(1)
}
"""
    with tempfile.TemporaryDirectory(prefix="letter-transition-") as scratch:
        root = Path(scratch).resolve()
        env = dict(PATH="/usr/bin:/bin:/usr/sbin:/sbin", HOME=str(root), TMPDIR=str(root),
                   CFFIXED_USER_HOME=str(root), CLANG_MODULE_CACHE_PATH=str(root / "cache"))
        (root / "frozen.json").write_bytes(data)
        (root / "historical.pub").write_bytes(public)
        (root / "main.swift").write_text(probe, encoding="utf-8")
        subprocess.run(["/usr/bin/swiftc", "-j", "1", "-module-cache-path", str(root / "cache"),
                        "main.swift", "-o", "probe"], env=env, cwd=root, check=True, timeout=90)
        subprocess.run([str(root / "probe")], env=env, cwd=root, check=True, timeout=15)
    print("Checked staged legacy asset" if args.staged else "Reference only; staged asset not checked")


if __name__ == "__main__":
    main()
