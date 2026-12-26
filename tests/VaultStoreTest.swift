import Foundation
import CryptoKit

@main struct VaultStoreTest {
    static func digest(_ b:Data)->String {SHA256.hash(data:b).map{String(format:"%02x",$0)}.joined()}
    static func checkServiceNames() {
        let release="com.xxtx.letter-assistant"
        let preview=release+".preview",intents=release+".intents-preview"
        precondition(VaultKeychainScope.service(for:release,intentsPreview:false)=="com.xxtx.letter-assistant.drive.v1")
        precondition(VaultKeychainScope.service(for:preview,intentsPreview:false)=="com.xxtx.letter-assistant.preview.drive.v1")
        precondition(VaultKeychainScope.service(for:intents,intentsPreview:true)=="com.xxtx.letter-assistant.intents-preview.drive.v1")
        for id in [release,preview] {precondition(VaultKeychainScope.service(for:id,intentsPreview:true)==nil)}
        precondition(VaultKeychainScope.service(for:intents,intentsPreview:false)==nil)
        for mode in [false,true] {
            precondition(VaultKeychainScope.service(for:nil,intentsPreview:mode)==nil)
            precondition(VaultKeychainScope.service(for:release+".unknown",intentsPreview:mode)==nil)
        }
    }
    static func main() async throws {
        let env=ProcessInfo.processInfo.environment
        let hosted = env["GITHUB_ACTIONS"]=="true" && ((env["RUNNER_ENVIRONMENT"]=="github-hosted" && ["X64", "ARM64"].contains(env["RUNNER_ARCH"] ?? "")) ||
             (env["RUNNER_ENVIRONMENT"]=="self-hosted" && env["RUNNER_ARCH"]=="ARM64" &&
              env["LETTER_MAC_ISOLATED"]=="1" && env["GITHUB_REPOSITORY_ID"]=="1494600358"))
        #if os(macOS) && arch(arm64)
        let root = env["LETTER_APPLE_TEMP"] ?? ""
        let isolated = !root.isEmpty && env["LETTER_APPLE_LOCAL"]=="1" && env["CI"]==nil &&
            env["HOME"]==root+"/home" && env["CFFIXED_USER_HOME"]==root+"/home" && env["TMPDIR"]==root+"/tmp"
        precondition(hosted || isolated)
        #else
        precondition(hosted)
        #endif
        checkServiceNames()
        let fm=FileManager.default
        let place=fm.temporaryDirectory.appendingPathComponent("DriveTests-"+UUID().uuidString,isDirectory:true)
        try fm.createDirectory(at:place,withIntermediateDirectories:true)
        defer {try? fm.removeItem(at:place)}
        let suite="temporary.letter.tests."+UUID().uuidString
        let host=VaultStore(suite:suite),peer=VaultStore(suite:suite)
        let pass=UUID().uuidString
        let initial=try VaultStore.target(place)
        precondition(!initial.existing)
        let access=try await host.connect(initial,password:pass,remember:false)
        precondition(!access.remembered && !access.cloud)
        let join=try VaultStore.target(access.url)
        precondition(join.existing)
        do {
            _=try await peer.connect(join,password:"different synthetic password",remember:false)
            fatalError("unexpected unlock")
        }catch VaultFailure.password {}
        let remote=try await peer.connect(join,password:pass,remember:false)
        precondition(remote.id==access.id)
        let payload=Data((0..<(2*384*1024+65)).map{UInt8(truncatingIfNeeded:$0*37)})
        let sha=digest(payload)
        let first=try await host.begin(sha:sha,index:true,size:payload.count)
        do {
            _=try await host.append(first.id,part:1,encoded:"AA==")
            fatalError("out of order")
        }catch VaultFailure.invalid {}
        _=try await host.append(first.id,part:0,encoded:payload.prefix(first.chunk).base64EncodedString())
        await host.cancel(first.id)
        let before=try await host.listing();precondition(before.isEmpty)
        let leftovers=try fm.contentsOfDirectory(atPath:access.url.path)
        precondition(!leftovers.contains(where:{$0.hasPrefix(".pending-")}))
        let empty=try await peer.inventory(after:"",force:false)
        precondition(empty.reset && empty.added.isEmpty)
        let ticket=try await host.begin(sha:sha,index:true,size:payload.count)
        await host.cancel(first.id) // A late cancellation must not affect this new ticket.
        let racing=try await peer.begin(sha:sha,index:true,size:payload.count)
        for i in 0..<3 {
            let slice=payload[i*ticket.chunk..<min((i+1)*ticket.chunk,payload.count)]
            let count=try await host.append(ticket.id,part:i,encoded:slice.base64EncodedString())
            _=try await peer.append(racing.id,part:i,encoded:slice.base64EncodedString())
            precondition(count==slice.endIndex)
        }
        try await host.commit(ticket.id)
        let address=access.url.appendingPathComponent(ticket.name)
        let encrypted=try Data(contentsOf:address)
        try await peer.commit(racing.id)
        let kept=try Data(contentsOf:address)
        precondition(kept==encrypted)
        let repeatTicket=try await host.begin(sha:sha,index:true,size:payload.count)
        precondition(repeatTicket.id=="" && !ticket.name.contains(sha))
        do {
            _=try await host.begin(sha:sha,index:true,size:payload.count+1)
            fatalError("cached verification ignored the expected size")
        }catch VaultFailure.corrupt {}
        let list=try await peer.listing();precondition(list.count==1)
        let difference=try await peer.inventory(after:empty.cursor,force:true)
        precondition(!difference.reset && difference.added==list && difference.removed.isEmpty)
        let same=try await peer.inventory(after:difference.cursor,force:false)
        precondition(!same.reset && same.cursor==difference.cursor && same.added.isEmpty)
        let full=try await peer.inventory(after:empty.cursor,force:false)
        precondition(full.reset && full.added==list)
        precondition(encrypted.count==payload.count+28*3 && encrypted.range(of:payload.prefix(100))==nil)
        func fetch()async throws->Data {
            let job=try await peer.openFile(list[0],index:true)
            var result=Data()
            for i in 0..<3 {
                let encoded=try await peer.read(job.id,part:i)
                result.append(Data(base64Encoded:encoded)!)
            }
            return result
        }
        let answer=try await fetch()
        precondition(answer==payload)
        let unit=ticket.chunk+28
        for damage in [Data(encrypted.dropLast(1)),Data(encrypted.prefix(unit*2)),
                       Data(encrypted[unit..<2*unit])+encrypted.prefix(unit)+encrypted.suffix(from:2*unit)] {
            try damage.write(to:address,options:.atomic)
            do {_=try await fetch();fatalError("accepted changed ciphertext")}catch VaultFailure.corrupt {}
        }
        try fm.removeItem(at:address)
        let elsewhere=place.appendingPathComponent("external")
        try encrypted.write(to:elsewhere)
        try fm.createSymbolicLink(at:address,withDestinationURL:elsewhere)
        do {_=try await fetch();fatalError("accepted link")}catch VaultFailure.changed {}
        try fm.removeItem(at:address)
        try encrypted.write(to:address)
        let pending=try await peer.openFile(list[0],index:true)
        _=try await peer.read(pending.id,part:0)
        _=try await peer.read(pending.id,part:1)
        let initialMarker=access.url.appendingPathComponent(VaultStore.marker)
        try Data("changed marker".utf8).write(to:initialMarker,options:.atomic)
        do {_=try await peer.read(pending.id,part:2);fatalError("continued after a marker change")}catch is VaultFailure {}
        do {_=try await host.listing();fatalError("changed folder")}catch is VaultFailure {}
        print("Offline native sync: independent unlock, ordered blocks, no duplicate upload, tamper and link rejection")
    }
}
