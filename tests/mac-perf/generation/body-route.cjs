'use strict';
// Synthetic AppKit transport only. Exercise the real catalog, controller and
// borrowed body context without launching an app, model or semantic request.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const filename=path.join(__dirname,'../native-body-completion.cjs');
const fixture=fs.readFileSync(filename,'utf8'),stop=fixture.indexOf('\nasync function editor(');
assert.ok(stop>0,'native body catalog fixture missing');
const script=vm.compileFunction(fixture.slice(0,stop)+'\nreturn script',['require'],{filename})(
 require('node:module').createRequire(filename));

function host(left='',right='',other=false){
 const opened=[],changes=[],messages=[],kind=other?'对外通知':'工作联系函',id=other?'docBody':'body';
 const plain={matches:()=>false,classList:{contains:n=>n==='macOffice',add(){},remove(){}}};
 class TextArea{
  matches(s){return s.startsWith('textarea')}
  closest(){return null}
  getClientRects(){return [this.getBoundingClientRect()]}
  getBoundingClientRect(){return {x:5,y:5,width:500,height:260}}
  contains(el){return el===this}
  dispatchEvent(e){
   assert.equal(e.type,'input');changes.push(this.value);
   if(other)ctx.projectUI.stamp++;else ctx.revision++;
   return true;
  }
  setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b}
  setRangeText(s,a,b){this.value=this.value.slice(0,a)+s+this.value.slice(b)}
  focus(){document.activeElement=this}
 }
 const body=Object.assign(new TextArea(),{id,dataset:other?{doc:'body'}:{},tagName:'TEXTAREA',type:'textarea',
  isConnected:true,maxLength:50000,value:left+right,selectionStart:left.length,selectionEnd:left.length,
  form:{contains:x=>x===body}});
 const document={body:plain,documentElement:plain,hidden:false,activeElement:null,querySelector:()=>null,
  querySelectorAll:()=>[],elementFromPoint:()=>body,addEventListener(){},createTextNode:()=>({}),
  createElement:()=>({append(){},setAttribute(){},addEventListener(){}})};
 const record={postMessage:m=>messages.push(m)};
 const ctx=vm.createContext({document,ready:()=>true,schedulePreviewView(){},clearInterval(){},addEventListener(){},
  innerWidth:1200,innerHeight:800,MutationObserver:class{observe(){}},crypto:require('node:crypto').webcrypto,
  HTMLTextAreaElement:TextArea,Event,InputEvent:Event,AbortController,requestAnimationFrame:()=>1,
  setTimeout:()=>1,clearTimeout(){},webkit:{messageHandlers:{letterFormFields:record,letterSemantic:record,
   letterDesktop:{},nativeBody:{postMessage:async m=>{opened.push(m);return true}}}},
  $:name=>name===(other?'docEditor':'entry')?body.form:name===id?body:['count','docCount'].includes(name)?{before(){}}:null,
  letterIdentity:Symbol('draft'),revision:0,activeSaves:0,pending:false,
  projectUI:{active:other,kind,stamp:0,get:()=>({body:body.value})},photoDrafts:{busy:false,checkWriter(){}},
  formatUI:{bodyStyled:()=>false,fieldStyled:()=>false},previewSync:{composing:()=>false,read:el=>el.value},
  wordSession:{},dispatchHub:{},letterGuide:{},filing:{}});
 ctx.window=ctx;script.runInContext(ctx);
 const api=ctx.letterNativeBody,provider=ctx.letterSemanticCompletion;
 let session,seq;
 async function open(side){
  assert.equal(await api.openCurrent(side),true);
  const launch=opened.at(-1);
  assert.equal(launch.key,side?'openSide':'open');
  assert.equal(launch.text,body.value);assert.equal(launch.start,body.selectionStart);
  session=launch.id;seq=0;return session;
 }
 function enable(){
  const grant=provider.registration();
  assert.match(grant,/^[a-f0-9]{32}$/);assert.equal(provider.beginPrediction(grant),grant);return grant;
 }
 function edit(inserted){
  const n=body.value.length,location=body.selectionStart;
  return {id:session,key:'edit',baseRevision:seq,revision:seq+1,beforeLength:n,length:n+inserted.length,
   location,removed:'',inserted,start:location+inserted.length,count:0};
 }
 function commit(inserted,choices=true){
  const d=edit(inserted),n=changes.length;
  const written=body.value.slice(0,d.location)+inserted+body.value.slice(d.location);
  const packet=api.applyWithOffer(d,choices);seq++;
  assert.ok(packet===true||(Array.isArray(packet)&&packet.length===2&&packet[0]===true));
  assert.equal(changes.length,n+1);assert.equal(changes.at(-1),written);
  assert.equal(body.value,written);assert.equal(body.selectionStart,d.start);assert.equal(body.selectionEnd,d.start);
  assert.equal(ctx.letterFormFields.owns(body),false);assert.equal(api.contextFor(body),null);
  assert.deepEqual(messages,[],'no second form or semantic bridge message');
  if(packet===true)return null;
  const hint=packet[1];
  assert.equal(hint.session,String(session));assert.equal(hint.seq,seq);assert.equal(hint.start,d.start);
  return hint;
 }
 function reject(d){
  const before=[changes.length,body.value,body.selectionStart,body.selectionEnd];
  assert.equal(api.applyWithOffer(d,true),false);
  assert.deepEqual([changes.length,body.value,body.selectionStart,body.selectionEnd],before);
  assert.deepEqual(messages,[]);
 }
 return {ctx,api,provider,body,open,enable,edit,commit,reject,kind,changes,messages};
}

for(const side of [false,true])for(const other of [false,true]){
 test((side?'split':'sheet')+' '+(other?'docBody':'body')+' exports only the acknowledged body and releases a stale PDF',async()=>{
  const t=host('设备','',other),id=await t.open(side);
  const {ctx,body,api}=t;
  t.commit('台账');
  let pending=0,cancels=0;
  const lookup=ctx.$,files=[];
  const button={async onclick(event,fromBody){
   assert.equal(event,null);assert.equal(fromBody,true);
   files.push(body.value);
   if(++pending===2)ctx.letterIdentity=Symbol('replacement');
   ctx.filing.printing=true;return '合成稿';
  }};
  ctx.$=key=>key==='printPdf'?button:lookup(key);
  ctx.filing.finishPDF=success=>{assert.equal(success,false);cancels++;ctx.filing.printing=false};
  assert.equal(await api.preparePDF(id,1),false);
  ctx.webkit.messageHandlers.printDoc={postMessage(){assert.fail('must not present another sheet on the parent')}};
  assert.equal(await api.preparePDF(id,0),false);
  assert.equal(await api.preparePDF(id+1,1),false);
  ctx.previewSync.imePending=true;
  assert.equal(await api.preparePDF(id,1),false);
  ctx.previewSync.imePending=false;
  assert.equal(await api.preparePDF(id,1),'合成稿');
  assert.equal(await api.preparePDF(id,1),false);
  ctx.filing.finishPDF(false);
  assert.equal(await api.preparePDF(id,1),false);
  assert.deepEqual(files,['设备台账','设备台账']);
  assert.equal(cancels,2);assert.equal(ctx.filing.printing,false);
  assert.deepEqual(t.changes,['设备台账']);assert.equal(body.value,'设备台账');
 });
 test((side?'split':'sheet')+' '+(other?'docBody':'body')+' keeps the short word selectable without moving the Tab target',async()=>{
  const right='\n保留下一段。',t=host('请检查',right,other);
  const grant=t.enable(),session=await t.open(side);
  const hint=t.commit('消');
  assert.equal(hint.suffix,'防设施');
  assert.equal(hint.ranked,true);
  assert.deepEqual(Array.from(hint.alternatives),['防设施','防']);
  assert.deepEqual({...hint.prediction},{field:'body',kind:t.kind,prefix:'请检查消',grant});
  t.commit('防');
  assert.equal(t.api.finish(session,2,'请检查消防'.length,0),true);
  assert.equal(t.body.value,'请检查消防'+right);
 });
 test((side?'split':'sheet')+' '+(other?'docBody':'body')+' sends each confirmed prefix once, without adopting the offer',async()=>{
  const left='档案中有消防水泵运行记录。\n',right='\n保留后段原文。';
  const t=host(left,right,other),grant=t.enable(),session=await t.open(side);
  let prefix='';
  for(const ch of '请先调取消防水泵'){
   prefix+=ch;
   const hint=t.commit(ch);
   // Ambiguous 取消 must not enter generation. A locally named record may still complete.
   if(prefix==='请先调取消')assert.equal(hint?.prediction,undefined);
   else assert.deepEqual({...hint?.prediction},{field:'body',kind:t.kind,prefix,grant},prefix);
   if(prefix==='请先调取消')assert.equal(hint.suffix,'防水泵运行记录');
   if(prefix.endsWith('水泵'))assert.equal(hint.suffix,'运行记录');
  }
  assert.equal(t.api.finish(session,prefix.length,left.length+prefix.length,0),true);
  assert.equal(t.body.value,left+prefix+right);
  assert.equal(t.changes.length,prefix.length);
 });
}
test('same-line right context suppresses both offers, actual end of text permits prediction',async()=>{
 const t=host('请','保留原文。');const grant=t.enable();await t.open(true);
 assert.equal(t.commit('先'),null);
 t.body.setSelectionRange(t.body.value.length,t.body.value.length);
 const hint=t.commit('请');
 assert.deepEqual({...hint?.prediction},{field:'body',kind:t.kind,prefix:'请先保留原文。请',grant});
});
test('only the live generation grant is valid, legacy hosts never receive generation metadata',async()=>{
 const t=host(),p=t.provider,grant=p.registration();await t.open(false);
 assert.equal(t.commit('请')?.prediction,undefined);
 assert.equal(p.beginPrediction('wrong'),null);
 assert.equal(p.setReady(true,grant),grant);
 assert.equal(t.commit('统')?.prediction,undefined);
 assert.equal(p.beginPrediction(grant),grant);
 assert.equal(t.commit('筹',false)?.prediction,undefined);
 assert.equal(t.commit('安')?.prediction?.grant,grant);
 p.setReady(false);
 assert.equal(p.beginPrediction(grant),null);
 assert.equal(t.commit('排')?.prediction,undefined);
 const fresh=t.enable();assert.notEqual(fresh,grant);
 assert.equal(t.commit('巡')?.prediction?.grant,fresh);
 t.ctx.webkit.messageHandlers.letterSemantic={postMessage:m=>t.messages.push(m)};
 assert.equal(t.commit('查')?.prediction,undefined);
 assert.equal(p.beginPrediction(fresh),null);
});
test('same-text replacement draft, stale revision, marked text and replay cannot mutate the active editor',async()=>{
 const t=host('请','',true);const grant=t.enable(),session=await t.open(true);
 const old=t.edit('统');
 t.ctx.letterIdentity=Symbol('new draft');t.reject(old);
 assert.equal(t.api.detach(session),true);
 t.provider.setReady(false);
 const next=await t.open(false);assert.notEqual(next,session);
 t.reject(old);assert.equal(t.provider.beginPrediction(grant),null);
 const d=t.edit('统');
 t.reject({...d,baseRevision:1,revision:2});t.reject({...d,revision:2});
 t.ctx.previewSync.imePending=true;t.reject(d);t.ctx.previewSync.imePending=false;
 t.ctx.previewSync.composing=field=>field===t.body;t.reject(d);t.ctx.previewSync.composing=()=>false;
 assert.equal(t.commit('统')?.prediction,undefined);t.reject(d);
 assert.equal(t.api.finish(session,1,2,0),false);
 assert.equal(t.api.finish(next,0,2,0),false);
 const fresh=t.enable();assert.notEqual(fresh,grant);
 assert.equal(t.commit('筹')?.prediction?.grant,fresh);
 assert.equal(t.api.finish(next,2,3,0),true);
 assert.deepEqual(t.changes,['请统','请统筹']);
});
test('line length limit never sends an arbitrary tail, but permits a new complete sentence',async()=>{
 const t=host('文'.repeat(120));const grant=t.enable();await t.open(true);
 assert.equal(t.commit('件')?.prediction,undefined);
 assert.equal(t.commit('。')?.prediction,undefined);
 assert.deepEqual({...t.commit('请')?.prediction},{field:'body',kind:t.kind,prefix:'请',grant});
});
test('nested privacy label and active save suppress prediction without dropping a committed character',async()=>{
 const t=host('报修人：合成甲。\n');t.enable();await t.open(false);
 assert.equal(t.commit('请')?.prediction,undefined);
 const safe=host();safe.enable();await safe.open(true);
 safe.ctx.activeSaves=1;
 assert.equal(safe.commit('请')?.prediction,undefined);
 safe.ctx.activeSaves=0;
 assert.equal(safe.commit('统')?.prediction?.prefix,'请统');
});
test('reference route distinguishes pasting two lines from confirmed word commits',async()=>{
 const history='档案中有消防水泵运行记录。\n',lead='请先调取';
 for(const side of [false,true]){
  const bulk=host();bulk.enable();await bulk.open(side);
  assert.equal(bulk.commit(history+lead),null);
  assert.equal(bulk.body.value,history+lead);
  const t=host(),grant=t.enable();await t.open(side);
  assert.equal(t.commit(history),null);
  let prefix='';
  for(const [word,suffix] of [[lead,'消防水泵运行记录'],['消防','水泵运行记录'],['水泵','运行记录']]){
   const offer=t.commit(word);
   prefix+=word;
   assert.equal(offer?.suffix,suffix);
   assert.deepEqual({...offer.prediction},{field:'body',kind:t.kind,prefix,grant});
   assert.equal(t.body.value,history+prefix);
  }
  assert.equal(t.commit('运行记录'),null);
  assert.equal(t.body.value,history+prefix+'运行记录');
 }
});
