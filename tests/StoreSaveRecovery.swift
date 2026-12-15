#if MAC_APP_STORE && STORE_SAVE_RECOVERY_TEST
import CryptoKit
import Foundation

// Never instantiate windows, panels, web views, or the user's installed app.
// The caller creates and removes a new private fixture tree for each run.
@main
private struct StoreSaveRecovery {
    struct Check:Error {let reason:String}
    static func require(_ valid:Bool,_ reason:String)throws {
        guard valid else {throw Check(reason:reason)}
    }
    static func verify(_ file:URL,_ original:Data,_ label:String)throws {
        try require(try Data(contentsOf:file)==original,label)
    }
    static func fingerprint(_ body:Data)->String {
        SHA256.hash(data:body).map {String(format:"%02x",$0)}.joined()
    }
    static func exercise(_ base:URL) async throws {
        let fm=FileManager.default
        guard geteuid() != 0,base.lastPathComponent.hasPrefix("StoreSave-"),
              base.isFileURL,base.path==base.resolvingSymlinksInPath().path else {
            throw Check(reason:"requires an unprivileged temporary folder")
        }
        let selected=base.appendingPathComponent("Selected",isDirectory:true)
        let local=base.appendingPathComponent("Local",isDirectory:true)
        let moved=base.appendingPathComponent("Moved",isDirectory:true)
        try fm.createDirectory(at:selected,withIntermediateDirectories:false)
        try fm.createDirectory(at:local,withIntermediateDirectories:false)
        let writer=NativeWriter()
        let original=Data("original, must not change".utf8)
        for name in ["示例.草稿.json","示例.docx"] {
            let source=base.appendingPathComponent(name)
            let data=try Data(contentsOf:source)
            let target=selected.appendingPathComponent(name)
            let retry=local.appendingPathComponent(name)
            try original.write(to:target,options:.withoutOverwriting)
            let before=try NativeWriter.identity(target)
            let id=try await writer.begin(target,count:data.count)
            let n=try await writer.append(id,index:0,encoded:data.base64EncodedString())
            try require(n==data.count,"partial write not confirmed")
            // Revoke only the POSIX write bit of our own synthetic folder.
            // This is a real failed filesystem operation, not macOS TCC.
            try require(chmod(selected.path,0o500)==0,"read-only fixture")
            do {
                defer {_=chmod(selected.path,0o700)}
                do {
                    _=try await writer.commit(id)
                    throw Check(reason:"saved after folder became read-only")
                } catch NativeWriter.Failure.io {}
            }
            try verify(target,original,"original after write denial")
            try require(try NativeWriter.identity(target)==before,"original metadata changed")
            try verify(source,data,"local source after write denial")
            // A user retry chooses a new local file. A late cancel and late
            // data from the failed operation must not affect this save.
            let next=try await writer.begin(retry,count:data.count)
            await writer.cancel(id)
            do {
                _=try await writer.append(id,index:0,bytes:data)
                throw Check(reason:"expired transfer accepted")
            } catch NativeWriter.Failure.invalid {}
            _=try await writer.append(next,index:0,bytes:data)
            let written=try await writer.commit(next)
            try require(written==fingerprint(data),"retry hash mismatch")
            try verify(retry,data,"retry bytes changed")
            try verify(target,original,"initial file changed after retry")
            print("LA02 verified write denial, late transfer rejection and local copy",name,data.count)
        }

        // A vacant filename alone does not identify the selected directory.
        let absent=selected.appendingPathComponent("尚未生成.docx")
        let replacement=Data("never publish under a different folder".utf8)
        let before=try NativeWriter.identity(absent)
        let id=try await writer.begin(absent,count:replacement.count)
        _=try await writer.append(id,index:0,bytes:replacement)
        try fm.moveItem(at:selected,to:moved)
        try fm.createDirectory(at:selected,withIntermediateDirectories:false)
        do {
            _=try await writer.commit(id)
            throw Check(reason:"new output entered a same-name replacement folder")
        } catch NativeWriter.Failure.changed {}
        try require(try fm.contentsOfDirectory(atPath:selected.path).isEmpty,"replacement folder modified")
        try require(!fm.fileExists(atPath:moved.appendingPathComponent(absent.lastPathComponent).path),
                    "unexpected output in moved folder")
        do {
            _=try await writer.save(absent,bytes:replacement,expecting:before)
            throw Check(reason:"pre-render destination fingerprint ignored")
        } catch NativeWriter.Failure.changed {}
        try require(try fm.contentsOfDirectory(atPath:selected.path).isEmpty,"delayed write entered replacement")
        print("LA02 verified same-name directory substitution before commit and while rendering")

        let retained=local.appendingPathComponent("保留.docx")
        try original.write(to:retained,options:.withoutOverwriting)
        let link=selected.appendingPathComponent("链接.docx")
        try fm.createSymbolicLink(at:link,withDestinationURL:retained)
        do {
            _=try await writer.begin(link,count:replacement.count)
            throw Check(reason:"file alias accepted")
        } catch NativeWriter.Failure.invalid {}
        try verify(retained,original,"link target changed")
        let changed=try await writer.begin(retained,count:replacement.count)
        _=try await writer.append(changed,index:0,bytes:replacement)
        let edited=Data("edited while exporting".utf8)
        try edited.write(to:retained,options:.atomic)
        do {
            _=try await writer.commit(changed)
            throw Check(reason:"external edit overwritten")
        } catch NativeWriter.Failure.changed {}
        try verify(retained,edited,"external edit lost")
        let fresh=try NativeWriter.identity(retained)
        let sha=try await writer.save(retained,bytes:original,expecting:fresh)
        try require(sha==fingerprint(original),"confirmed replacement failed")
        try verify(retained,original,"confirmed save")
        print("LA02 verified alias, concurrent edit, explicit reselect and ordinary overwrite")

        // A file-only workflow must not require a directory listing.
        let narrow=base.appendingPathComponent("NonEnumerable",isDirectory:true)
        try fm.createDirectory(at:narrow,withIntermediateDirectories:false)
        let target=narrow.appendingPathComponent("另存.草稿.json")
        try require(chmod(narrow.path,0o300)==0,"non-enumerable fixture")
        do {
            defer {_=chmod(narrow.path,0o700)}
            try require((try? fm.contentsOfDirectory(atPath:narrow.path))==nil,"directory unexpectedly readable")
            _=try await writer.save(target,bytes:original,expecting:NativeWriter.identity(target))
            try verify(target,original,"search-only save")
        }
        print("LA02 verified saving without permission to list sibling files")
    }

    static func main() async {
        do {
            guard CommandLine.arguments.count==2 else {throw Check(reason:"fixture location required")}
            try await exercise(URL(fileURLWithPath:CommandLine.arguments[1],isDirectory:true).resolvingSymlinksInPath())
        } catch {
            if let e=error as? Check {print("LA02 FAIL",e.reason)}
            else {print("LA02 FAIL",(error as NSError).domain,(error as NSError).code)}
            exit(1)
        }
    }
}
#endif
