import Foundation
@main struct NativeFilingSQLiteTest {
 static let a="01234567-89ab-cdef-0123-456789abcdef",b="01234567-89ab-cdef-0123-456789abcdee"
 static func id(_ n:Int)->String {String(repeating:"0",count:30)+String(format:"%02x",n)}
 static func row(_ n:Int,_ title:String,_ number:String,_ project:String)->FilingSQLiteRow{
  FilingSQLiteRow(id:id(n),title:title,number:number,project:project,recipient:"虚构接收单位",issuer:"虚构发文单位",date:"2026-12-25")
 }
 static func expect(_ db:FilingSQLiteIndex,_ g:String,_ q:String,_ m:FilingSQLiteMode,_ expected:[String])throws{
  let reply=try db.apply(.search(g,q,m));guard case .found(let generation,let ids)=reply else{fatalError("wrong reply")};precondition(generation==g && ids==expected)
 }
 static func rejects(_ block:()throws->Void){var rejected=false;do{try block()}catch{rejected=true};precondition(rejected)}
 static func main()throws {
  // Gate fixture uses the exact production state machine. The worker's FIFO
  // order can contain four old ordinary operations and one explicit clear.
  var gate=FilingSQLiteAdmission()
  let tickets=(0..<4).map{_ in gate.admit(clear:false)!}
  precondition(gate.admit(clear:false)==nil)
  let oldClear=gate.admit(clear:true)!
  precondition(gate.pending==5 && gate.admit(clear:true)==nil)
  precondition(gate.beginStop() && gate.stopping)
  precondition(!gate.beginStop() && gate.admit(clear:false)==nil)
  for ticket in tickets{precondition(!gate.finish(ticket,clear:false,success:true))}
  precondition(!gate.finish(oldClear,clear:true,success:true))
  precondition(gate.pending==0 && gate.clearing && gate.admit(clear:false)==nil)
  gate.finishStop(success:true)
  let newTicket=gate.admit(clear:false)!
  precondition(newTicket != oldClear && gate.finish(newTicket,clear:false,success:true) && gate.pending==0)
  precondition(gate.beginStop());gate.finishStop(success:false)
  precondition(!gate.usable && gate.admit(clear:true)==nil && gate.admit(clear:false)==nil)
  // A later successful cleanup does not silently recover a failed session.
  precondition(gate.beginStop());gate.finishStop(success:true)
  precondition(!gate.usable && gate.admit(clear:false)==nil)
  var clearGate=FilingSQLiteAdmission()
  let clearTicket=clearGate.admit(clear:true)!
  precondition(clearGate.finish(clearTicket,clear:true,success:false) && !clearGate.usable)
  precondition(clearGate.admit(clear:false)==nil && clearGate.pending==0)
  let db=FilingSQLiteIndex(),r=[row(1,"公变协调函","026","虚构甲"),row(2,"公变协调函修订","026","虚构甲"),row(3,"工程排班计划","计划-1225","虚构甲"),row(4,"公变协调函","026","虚构乙"),row(5,"文字%_及引号'","甲号","虚构乙"),row(6,"另函","bfwy-hn〔2026〕026号","虚构乙")]
  _=try db.apply(.replace(a,r))
  try expect(db,a,"公",.metadata,[id(1),id(2),id(4)])
  try expect(db,a,"公变",.metadata,[id(1),id(2),id(4)])
  try expect(db,a,"排班",.metadata,[id(3)])
  try expect(db,a,"026",.number,[id(1),id(2),id(4)])
  try expect(db,a,"026",.metadata,r.map(\.id))
  try expect(db,a,"bfwy-hn〔2026〕026号",.number,[id(6)])
  try expect(db,a,"",.number,[]);try expect(db,a,"",.metadata,r.map(\.id))
  try expect(db,a,"%_",.metadata,[id(5)]);try expect(db,a,"'",.metadata,[id(5)])
  try expect(db,a,"' OR 1=1 --",.metadata,[])
  try expect(db,a,"5-901",.metadata,[])
  rejects{_ = try db.apply(.search(b,"公变",.metadata))}
  rejects{_ = try db.apply(.replace(b,[r[0],r[0]]))}
  try expect(db,a,"026",.number,[id(1),id(2),id(4)])
  rejects{_ = try db.apply(.search(b,"026",.number))}
  rejects{_ = try FilingSQLiteRequest.parse(["version":1,"op":"replace","generation":a,"rows":[["id":id(9),"title":"x","number":"","project":"","recipient":"","issuer":"","date":"","path":"/private"]]])}
  rejects{_ = try FilingSQLiteRequest.parse(["version":true,"op":"clear"])}
  rejects{_ = try FilingSQLiteRequest.parse(["version":1,"op":"search","generation":a,"mode":"number","query":String(repeating:"x",count:601)])}
  _=try db.apply(.replace(b,Array(r.dropFirst())))
  try expect(db,b,"026",.number,[id(2),id(4)])
  rejects{_ = try db.apply(.search(a,"026",.number))}
  #if LETTER_TEST_FIXTURES
  try db.fixtureUnknownSchema();rejects{_ = try db.apply(.search(b,"026",.number))}
  #endif
  _=try db.apply(.clear);rejects{_ = try db.apply(.search(b,"026",.number))}
  precondition(r.count==6 && r[0].title=="公变协调函")
  _=try db.apply(.replace(a,r));try expect(db,a,"026",.number,[id(1),id(2),id(4)])
  _=try db.apply(.clear)
  print("PASS actual in-memory SQLite literal Han, exact number/date isolation, rollback, stale generation, privacy schema, deletion/rebuild; stop epoch, clear barrier, queue and failure state")
 }
}
