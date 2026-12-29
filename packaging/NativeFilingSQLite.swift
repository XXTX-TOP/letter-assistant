import Foundation
import CoreFoundation
import WebKit
import SQLite3

enum FilingSQLiteFailure:Error {case invalid,unavailable,stale}
struct FilingSQLiteRow:Sendable {
    let id:String,title:String,number:String,project:String,recipient:String,issuer:String,date:String
    var values:[String]{[id,title,number,project,recipient,issuer,date]}
    static let limits=[32,600,280,200,500,500,20]
    static let keys=["id","title","number","project","recipient","issuer","date"]
    var valid:Bool {
        id.utf8.count==32 && id.utf8.allSatisfy{($0>=48 && $0<=57)||($0>=97 && $0<=102)} &&
        zip(values,Self.limits).allSatisfy{$0.0.utf16.count<=$0.1 && !$0.0.contains("\u{0}")}
    }
    static func parse(_ value:Any)throws->Self {
        guard let obj=value as? [String:Any],Set(obj.keys)==Set(keys),
              let id=obj["id"] as? String,let title=obj["title"] as? String,
              let number=obj["number"] as? String,let project=obj["project"] as? String,
              let recipient=obj["recipient"] as? String,let issuer=obj["issuer"] as? String,
              let date=obj["date"] as? String else {throw FilingSQLiteFailure.invalid}
        let row=Self(id:id,title:title,number:number,project:project,recipient:recipient,issuer:issuer,date:date)
        guard row.valid else {throw FilingSQLiteFailure.invalid};return row
    }
}
enum FilingSQLiteMode:String,Sendable {case metadata,number}
enum FilingSQLiteRequest:Sendable {
    case clear, replace(String,[FilingSQLiteRow]), search(String,String,FilingSQLiteMode)
    static func generation(_ value:String)->Bool {
        value.utf8.count==36 && UUID(uuidString:value)?.uuidString.lowercased()==value
    }
    static func rowsValid(_ rows:[FilingSQLiteRow])->Bool {
        guard rows.count<=10_000 else{return false}
        var bytes=0
        for row in rows {
            guard row.valid else{return false}
            for field in row.values {bytes+=field.utf8.count;guard bytes<=4*1024*1024 else{return false}}
        }
        return true
    }
    static func parse(_ value:Any)throws->Self {
        guard let d=value as? [String:Any],let v=d["version"] as? NSNumber,
              CFGetTypeID(v) != CFBooleanGetTypeID(),v.doubleValue==1,
              let op=d["op"] as? String else{throw FilingSQLiteFailure.invalid}
        switch op {
        case "clear":
            guard Set(d.keys)==Set(["version","op"]) else{throw FilingSQLiteFailure.invalid};return .clear
        case "replace":
            guard Set(d.keys)==Set(["version","op","generation","rows"]),
                  let g=d["generation"] as? String,generation(g),let raw=d["rows"] as? [Any],raw.count<=10_000 else{throw FilingSQLiteFailure.invalid}
            let rows=try raw.map(FilingSQLiteRow.parse)
            guard rowsValid(rows) else{throw FilingSQLiteFailure.invalid};return .replace(g,rows)
        case "search":
            guard Set(d.keys)==Set(["version","op","generation","query","mode"]),
                  let g=d["generation"] as? String,generation(g),let q=d["query"] as? String,
                  q.utf16.count<=600,!q.contains("\u{0}"),let raw=d["mode"] as? String,
                  let mode=FilingSQLiteMode(rawValue:raw) else{throw FilingSQLiteFailure.invalid}
            return .search(g,q,mode)
        default:throw FilingSQLiteFailure.invalid
        }
    }
}
enum FilingSQLiteAnswer:Sendable {
    case cleared,replaced(String),found(String,[String])
    var json:[String:Any] {
        switch self {
        case .cleared:return ["version":1]
        case .replaced(let g):return ["version":1,"generation":g]
        case .found(let g,let ids):return ["version":1,"generation":g,"ids":ids]
        }
    }
}
// All calls are on the sole private serial queue (or a sequential synthetic test).
// No file URLs, database paths, filesystem scan, user data migration, network or logging.
final class FilingSQLiteIndex:@unchecked Sendable {
    private var database:OpaquePointer?
    private let transient=unsafeBitCast(-1,to:sqlite3_destructor_type.self)
    deinit{if let database{sqlite3_close_v2(database)}}
    private func require(_ ok:Bool)throws {if !ok{throw FilingSQLiteFailure.unavailable}}
    private func exec(_ db:OpaquePointer,_ sql:String)throws {
        try require(sqlite3_exec(db,sql,nil,nil,nil)==SQLITE_OK)
    }
    private func prepare(_ db:OpaquePointer,_ sql:String)throws->OpaquePointer {
        var stmt:OpaquePointer?
        let status=sqlite3_prepare_v2(db,sql,-1,&stmt,nil)
        guard status==SQLITE_OK,let stmt else {if let stmt{sqlite3_finalize(stmt)};throw FilingSQLiteFailure.unavailable}
        return stmt
    }
    private func bind(_ stmt:OpaquePointer,_ i:Int32,_ text:String)throws {
        try require(text.withCString{sqlite3_bind_text(stmt,i,$0,-1,transient)}==SQLITE_OK)
    }
    private func schemaVersion(_ db:OpaquePointer)throws->Int32 {
        let stmt=try prepare(db,"PRAGMA user_version");defer{sqlite3_finalize(stmt)}
        try require(sqlite3_step(stmt)==SQLITE_ROW);return sqlite3_column_int(stmt,0)
    }
    private func open()throws->OpaquePointer {
        if let db=database{let version=try schemaVersion(db);try require(version==1);return db}
        var handle:OpaquePointer?
        let rc=sqlite3_open_v2(":memory:",&handle,SQLITE_OPEN_READWRITE|SQLITE_OPEN_CREATE|SQLITE_OPEN_PRIVATECACHE,nil)
        guard rc==SQLITE_OK,let db=handle else{if let handle{sqlite3_close_v2(handle)};throw FilingSQLiteFailure.unavailable}
        do {
            let initial=try schemaVersion(db);try require(initial==0)
            try exec(db,"PRAGMA temp_store=MEMORY; PRAGMA journal_mode=MEMORY; CREATE TABLE idx(id TEXT PRIMARY KEY NOT NULL,title TEXT NOT NULL,number TEXT NOT NULL,project TEXT NOT NULL,recipient TEXT NOT NULL,issuer TEXT NOT NULL,date TEXT NOT NULL); CREATE TABLE meta(generation TEXT NOT NULL); PRAGMA user_version=1;")
            let created=try schemaVersion(db);try require(created==1);database=db;return db
        }catch{sqlite3_close_v2(db);throw error}
    }
    private func replace(_ g:String,_ rows:[FilingSQLiteRow])throws {
        guard FilingSQLiteRequest.generation(g),FilingSQLiteRequest.rowsValid(rows) else{throw FilingSQLiteFailure.invalid}
        let db=try open();try exec(db,"BEGIN IMMEDIATE")
        var committed=false;defer{if !committed{try? exec(db,"ROLLBACK")}}
        try exec(db,"DELETE FROM idx; DELETE FROM meta")
        let insert=try prepare(db,"INSERT INTO idx(id,title,number,project,recipient,issuer,date) VALUES(?,?,?,?,?,?,?)")
        defer{sqlite3_finalize(insert)}
        for row in rows {
            try require(sqlite3_reset(insert)==SQLITE_OK);try require(sqlite3_clear_bindings(insert)==SQLITE_OK)
            for (i,field) in row.values.enumerated(){try bind(insert,Int32(i+1),field)}
            try require(sqlite3_step(insert)==SQLITE_DONE)
        }
        let meta=try prepare(db,"INSERT INTO meta(generation) VALUES(?)");defer{sqlite3_finalize(meta)}
        try bind(meta,1,g);try require(sqlite3_step(meta)==SQLITE_DONE)
        try exec(db,"COMMIT");committed=true
    }
    private func search(_ g:String,_ q:String,_ mode:FilingSQLiteMode)throws->[String] {
        guard FilingSQLiteRequest.generation(g),q.utf16.count<=600,!q.contains("\u{0}"),let db=database else{throw FilingSQLiteFailure.stale}
        let version=try schemaVersion(db);try require(version==1)
        let meta=try prepare(db,"SELECT generation FROM meta");defer{sqlite3_finalize(meta)}
        guard sqlite3_step(meta)==SQLITE_ROW,let value=sqlite3_column_text(meta,0),String(cString:value)==g,
              sqlite3_step(meta)==SQLITE_DONE else{throw FilingSQLiteFailure.stale}
        if mode == .number && q.isEmpty{return []}
        let sql:String
        if mode == .number {
            sql="SELECT id FROM idx WHERE number=? ORDER BY id"
        } else if q.isEmpty {
            // Every non-null title matches. Read the ordered primary keys only.
            sql="SELECT id FROM idx ORDER BY id"
        } else {
            sql="SELECT id FROM idx WHERE instr(title,?)>0 OR instr(number,?)>0 OR instr(project,?)>0 OR instr(recipient,?)>0 OR instr(issuer,?)>0 OR instr(date,?)>0 ORDER BY id"
        }
        let stmt=try prepare(db,sql);defer{sqlite3_finalize(stmt)}
        for i in 0..<sqlite3_bind_parameter_count(stmt){try bind(stmt,i+1,q)}
        var result=[String]()
        while true {
            let status=sqlite3_step(stmt);if status==SQLITE_DONE{return result}
            guard status==SQLITE_ROW,result.count<10_000,let raw=sqlite3_column_text(stmt,0) else{throw FilingSQLiteFailure.unavailable}
            result.append(String(cString:raw))
        }
    }
    #if LETTER_TEST_FIXTURES
    func fixtureUnknownSchema() throws {let db=try open();try exec(db,"PRAGMA user_version=2")}
    #endif
    func apply(_ request:FilingSQLiteRequest)throws->FilingSQLiteAnswer {
        switch request {
        case .clear:if let database{try require(sqlite3_close_v2(database)==SQLITE_OK);self.database=nil};return .cleared
        case .replace(let g,let rows):try replace(g,rows);return .replaced(g)
        case .search(let g,let q,let mode):return .found(g,try search(g,q,mode))
        }
    }
}
// Owned only by the main actor. The serialized worker's queued old requests may
// finish, but their replies are stale immediately when stop is called. A single
// clear barrier runs after every already-admitted request, before new admission.
// No pending reset: callbacks already in flight each release their own count.
struct FilingSQLiteAdmission {
    private(set) var epoch:UInt64=0,pending=0
    private(set) var clearing=false,stopping=false,usable=true
    mutating func admit(clear:Bool)->UInt64? {
        guard usable,!stopping,!clearing,(clear || pending<4) else{return nil}
        if clear{clearing=true};pending+=1;return epoch
    }
    mutating func finish(_ ticket:UInt64,clear:Bool,success:Bool)->Bool {
        guard pending>0 else{return false};pending-=1
        guard ticket==epoch,!stopping,usable else{return false}
        if clear{clearing=false;if !success{usable=false}}
        return true
    }
    mutating func beginStop()->Bool {
        epoch &+= 1;clearing=true
        guard !stopping else{return false};stopping=true;return true
    }
    mutating func finishStop(success:Bool){
        stopping=false;clearing=false;usable=usable && success
    }
}
@MainActor final class NativeFilingSQLite:NSObject,WKScriptMessageHandlerWithReply {
    private let page:URL,store=FilingSQLiteIndex()
    private let worker=DispatchQueue(label:"letter.metadata.sqlite",qos:.userInitiated)
    private var admission=FilingSQLiteAdmission()
    init(_ page:URL){self.page=page.resolvingSymlinksInPath()}
    func stop(){
        guard admission.beginStop() else{return};let engine=store
        worker.async{[weak self] in
            let cleared=(try? engine.apply(.clear)) != nil
            DispatchQueue.main.async{self?.admission.finishStop(success:cleared)}
        }
    }
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,replyHandler:@escaping (Any?,String?)->Void){
        guard message.frameInfo.isMainFrame,let web=message.webView,
              web.url?.resolvingSymlinksInPath()==page,message.frameInfo.request.url?.resolvingSymlinksInPath()==page
              else{replyHandler(nil,"SQLite metadata unavailable");return}
        guard let req=try? FilingSQLiteRequest.parse(message.body) else {replyHandler(nil,"SQLite metadata unavailable");return}
        let isClear:Bool
        if case .clear = req{isClear=true}else{isClear=false}
        guard let ticket=admission.admit(clear:isClear) else{replyHandler(nil,"SQLite metadata unavailable");return}
        let engine=store
        worker.async{[weak self] in
            let result=try? engine.apply(req)
            DispatchQueue.main.async{
                guard let self,self.admission.finish(ticket,clear:isClear,success:result != nil) else{
                    replyHandler(nil,"SQLite metadata unavailable");return
                }
                if let result{replyHandler(result.json,nil)}else{replyHandler(nil,"SQLite metadata unavailable")}
            }
        }
    }
}
