// Read-only preflight in the isolated Apple Silicon job. No installer, app launch,
// private keys or transport. The caller pins the old feed and repository public key.
import Foundation
import CryptoKit

@main struct MacSetupPreflight {
    static func verify(version: String, folder: URL, key: Data) throws {
        let client = MacRelease(installed:folder, current:"1.6.18", publicKey:key)
        if version == "1.6.18" {
            // verifyHistoricalArchive checks the signed dual manifest and ARM flat file.
            // Verify the Intel flat file against that same authenticated snapshot too.
            let path = folder.appendingPathComponent("LetterAssistant-Updates.json")
            let raw = try MacRelease.data(path, maximum:MacRelease.manifestLimit)
            try client.verifyHistoricalArchive(folder)
            let envelope = try JSONDecoder().decode(MacRelease.Envelope.self, from:raw)
            let publicKey = try Curve25519.Signing.PublicKey(rawRepresentation:key)
            guard publicKey.isValidSignature(envelope.signature, for:envelope.payload),
                  try MacRelease.data(path, maximum:MacRelease.manifestLimit) == raw else { throw MacRelease.Problem.signature }
            let index = try JSONDecoder().decode(MacRelease.Index.self, from:envelope.payload)
            guard let intel = index.files["x86_64"] else { throw MacRelease.Problem.signature }
            let data = try MacRelease.data(folder.appendingPathComponent("LetterAssistant-1.6.18-macOS-x86_64.pkg"),
                                           maximum:intel.bytes)
            guard data.count == intel.bytes,
                  SHA256.hash(data:data).map({String(format:"%02x",$0)}).joined() == intel.sha256
                else { throw MacRelease.Problem.signature }
            print("Verified historical ARM and Intel components as data only.")
            return
        }
        // Verify the complete Setup bytes with the checkout key before any expansion.
        let index = try client.verified(folder)
        guard index.version == version else { throw MacRelease.Problem.signature }
        let expanded = folder.appendingPathComponent("checked-" + UUID().uuidString)
        defer { try? FileManager.default.removeItem(at:expanded) }
        try MacRelease.run("/usr/sbin/pkgutil", ["--expand-full",folder.appendingPathComponent(index.package).path,expanded.path])
        let app = try MacRelease.setupApp(expanded,version:version)
        try MacRelease.inspect(app,version:version)
        try MacRelease.run("/usr/bin/codesign",["--verify","--strict",app.appendingPathComponent("Contents/MacOS/LetterPeer").path])
        let embedded = try MacRelease.data(app.appendingPathComponent("Contents/Resources/update-ed25519.pub"),maximum:8192)
        guard embedded == (try MacRelease.data(URL(fileURLWithPath:"packaging/update-ed25519.pub"),maximum:8192))
            else { throw MacRelease.Problem.signature }
        print("Verified signed Setup, application, nested peer and update key for",version)
    }
    static func main() throws {
        let args = CommandLine.arguments
        guard args.count == 3 else { throw MacRelease.Problem.package }
        let text = try String(contentsOfFile:"packaging/update-ed25519.pub",encoding:.ascii)
        guard let key = Data(base64Encoded:text.trimmingCharacters(in:.whitespacesAndNewlines))
            else { throw MacRelease.Problem.signature }
        try verify(version:args[1], folder:URL(fileURLWithPath:args[2]).resolvingSymlinksInPath(), key:key)
    }
}
