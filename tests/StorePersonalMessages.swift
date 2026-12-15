#if MAC_APP_STORE && STORE_SESSION_WIRE_TEST
import Foundation

// Consume only synthetic frames written to stdin by store-personal-session.cjs.
// This does not instantiate the bridge, a web view or a system picker.
@main
private struct StorePersonalMessages {
    struct Invalid:Error {}
    @MainActor static func verify() throws {
        let data=FileHandle.standardInput.readDataToEndOfFile()
        guard data.count<=128*1024,
              let sample=try JSONSerialization.jsonObject(with:data) as? [String:[[String:Any]]],
              let frames=sample["frames"],let negative=sample["forbidden"],negative.count>=7 else {throw Invalid()}
        var seen=Set<String>()
        for raw in frames {
            guard let op=raw["op"] as? String else {throw Invalid()}
            let scope=raw["scope"] as? String
            let lease=raw["lease"] as? String
            switch try StorePersonalBridge.parse(raw) {
            case .status:guard op=="status" else {throw Invalid()}
            case .connect(let mode,let id):
                guard op=="connect",id==scope,mode.rawValue==raw["mode"] as? String else {throw Invalid()}
                seen.insert(mode.rawValue)
            case .disconnect(let forget,let id,let key):
                guard op==(forget ? "forget":"disconnect"),id==scope,key==lease else {throw Invalid()}
            case .transfer(let request):
                guard op=="list",let parsed=try JSONSerialization.jsonObject(with:request) as? NSDictionary,
                      parsed.isEqual(to:raw) else {throw Invalid()}
            }
            seen.insert(op)
        }
        guard seen==Set(["status","connect","existing","create","resume","disconnect","forget","list"])
            else {throw Invalid()}
        for raw in negative {
            do {_=try StorePersonalBridge.parse(raw);throw Invalid()}
            catch is PersonalSyncVault.Failure {continue}
        }
        print("LA02 native parser accepted \(frames.count) JS frames, rejected \(negative.count) stale or misplaced inputs")
    }
    @MainActor static func main() {
        do {try verify()}
        catch {
            print("LA02 incompatible or unexpected frame")
            exit(1)
        }
    }
}
#endif
