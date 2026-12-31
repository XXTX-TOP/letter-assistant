'use strict';
// Targeted Mac CLI check: node --test tests/mac-perf/split-pdf-session.cjs
// No AppKit, real windows or PDF writes. Only the Swift standard toolchain and Node.
// Compile the actual PDF transitions against callbacks under the test's control.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const read=file=>fs.readFileSync(path.resolve(__dirname,'../..',file),'utf8');
function part(src,first,after){
 const a=src.indexOf(first),b=src.indexOf(after,a+first.length);
 assert.ok(a!==-1&&b>a,'missing production block '+first);
 return src.slice(a,b);
}
const app=read('packaging/main.swift'),bridge=read('packaging/NativeBodyBridge.swift');
const workspace=read('packaging/MacWorkspace.swift');
const swift=[
String.raw`import Foundation
enum World { case page }
enum Response { case OK, cancel }
enum Kind { case pdf }
enum Failure:Error { case evaluationFailed }
class NSWindow {
    var attachedSheet:NSWindow?, sheetParent:NSWindow?, isKeyWindow=true
}
final class NSSavePanel:NSWindow {
    var nameFieldStringValue="",allowedContentTypes:[Kind]=[],isExtensionHidden=false
    let url:String?="synthetic"
    var reply:((Response)->Void)?
    func beginSheetModal(for parent:NSWindow,completionHandler:@escaping(Response)->Void){
        precondition(parent.attachedSheet==nil)
        parent.attachedSheet=self; sheetParent=parent; reply=completionHandler
    }
    func cancel(_ sender:Any?){ sheetParent?.attachedSheet=nil }
    func submit(_ r:Response){ sheetParent?.attachedSheet=nil;reply!(r) }
}
final class WKWebView {
    var window:NSWindow?=NSWindow()
    var prep:[(Result<Any?,Error>)->Void]=[], seq:[Int]=[]
    var cleanup:[(Any?,Error?)->Void]=[],scripts:[String]=[]
    func callAsyncJavaScript(_ code:String,arguments:[String:Any],in frame:Int?,in world:World,
                             completionHandler:@escaping(Result<Any?,Error>)->Void){
        precondition(code.contains("preparePDF"))
        seq.append(arguments["seq"] as! Int);prep.append(completionHandler)
    }
    func evaluateJavaScript(_ code:String,completionHandler:@escaping(Any?,Error?)->Void){
        scripts.append(code);cleanup.append(completionHandler)
    }
}
final class Controls {
    var isEditable=true,isEnabled=true,canLeave=true,composing=false,isHidden=true
    var title="",keyEquivalent="",hintToken:Int?,queued:(()->Void)?
    func acknowledge(session:Int,revision:Int)->Bool {
        let emit=queued;queued=nil;emit?();return true
    }
    func presentHint(_ hint:[String:Any]?,token:Int,revision:Int){}
    func confirmedBodyForRecovery()->String? { "合成文稿" }
    func hasMarkedText()->Bool { false }
    func discardHint(){}
    func disable(){}
}
final class Body {
    var web:WKWebView?,sheet:NSWindow?=NSWindow(),input:Controls?=Controls(),finder:Controls?
    let done=Controls(),copy=Controls()
    var opening:UUID?,operation:UUID?,note="",ack:((Bool,[String:Any]?)->Void)?
    func status(_ s:String,warning:Bool=false){note=s}
    func accepts(_ view:WKWebView?)->Bool{view != nil && view === web}
    func finish(){preconditionFailure("unexpected close")}
    func call(_ text:String,_ args:[String:Any],offers:Bool,then:@escaping(Bool,[String:Any]?)->Void){ack=then}
    func edit(_ n:Int){publish(["revision":n,"id":id])}
    var queued:Bool{pendingPDF != nil}
    var editing:Bool{input!.isEditable && done.isEnabled}
`,
part(bridge,'    private var token = UUID()','    init(page:'),
part(bridge,'    private func publish(_ delta:', '    @objc private func copyText'),
String.raw`}
final class Workspace {
    var requestBodyPDF:(()->Bool)?
    let ready=true,inCenter=false
    func send(_ action:String,_ value:String){
`,
part(workspace,'        guard ready, !inCenter else {return}\n        if action == "file"','        web?.callAsyncJavaScript('),
String.raw`        preconditionFailure("fell through to parent")
    }
}
final class Stub {func navigation(){};func stop(){};func pageLost(){}}
final class App {
    let web=WKWebView(),workspace=Workspace(),body=Body()
    var nativeBody:Body? { body }
    var window:NSWindow? { web.window }
    var browser:Stub?,nativeForm:Stub?,toolStarts=[Int](),captures=0
    let semanticCompletion=Stub(),filingSQLite=Stub()
    init(){
        body.web=web;body.sheet!.sheetParent=window;window!.attachedSheet=body.sheet
`,
part(app,'            workspace.requestBodyPDF =','            workspace.openTool ='),
String.raw`    }
    func export(){workspace.send("file","printPdf")}
    func commitPage(){
        let webView=web
`,
part(part(app,'    func webView(_ webView:WKWebView,didCommit','    func webView(_ webView:WKWebView,didFailProvisionalNavigation'),
     '        if webView===web {','        guard startup != nil'),
String.raw`    }
    var panel:NSSavePanel? {pdfPanel}
    func createPDF(_ target:String){captures+=1}
    func saved(){finishPDF(true)}
`,
part(app,'    private var exportingPDF=false','    private func createPDF(_ target:'),
String.raw`}
var report=[String:Any]()
func check(_ name:String,_ value:Bool,_ state:[String:Any]){
    report[name]=["ok":value,"observed":state]
}
do {
    let a=App()
    a.body.edit(1);a.body.input!.queued={a.body.edit(2)}
    a.export();a.export();a.body.ack!(true,nil)
    precondition(a.body.queued && a.web.seq.isEmpty)
    a.body.ack!(true,nil);a.export()
    precondition(a.web.seq==[2] && !a.body.editing)
    a.web.prep[0](.success("合成甲"));a.export()
    precondition(a.panel?.sheetParent === a.body.sheet)
    a.panel!.submit(.cancel)
    a.export()
    precondition(!a.body.editing && a.captures==0 && a.web.seq==[2])
    a.web.cleanup[0](true,nil)
    precondition(a.body.editing)
    a.export()
    check("queue_cancel_retry",a.web.seq==[2,2] && a.captures==0,
          ["seq":a.web.seq,"captures":a.captures,"script":a.web.scripts[0]])
}
do {
    let a=App()
    a.body.edit(1);a.export();let waiting=a.body.note
    a.body.sheet!.isKeyWindow=false;a.body.ack!(true,nil)
    check("inactive_after_ack",a.web.seq.isEmpty && (a.body.queued || a.body.note != waiting),
          ["waiting":a.body.note,"queued":a.body.queued,"seq":a.web.seq])
}
do {
    let a=App()
    a.export();a.commitPage();a.web.prep[0](.success("旧预检"))
    check("old_preflight",a.panel==nil && !a.body.input!.isEditable,
          ["presented":a.panel != nil,"editable":a.body.input!.isEditable])
}
for action in [Response.OK, .cancel] {
    let a=App()
    a.export();a.web.prep[0](.success("旧文稿"))
    let old=a.panel!
    a.commitPage()
    let stillCurrent=a.panel===old
    old.submit(action)
    check(action == .OK ? "old_panel" : "old_cancel",a.captures==0 && a.web.cleanup.isEmpty,
          ["retained":stillCurrent,"captures":a.captures,"cleanupSent":a.web.cleanup.count])
}
for failure in [false,true] {
    let a=App()
    a.export();a.web.prep[0](.success("合成乙"))
    a.panel!.submit(.OK);precondition(a.captures==1)
    a.saved();precondition(!a.body.editing)
    a.web.cleanup[0](failure ? nil : true,failure ? Failure.evaluationFailed : nil)
    check(failure ? "cleanup_error" : "cleanup_ok",failure ? !a.body.input!.isEditable : a.body.editing,
          ["captures":a.captures,"editable":a.body.input!.isEditable,
           "holding":a.body.pdfOwner != nil,"script":a.web.scripts[0]])
}
for success in [true,false] {
    let a=App()
    a.export();a.web.prep[0](.success("合成丙"));a.panel!.submit(.OK)
    a.saved()
    a.web.cleanup[0](false,nil)
    precondition(!a.body.editing && a.web.cleanup.count==2)
    a.export()
    precondition(a.web.seq.count==1 && a.web.scripts[1].contains("restorePDFView()"))
    a.web.cleanup[1](success,nil)
    precondition(a.body.editing==success && a.captures==1 && a.body.pdfOwner==nil)
    if !success { precondition(a.body.input!.isEditable==false && a.body.copy.isEnabled) }
}
do {
    let a=App()
    a.export();a.web.prep[0](.success("合成丁"));a.panel!.submit(.cancel)
    a.commitPage()
    a.web.cleanup[0](nil,Failure.evaluationFailed)
    precondition(a.web.cleanup.count==1 && !a.body.input!.isEditable)
}
print(String(data:try JSONSerialization.data(withJSONObject:report),encoding:.utf8)!)
`].join('\n');
const result=JSON.parse(execFileSync('swift',['-'],{input:swift,encoding:'utf8',timeout:30000}));
const js=require('node:vm');
for(const [key,reason] of Object.entries({
 queue_cancel_retry:'drain both edits once, cancel and retry without closing',
 inactive_after_ack:'a lost key window must not leave a stale sync status with no queued request',
 old_preflight:'ignore preflight on a discarded page',
 old_panel:'never start a capture from an old panel after a new page commit',
 old_cancel:'a stale cancellation must not clear print state on the replacement page',
 cleanup_ok:'restore editing after successful capture cleanup',
 cleanup_error:'do not resume edits into an unconfirmed PDF capture state'
}))test(reason,()=>assert.equal(result[key].ok,true,key+' '+JSON.stringify(result[key].observed)));

// The split sheet calls the actual print button, not a stub for its onclick.
async function split(){
 const noop=()=>{},classes=()=>{
  const set=new Set(['macOffice']);return {contains:k=>set.has(k),add:k=>set.add(k),remove:k=>set.delete(k)};
 };
 const field={isConnected:true,closest:()=>null,getClientRects:()=>[{}],maxLength:50000,
  value:'合成',selectionStart:2,selectionEnd:2,
  setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b},
  setRangeText(s,a,b){this.value=this.value.slice(0,a)+s+this.value.slice(b)},
  dispatchEvent(){context.revision++}};
 const desk={scrollLeft:0,scrollTop:0},editor={scrollTop:0};
 const elements={body:field,desk,count:{before:noop},docCount:{before:noop},printPdf:{disabled:false},
  sheets:{querySelectorAll:()=>[],children:[{getBoundingClientRect:()=>({top:0,left:0,width:595,height:842})}]}};
 const document={body:{classList:classes()},documentElement:{classList:classes()},fonts:{ready:Promise.resolve()},
  querySelector:s=>s==='.editor'?editor:null,createElement:()=>({append:noop,setAttribute:noop,addEventListener:noop})};
 let id,prints=0,posts=0;
 const handlers={nativeBody:{postMessage:m=>{assert.equal(m.key,'openSide');id=m.id;return true}},
  letterDesktop:{},printDoc:{postMessage:()=>posts++}};
 const context={document,innerWidth:1200,letterIdentity:1,revision:0,activeSaves:0,Event,
  webkit:{messageHandlers:handlers},$:k=>elements[k],addEventListener:noop,schedulePreviewView:noop,
  formatUI:{bodyStyled:()=>false},dispatchHub:{},letterGuide:{},photoDrafts:{checkWriter:noop},
  previewSync:{read:f=>f.value,composing:()=>false,preparePrint:noop},projectUI:{active:false,stamp:0},
  getDraft:()=>({body:field.value}),model:()=>({subject:'合成稿'}),render:noop,reviewLayout:()=>[],
  ready:()=>true,personalFonts:{ready:()=>true},documentCheck:{inspect:()=>true},songReady:Promise.resolve(),
  filing:{printing:false,printChanged:false,beginPDF(){this.printing=true},finishPDF(){this.printing=false}},
  print:()=>prints++,printPhotos:noop,notify:noop,zoom:noop,scrollTo:noop,scrollX:0,scrollY:0};
 context.window=context;
 const src=read('src/project-editor.js'),start=src.indexOf("$('printPdf').onclick=async");
 assert.ok(start>0);
 js.runInNewContext(read('src/mac-native-body.js')+'\n'+src.slice(start),context);
 const api=context.letterNativeBody;
 assert.equal(await api.openCurrent(true),true);
 return {context,handlers,field,prepare:()=>api.preparePDF(id,0),counts:()=>({prints,posts}),
  edit:()=>api.apply({key:'edit',id,baseRevision:0,revision:1,beforeLength:2,length:3,
   location:2,removed:'',inserted:'稿',start:3,count:0})};
}

test('split cancel releases the print flag, retry and save restore the JS editor',async()=>{
 const {context:c,prepare,edit,field,counts}=await split();
 const p=prepare();assert.equal(await prepare(),false);
 assert.equal(await p,'合成稿');assert.deepEqual(counts(),{prints:0,posts:0});
 assert.equal(c.filing.printing,true);
 assert.equal(js.runInContext(result.queue_cancel_retry.observed.script,c),true);
 assert.equal(c.filing.printing,false);
 assert.equal(c.$('printPdf').disabled,false);
 assert.equal(await prepare(),'合成稿');
 assert.deepEqual(Array.from(await c.beginPDF(true)),[1,595,842]);
 c.filing.printing=false; // archive completed, final page cleanup has not run
 assert.equal(c.document.body.classList.contains('pdfCapture'),true);
 assert.equal(edit(),false);assert.equal(field.value,'合成');
 assert.equal(js.runInContext(result.cleanup_ok.observed.script,c),true);
 assert.equal(c.document.body.classList.contains('pdfCapture'),false);
 assert.equal(edit(),true);assert.equal(field.value,'合成稿');
});

test('loss of printDoc during split preflight must not open the browser print path',async()=>{
 const {handlers,prepare,counts}=await split();
 const p=prepare();
 delete handlers.printDoc;
 assert.equal(await p,false);
 assert.deepEqual(counts(),{prints:0,posts:0});
});

test('capture restores horizontal and vertical page scroll after the images settle',async()=>{
 const {context:c,prepare}=await split();
 c.scrollTo=(x,y)=>{c.scrollX=x;c.scrollY=y};
 c.scrollX=13;c.scrollY=78;
 const desk=c.$('desk');desk.scrollLeft=49;desk.scrollTop=732;
 c.document.querySelector('.editor').scrollTop=196;
 assert.equal(await prepare(),'合成稿');
 c.$('sheets').querySelectorAll=()=>[{decode:async()=>c.scrollTo(21,7)}];
 assert.deepEqual(Array.from(await c.beginPDF(true)),[1,595,842]);
 c.filing.printing=false;
 assert.equal(js.runInContext(result.cleanup_ok.observed.script,c),true);
 assert.deepEqual([c.scrollX,c.scrollY,desk.scrollLeft,desk.scrollTop,c.document.querySelector('.editor').scrollTop],[13,78,49,732,196]);
});
