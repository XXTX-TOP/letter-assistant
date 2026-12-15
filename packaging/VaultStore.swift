import Foundation
import CryptoKit
import CommonCrypto
import Security
#if !MAC_APP_STORE
import LocalAuthentication
#endif
import Darwin

// Access to this directory is exclusively granted by NSOpenPanel. The web
// process supplies digests, never paths. No unencrypted stage enters Drive.
enum VaultFailure:Error {
    case missing, waiting, changed, corrupt, invalid, password, conflict, unavailable
    var message:String {
        switch self {
        case .missing: return "找不到已选择的目录。请检查卷、同步状态或重新连接。"
        case .waiting: return "部分文件仍在下载或尚未到达，稍后会继续。"
        case .changed: return "目录已移动、替换或出现其他密钥。已暂停写入，请重新连接。"
        case .corrupt: return "无法验证同步文件。保留了本机记录，请核对备份或云端版本。"
        case .invalid: return "同步文件格式或分块顺序有误。"
        case .password: return "口令与这个同步目录不符，或密钥文件已被改动。"
        case .conflict: return "目录中存在未识别的版本或冲突文件，请用访达核对后再试。"
        case .unavailable: return "未能打开自动同步。请使用备份与同步重新连接。"
        }
    }
}

private extension Data {
    var vaultHex:String {
        let digits=Array("0123456789abcdef".utf8)
        var out=[UInt8]()
        out.reserveCapacity(count*2)
        for byte in self {out.append(digits[Int(byte>>4)]);out.append(digits[Int(byte&15)])}
        return String(decoding:out,as:UTF8.self)
    }
}
private func fingerprint(_ url:URL,folder:Bool=false)throws->String {
    var info=stat()
    guard lstat(url.path,&info)==0 else {
        if errno==ENOENT {throw VaultFailure.missing}
        throw VaultFailure.unavailable
    }
    guard info.st_mode & S_IFMT == (folder ? S_IFDIR:S_IFREG),folder || info.st_nlink==1 else {throw VaultFailure.changed}
    let identity="\(info.st_dev)-\(info.st_ino)"
    return folder ? identity:"\(identity)-\(info.st_size)-\(info.st_mtimespec.tv_sec)-\(info.st_mtimespec.tv_nsec)"
}

private enum SyncKey {
    #if !MAC_APP_STORE
    static let service=Bundle.main.bundleIdentifier=="com.xxtx.letter-assistant.preview"
        ? "com.xxtx.letter-assistant.preview.drive.v1" : "com.xxtx.letter-assistant.drive.v1"
    #endif
    static func code(_ key:SymmetricKey,_ tag:String)->Data {
        Data(HMAC<SHA256>.authenticationCode(for:Data(tag.utf8),using:key))
    }
    static func derive(_ password:String,salt:Data)throws->SymmetricKey {
        var secret=Data(password.precomposedStringWithCanonicalMapping.utf8)
        defer {secret.resetBytes(in:0..<secret.count)}
        var material=Data(count:32)
        defer {material.resetBytes(in:0..<32)}
        let result=material.withUnsafeMutableBytes { bytes in
            salt.withUnsafeBytes { raw in
                secret.withUnsafeBytes { pass in
                    CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2),
                        pass.bindMemory(to:Int8.self).baseAddress,pass.count,
                        raw.bindMemory(to:UInt8.self).baseAddress,raw.count,
                        CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256),600_000,
                        bytes.bindMemory(to:UInt8.self).baseAddress,32)
                }
            }
        }
        guard result==kCCSuccess else {throw VaultFailure.unavailable}
        return SymmetricKey(data:material)
    }
    #if !MAC_APP_STORE
    static func query(_ account:String)->[String:Any] {
        [kSecClass as String:kSecClassGenericPassword,kSecAttrAccount as String:account,
         kSecAttrService as String:service,kSecAttrSynchronizable as String:false]
    }
    static func save(_ key:SymmetricKey,for account:String)->Bool {
        let q=query(account)
        var data=key.withUnsafeBytes {Data($0)}
        defer {data.resetBytes(in:0..<32)}
        var attributes=q
        attributes[kSecValueData as String]=data
        attributes[kSecAttrLabel as String]="工作联系函助手 · 同步目录"
        let result=SecItemAdd(attributes as CFDictionary,nil)
        if result==errSecDuplicateItem {
            return SecItemUpdate(q as CFDictionary,[kSecValueData as String:data] as CFDictionary)==errSecSuccess
        }
        return result==errSecSuccess
    }
    static func load(_ account:String)throws->SymmetricKey {
        var q=query(account)
        q[kSecMatchLimit as String]=kSecMatchLimitOne
        q[kSecReturnData as String]=true
        let context=LAContext();context.interactionNotAllowed=true
        q[kSecUseAuthenticationContext as String]=context
        var item:CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary,&item)==errSecSuccess,
              var data=item as? Data,data.count==32 else {throw VaultFailure.unavailable}
        defer {data.resetBytes(in:0..<32)}
        return SymmetricKey(data:data)
    }
    static func forget(_ account:String)->Bool {
        let result=SecItemDelete(query(account) as CFDictionary)
        return result==errSecSuccess || result==errSecItemNotFound
    }
    #endif
}

// Each encrypted file is immutable and contains ordered authenticated blocks.
// Bind the full length, opaque filename and ordinal to every block. Swapping
// records, reordering or truncating even at a block boundary fails verification.
private final class VaultTransfer {
    let id=UUID().uuidString, writing:Bool, size:Int, name:String, url:URL, temporary:URL?, file:FileHandle
    let key:SymmetricKey,cipher:SymmetricKey
    var progress=0,index=0,hash=SHA256()
    static let chunk=384*1024, overhead=28
    init(url:URL,write:Int?,key:SymmetricKey)throws {
        self.url=url;name=url.lastPathComponent;self.key=key;writing=write != nil
        cipher=HKDF<SHA256>.deriveKey(inputKeyMaterial:key,salt:Data("letter/drive/1".utf8),info:Data(url.lastPathComponent.utf8),outputByteCount:32)
        if let write=write {
            let part=url.deletingLastPathComponent().appendingPathComponent(".pending-"+id)
            let fd=open(part.path,O_CREAT|O_EXCL|O_WRONLY|O_NOFOLLOW|O_CLOEXEC,0o600)
            guard fd>=0 else {throw VaultFailure.unavailable}
            file=FileHandle(fileDescriptor:fd,closeOnDealloc:true);temporary=part;size=write
        }else{
            _=try fingerprint(url)
            let fd=open(url.path,O_RDONLY|O_NOFOLLOW|O_CLOEXEC)
            guard fd>=0 else {throw VaultFailure.waiting}
            var info=stat()
            guard fstat(fd,&info)==0,info.st_mode&S_IFMT==S_IFREG,info.st_nlink==1,
                  info.st_size>0,info.st_size<=320*1024*1024 else {
                close(fd);throw VaultFailure.corrupt
            }
            let raw=Int(info.st_size),unit=Self.chunk+Self.overhead
            let n=(raw+unit-1)/unit
            size=raw-n*Self.overhead
            guard size>(n-1)*Self.chunk else {close(fd);throw VaultFailure.corrupt}
            file=FileHandle(fileDescriptor:fd,closeOnDealloc:true);temporary=nil
        }
    }
    deinit {
        try? file.close()
        if let part=temporary {_=Darwin.unlink(part.path)}
    }
    static func name(_ sha:String,index:Bool,key:SymmetricKey)->String {
        let suffix=index ? ".lar":".lad"
        return SyncKey.code(key,"file/v1/"+sha+suffix).vaultHex+suffix
    }
    private var context:Data { Data("letter/v1/\(name)/\(size)/\(index)".utf8) }
    private var remaining:Int {min(size-progress,Self.chunk)}
    func append(_ encoded:String)throws {
        guard writing,remaining>0,encoded.utf8.count<=Self.chunk*4/3,
              let bytes=Data(base64Encoded:encoded),bytes.count==remaining else {throw VaultFailure.invalid}
        guard let sealed=try AES.GCM.seal(bytes,using:cipher,authenticating:context).combined else {throw VaultFailure.corrupt}
        try file.write(contentsOf:sealed)
        hash.update(data:bytes);progress+=bytes.count;index+=1
    }
    func read()throws->Data {
        let count=remaining+Self.overhead
        guard !writing,remaining>0,let bytes=try file.read(upToCount:count),bytes.count==count else {throw VaultFailure.corrupt}
        do {
            let content=try AES.GCM.open(AES.GCM.SealedBox(combined:bytes),using:cipher,authenticating:context)
            hash.update(data:content);progress+=content.count;index+=1
            return content
        } catch {throw VaultFailure.corrupt}
    }
    func check()throws {
        guard progress==size else {throw VaultFailure.invalid}
        let sha=Data(hash.finalize()).vaultHex
        guard name==Self.name(sha,index:name.hasSuffix(".lar"),key:key) else {throw VaultFailure.corrupt}
        if writing {try file.synchronize()}
        if !writing,try file.read(upToCount:1)?.isEmpty==false {throw VaultFailure.corrupt}
        try file.close()
    }
}

// All key derivation, file coordination, encryption and disk activity lives
// off the main actor. Only the file picker and unlock sheet use AppKit.
actor VaultStore {
    static let directory="工作联系函助手同步"
    static let marker="Library.lak"
    #if !MAC_APP_STORE
    static let preference="VaultBookmarkV1"
    private let prefs:UserDefaults
    #endif
    static let maxObject=300*1024*1024
    private static let magic=Data("LA-KEY01".utf8)
    private var location:URL?,key:SymmetricKey?,identity="",marker=Data()
    private var transfer:VaultTransfer?
    private var verified=[String:(mark:String,size:Int)]()
    private var markerIdentity=""
    private var folderStamp="",cursor="",lastNames=Set<String>()
    struct Inventory:Sendable {
        let cursor:String,reset:Bool,added:[String],removed:[String]
    }
    struct Target:Sendable {
        let folder:URL,existing:Bool
    }
    struct Access:Sendable {
        let url:URL,cloud:Bool,remembered:Bool,id:String
    }
    init(suite:String?=nil){
        #if !MAC_APP_STORE
        prefs=suite.flatMap(UserDefaults.init(suiteName:)) ?? .standard
        #endif
    }
    private static func coordinate<T>(_ path:URL,writing:Bool=false,action:@escaping (URL)throws->T)throws->T {
        let c=NSFileCoordinator(filePresenter:nil)
        var error:NSError?,result:Result<T,Error>?
        let perform:(URL)->Void={url in
            result=Result {
                guard url.standardizedFileURL==path.standardizedFileURL else {throw VaultFailure.changed}
                return try action(url)
            }
        }
        if writing {c.coordinate(writingItemAt:path,options:[],error:&error,byAccessor:perform)}
        else {c.coordinate(readingItemAt:path,options:.withoutChanges,error:&error,byAccessor:perform)}
        if let result=result {return try result.get()}
        throw error ?? NSError(domain:NSCocoaErrorDomain,code:NSFileReadUnknownError)
    }
    private static func available(_ url:URL)throws {
        let fm=FileManager.default
        if !fm.fileExists(atPath:url.path){
            let placeholder=url.deletingLastPathComponent().appendingPathComponent("."+url.lastPathComponent+".icloud")
            if fm.fileExists(atPath:placeholder.path) {
                #if !MAC_APP_STORE
                try? fm.startDownloadingUbiquitousItem(at:url)
                #endif
                throw VaultFailure.waiting
            }
            throw VaultFailure.missing
        }
        #if !MAC_APP_STORE
        if fm.isUbiquitousItem(at:url) {
            let values=try url.resourceValues(forKeys:[.ubiquitousItemDownloadingStatusKey,.ubiquitousItemHasUnresolvedConflictsKey])
            if values.ubiquitousItemHasUnresolvedConflicts==true {throw VaultFailure.conflict}
            if values.ubiquitousItemDownloadingStatus == .notDownloaded {
                try fm.startDownloadingUbiquitousItem(at:url)
                throw VaultFailure.waiting
            }
        }
        #endif
    }
    static func target(_ selected:URL)throws->Target {
        #if MAC_APP_STORE
        guard selected.isFileURL else {throw VaultFailure.invalid}
        #endif
        let url=selected.standardizedFileURL.resolvingSymlinksInPath()
        _=try fingerprint(url,folder:true)
        let folder=url.lastPathComponent==directory ? url:url.appendingPathComponent(directory,isDirectory:true)
        do {_=try fingerprint(folder,folder:true)}
        catch VaultFailure.missing {return Target(folder:folder,existing:false)}
        let marker=folder.appendingPathComponent(Self.marker)
        do {try available(marker);_=try fingerprint(marker)}
        catch VaultFailure.missing {
            guard try FileManager.default.contentsOfDirectory(atPath:folder.path).allSatisfy({$0==".DS_Store"}) else {throw VaultFailure.conflict}
            return Target(folder:folder,existing:false)
        }
        return Target(folder:folder,existing:true)
    }
    private static func readMarker(_ folder:URL)throws->Data {
        let url=folder.appendingPathComponent(self.marker)
        try available(url)
        return try coordinate(url){u in
            _=try fingerprint(u)
            let fd=open(u.path,O_RDONLY|O_NOFOLLOW|O_CLOEXEC)
            guard fd>=0 else {throw VaultFailure.unavailable}
            let handle=FileHandle(fileDescriptor:fd,closeOnDealloc:true);defer {try? handle.close()}
            guard let bytes=try handle.read(upToCount:57),bytes.count==56,bytes.prefix(8)==magic else {throw VaultFailure.corrupt}
            return bytes
        }
    }
    #if MAC_APP_STORE
    static func previouslyChosen(_ url:URL,expectedID:String)throws->Target {
        guard url.isFileURL,url.lastPathComponent==directory else {throw VaultFailure.changed}
        _=try fingerprint(url,folder:true)
        let existing=try target(url)
        guard existing.existing,
              Data(SHA256.hash(data:try readMarker(existing.folder))).vaultHex==expectedID
        else {throw VaultFailure.changed}
        return existing
    }
    #endif
    private func session(_ folder:URL,marker:Data,secret:SymmetricKey,save:Bool,auto:Bool=false)throws->Access {
        guard HMAC<SHA256>.isValidAuthenticationCode(marker.suffix(32),authenticating:Data("folder/v1".utf8),using:secret) else {throw VaultFailure.password}
        let id=Data(SHA256.hash(data:marker)).vaultHex
        let dir=try fingerprint(folder,folder:true)
        guard location==nil else {throw VaultFailure.invalid}
        #if MAC_APP_STORE
        // Keys live only for this connection. An optional bookmark in the
        // native panel layer authorizes the folder, never a sign-in.
        let cloud=false,persist=false
        #else
        let cloud=FileManager.default.isUbiquitousItem(at:folder)
        var persist=auto
        if !auto&&save,let bookmark=try? folder.bookmarkData(options:.minimalBookmark,includingResourceValuesForKeys:nil,relativeTo:nil),
           SyncKey.save(secret,for:id) {
            prefs.set(["id":id,"path":bookmark] as [String:Any],forKey:Self.preference);persist=true
        }
        #endif
        self.location=folder;key=secret;identity=dir;self.marker=marker;markerIdentity=""
        cursor="";folderStamp="";lastNames.removeAll()
        return Access(url:folder,cloud:cloud,remembered:persist,id:id)
    }
    func connect(_ target:Target,password:String,remember:Bool)throws->Access {
        guard location==nil,password.count>=10,password.utf8.count<=1024 else {throw VaultFailure.password}
        let folder=target.folder
        var file:Data,secret:SymmetricKey
        if target.existing {
            _=try fingerprint(folder,folder:true)
            file=try Self.readMarker(folder)
            secret=try SyncKey.derive(password,salt:file.subdata(in:8..<24))
        }else{
            let fm=FileManager.default
            if !fm.fileExists(atPath:folder.path){
                try fm.createDirectory(at:folder,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
            }
            _=try fingerprint(folder,folder:true)
            guard try fm.contentsOfDirectory(atPath:folder.path).allSatisfy({$0==".DS_Store"}) else {throw VaultFailure.conflict}
            var salt=Data(count:16)
            guard salt.withUnsafeMutableBytes({SecRandomCopyBytes(kSecRandomDefault,16,$0.baseAddress!)})==errSecSuccess else {throw VaultFailure.unavailable}
            secret=try SyncKey.derive(password,salt:salt)
            file=Self.magic+salt+SyncKey.code(secret,"folder/v1")
            try Self.coordinate(folder.appendingPathComponent(Self.marker),writing:true){u in
                try file.write(to:u,options:.withoutOverwriting)
            }
            guard try Self.readMarker(folder)==file else {throw VaultFailure.changed}
        }
        return try session(folder,marker:file,secret:secret,save:remember)
    }
    func resume()throws->Access? {
        #if MAC_APP_STORE
        return nil
        #else
        guard let saved=prefs.dictionary(forKey:Self.preference),let id=saved["id"] as? String,
              let bookmark=saved["path"] as? Data else {return nil}
        var stale=false
        let url=try URL(resolvingBookmarkData:bookmark,options:[.withoutUI,.withoutMounting],relativeTo:nil,bookmarkDataIsStale:&stale)
        guard !stale else {throw VaultFailure.changed}
        _=try fingerprint(url,folder:true)
        let file=try Self.readMarker(url)
        guard Data(SHA256.hash(data:file)).vaultHex==id else {throw VaultFailure.changed}
        return try session(url,marker:file,secret:SyncKey.load(id),save:false,auto:true)
        #endif
    }
    func forget()->Bool {
        transfer=nil;location=nil;key=nil;identity="";marker=Data();verified.removeAll()
        cursor="";folderStamp="";lastNames.removeAll()
        markerIdentity=""
        #if !MAC_APP_STORE
        let id=prefs.dictionary(forKey:Self.preference)?["id"] as? String
        prefs.removeObject(forKey:Self.preference)
        if let id=id {return SyncKey.forget(id)}
        #endif
        return true
    }

    private func current()throws->(URL,SymmetricKey) {
        guard let folder=location,let key=key,try fingerprint(folder,folder:true)==identity else {throw VaultFailure.changed}
        let mark=try fingerprint(folder.appendingPathComponent(Self.marker))
        if mark != markerIdentity {
            guard try Self.readMarker(folder)==marker else {throw VaultFailure.changed}
            markerIdentity=mark
        }
        return (folder,key)
    }
    private static func isDigest(_ text:String)->Bool {
        text.utf8.count==64 && text.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
    }
    func listing()throws->[String] {
        let (folder,_)=try current()
        let files=try Self.coordinate(folder){url in try FileManager.default.contentsOfDirectory(atPath:url.path)}
        var records=[String]()
        for var f in files {
            if f.hasPrefix(".") && f.hasSuffix(".icloud"){f=String(f.dropFirst().dropLast(7))}
            if f==Self.marker || f==".DS_Store" || f.hasPrefix(".pending-") {continue}
            guard (f.hasSuffix(".lar") || f.hasSuffix(".lad")),Self.isDigest(String(f.dropLast(4))) else {throw VaultFailure.conflict}
            if f.hasSuffix(".lar"){records.append(String(f.dropLast(4)))}
        }
        return records
    }
    // Folder dates are only a hint to avoid re-enumerating unchanged names.
    // A manual check or a filesystem event always requests a real listing.
    // Generation mismatch (including a reloaded editor) returns a full set.
    private func stamp(_ folder:URL)throws->String {
        var s=stat()
        guard lstat(folder.path,&s)==0,s.st_mode&S_IFMT==S_IFDIR else {throw VaultFailure.changed}
        return "\(s.st_mtimespec.tv_sec).\(s.st_mtimespec.tv_nsec).\(s.st_ctimespec.tv_sec).\(s.st_ctimespec.tv_nsec)"
    }
    func inventory(after previous:String,force:Bool)throws->Inventory {
        let (folder,_)=try current()
        let before=try stamp(folder)
        let reset=cursor.isEmpty || previous != cursor
        if !reset && !force && before==folderStamp {
            return Inventory(cursor:cursor,reset:false,added:[],removed:[])
        }
        let names=Set(try listing())
        let after=try stamp(folder)
        folderStamp=after==before ? after:""
        let added=reset ? Array(names):Array(names.subtracting(lastNames))
        let lost=reset ? []:Array(lastNames.subtracting(names))
        if reset || !added.isEmpty || !lost.isEmpty {cursor=UUID().uuidString}
        lastNames=names
        return Inventory(cursor:cursor,reset:reset,added:added,removed:lost)
    }
    // Return a count only if the system currently reports upload status.
    // This is not evidence of import, review or approval by another device.
    func uploadState(_ keys:[String])throws->Int {
        #if MAC_APP_STORE
        _=try current()
        return -1 // The selected folder's provider controls remote delivery.
        #else
        let (folder,_)=try current()
        guard keys.count<=1024,FileManager.default.isUbiquitousItem(at:folder) else {return -1}
        var remaining=0
        for name in keys {
            guard (name.hasSuffix(".lar") || name.hasSuffix(".lad")),Self.isDigest(String(name.dropLast(4))) else {throw VaultFailure.invalid}
            let file=folder.appendingPathComponent(name)
            let info=try file.resourceValues(forKeys:[.ubiquitousItemIsUploadedKey,.ubiquitousItemUploadingErrorKey])
            if info.ubiquitousItemUploadingError != nil {throw VaultFailure.unavailable}
            if info.ubiquitousItemIsUploaded != true {remaining+=1}
        }
        return remaining
        #endif
    }
    struct Ticket:Sendable {
        let id:String,name:String,size:Int
        var chunk:Int {VaultTransfer.chunk}
    }
    private func validated(_ path:URL,key:SymmetricKey,size:Int)throws {
        let mark=try fingerprint(path)
        if let previous=verified[path.lastPathComponent],previous.mark==mark {
            guard previous.size==size else {throw VaultFailure.corrupt}
            return
        }
        try Self.coordinate(path){url in
            let check=try VaultTransfer(url:url,write:nil,key:key)
            guard check.size==size else {throw VaultFailure.corrupt}
            while check.progress<check.size {_=try check.read()}
            try check.check()
        }
        guard try fingerprint(path)==mark else {throw VaultFailure.changed}
        verified[path.lastPathComponent]=(mark,size)
    }
    func begin(sha:String,index:Bool,size:Int)throws->Ticket {
        guard transfer==nil,Self.isDigest(sha),size>0,size<=(index ? 17*1024*1024:Self.maxObject)
            else {throw VaultFailure.invalid}
        let (folder,key)=try current()
        let name=VaultTransfer.name(sha,index:index,key:key)
        let path=folder.appendingPathComponent(name)
        do {
            try Self.available(path)
            try validated(path,key:key,size:size)
            return Ticket(id:"",name:name,size:size)
        }catch VaultFailure.missing {
            let file=try VaultTransfer(url:path,write:size,key:key)
            transfer=file
            return Ticket(id:file.id,name:name,size:size)
        }
    }
    func append(_ id:String,part:Int,encoded:String)throws->Int {
        guard let file=transfer,file.writing,file.id==id,file.index==part else {throw VaultFailure.invalid}
        do {
            try file.append(encoded)
            return file.progress
        }catch {transfer=nil;throw error}
    }
    func commit(_ id:String)throws {
        guard let file=transfer,file.writing,file.id==id,let part=file.temporary else {throw VaultFailure.invalid}
        defer {transfer=nil}
        let (folder,key)=try current()
        guard file.url.deletingLastPathComponent().standardizedFileURL==folder.standardizedFileURL else {throw VaultFailure.changed}
        try file.check()
        let before=try fingerprint(part)
        try Self.coordinate(file.url,writing:true){url in
            // Publish only finished ciphertext. An identical simultaneous
            // writer is allowed, but never replace an existing object.
            if renamex_np(part.path,url.path,UInt32(RENAME_EXCL)) != 0 && errno != EEXIST {
                throw VaultFailure.unavailable
            }
        }
        if try fingerprint(file.url)==before {verified[file.name]=(before,file.size)}
        else {try validated(file.url,key:key,size:file.size)}
    }
    func openFile(_ token:String,index:Bool)throws->Ticket {
        guard transfer==nil,Self.isDigest(token) else {throw VaultFailure.invalid}
        let (folder,key)=try current()
        let name=index ? token+".lar":VaultTransfer.name(token,index:false,key:key)
        let path=folder.appendingPathComponent(name)
        do {try Self.available(path)}catch VaultFailure.missing {throw VaultFailure.waiting}
        let file=try Self.coordinate(path){url in try VaultTransfer(url:url,write:nil,key:key)}
        guard file.size<=(index ? 17*1024*1024:Self.maxObject) else {throw VaultFailure.invalid}
        transfer=file
        return Ticket(id:file.id,name:name,size:file.size)
    }
    func read(_ id:String,part:Int)throws->String {
        guard let file=transfer,!file.writing,file.id==id,file.index==part else {throw VaultFailure.invalid}
        do {
            let data=try file.read()
            if file.progress==file.size {
                try file.check()
                _=try current()
                transfer=nil
            }
            return data.base64EncodedString()
        }catch {transfer=nil;throw error}
    }
    func cancel(_ id:String?=nil){
        if id==nil || transfer?.id==id {transfer=nil}
    }
}
