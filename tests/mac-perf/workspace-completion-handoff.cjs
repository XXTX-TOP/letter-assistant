'use strict';
// Run from the repo root. No AppKit, real provider, filesystem writes or document output.
// Replay a switch before the next observer tick, without an intervening DOM blur.
// A host may also blur; correctness must not rely on that extra event.
const assert=require('node:assert/strict'), {test}=require('node:test');
const fs=require('node:fs'), vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const {letterModel,one}=require('../../src/letter.js');
const read=name=>fs.readFileSync(name,'utf8');
const body='合成记录已整理。', primary='请复核甲项。', other='请核对乙项。';
const options=()=>({suffix:primary,alternatives:[primary,other],ranked:true});
const letter='工作联系函', notice='对外通知';
function before(source,end){
 const i=source.indexOf(end);
 assert.ok(i>=0,'fixture boundary changed: '+end);
 return source.slice(0,i);
}
// Reuse the existing synthetic hosts without running their top-level tests.
function loadFixture(file,end){
 const code=before(read(__dirname+'/'+file+'.cjs'),end);
 return vm.runInNewContext(code+'\nfixture',{__dirname,require,crypto:webcrypto,Event},{filename:file});
}
const workspace=loadFixture('workspace-template-routing','async function main()');
const native=loadFixture('form-fields','\n{\n const t=fixture()');
function nativeEdit(focused=true){
 const w=workspace(), t=native();
 t.ctx.projectUI=w.ctx.projectUI;
 // Bind the form's element to the letter seen by the real chooser.
 const lookup=w.ctx.$;
 t.ctx.letterCompletion={nativeOptions:()=>null,nativeContinuation:options,localDelay:75};
 const el=t.element('body','',{tagName:'TEXTAREA',type:'textarea',maxLength:50000,selectionStart:0,selectionEnd:0});
 w.ctx.$=id=>id==='body'?el:lookup(id);
 // The fixture dispatches click without the browser's preceding focus.
 // Model a real field for the switch and also exercise an unfocused click.
 if(focused)el.focus();
 t.click(el);
 assert.equal(t.ctx.document.activeElement===el,focused);
 assert.equal(t.send({value:body,start:body.length}),true);
 return {w,t,el};
}
test('unfocused click cannot receive a native suggestion',()=>{
 const {t}=nativeEdit(false);
 t.tick();
 assert.equal(t.messages[0].op,'open');
 assert.equal(t.messages.filter(m=>m.op==='suggest'&&m.suffix).length,0);
});
async function roundTrip(w){
 const start=w.ctx.projectUI.stamp;
 assert.equal(await w.send('template',notice),true);
 assert.equal(w.ctx.projectUI.kind,notice);
 assert.equal(await w.send('pinned',letter),true);
 assert.equal(w.ctx.projectUI.kind,letter);
 assert.ok(w.ctx.projectUI.stamp>start);
}
test('native form rejects old suggestion delivery and old edit after template round trip',async()=>{
 for(const delivered of [true,false]){
  const {w,t,el}=nativeEdit();
  const session=t.messages[0].session;
  if(delivered){
   t.tick();
   assert.equal(t.messages.at(-1).suffix,primary);
   assert.deepEqual([...t.messages.at(-1).alternatives],[primary,other]);
  }
  await roundTrip(w);
  t.fire('scroll');t.tick();
  assert.equal(t.messages.at(-1).op,'invalidate');
  assert.equal(t.messages.at(-1).session,session);
  assert.equal(t.messages.filter(m=>m.op==='suggest'&&m.suffix).length,Number(delivered));
  t.click(el);
  assert.equal(t.messages.at(-1).op,'open');
  assert.notEqual(t.messages.at(-1).session,session);
  assert.equal(t.send({session,seq:2,value:body+primary,start:body.length+primary.length}),false);
  assert.equal(el.value,body);
 }
});
class Node {
 constructor(){this.children=[];this.listeners={};this.dataset={};this.classList={remove(){}}}
 setAttribute(){}
 addEventListener(k,fn){this.listeners[k]=fn}
 append(...items){this.children.push(...items)}
 replaceChildren(){this.children=[]}
 closest(){return null}
 getClientRects(){return [{}]}
 getBoundingClientRect(){return {}}
 insertAdjacentElement(_,panel){this.panel=panel}
}
function edit(deferred=false){
 const w=workspace(), c=w.ctx, queue=[], events={}, writes=[];
 const el=Object.assign(c.$('body'),new Node(),{value:body,selectionStart:body.length,
  selectionEnd:body.length,isConnected:true,maxLength:50000});
 Object.setPrototypeOf(el,Node.prototype);
 let resolve;
 const delayed=new Promise(done=>{resolve=done});
 Object.assign(c.document,{activeElement:el,createElement:()=>new Node(),addEventListener(k,fn){events[k]=fn},
  execCommand(cmd,ui,text){
   assert.equal(cmd,'insertText');writes.push(text);el.value+=text;
   el.selectionStart=el.selectionEnd=el.value.length;return true;
  }});
 Object.assign(c,{letterIdentity:Symbol(),HTMLTextAreaElement:Node,AbortController,
  setTimeout(fn){queue.push(fn);return fn},setInterval:()=>1,clearInterval(){},
  getComputedStyle:()=>({direction:'rtl'}), // strip only, no glyph measurement
  letterCompletionPolicy:{hasKind:k=>k===letter,shortWord:()=>null,resolveInline:()=>null,
   validSuffix:x=>typeof x==='string'&&!!x},
  letterContextCompletion:{suggest:deferred?()=>null:options},
  letterSemanticCompletion:{providerContext:()=>({synthetic:true})}});
 vm.runInContext(read('src/inline-completion.js'),c);
 section(c,'preview','function createLivePreview()', 'const previewSync=');
 c.previewSync=c.createLivePreview();
 let requested=false;
 if(deferred)c.letterCompletion.registerProvider({enabled:()=>true,suggest(){requested=true;return delayed}});
 events.input({target:el,inputType:'insertText'});
 return {w,c,el,writes,input:()=>events.input({target:el,inputType:'insertText'}),step:()=>queue.shift()(),visible:()=>el.panel?.hidden===false,
  reply(){assert.equal(requested,true);resolve(primary)},
  tab(){events.keydown({target:el,key:'Tab',preventDefault(){},stopPropagation(){}})}};
}
test('current suggestion still supports Tab and explicit alternatives',()=>{
 for(const choice of [primary,other]){
  const x=edit();x.step();
  assert.equal(x.visible(),true);assert.equal(x.el.value,body);
  if(choice===primary)x.tab();else x.el.panel.children[2].children[0].listeners.click();
  assert.deepEqual(x.writes,[choice]);assert.equal(x.el.value,body+choice);
 }
});
// Run the original handlers, substituting only the synthetic DOM and I/O edges.
function section(c,file,from,to){
 const code=read('src/'+file+'.js'), start=code.indexOf(from);
 assert.ok(start>=0,from);
 vm.runInContext(before(code.slice(start),to),c,{filename:file+'.js'});
}
function letterPage(c){
 const empty=()=>{}, sample={template:'legacy',mode:'both',footerMode:'standard',
  subject:'合成主题甲',to:'合成收件方',org:'合成发件方',branch:'',stem:'LH',date:'2026-01-06',
  signDate:'2026-01-06',body,closing:'',attachment:'',agent:'',receiver:'',seq:''};
 Object.assign(c,{blocks:[],ids:Object.keys(sample),defaults:()=>({...sample}),letterModel,one,
  syncLetterCenter:empty,showBlocks:empty,letterWrite:null,letterCenter:c.$('letterCenter'),storeTimer:null});
 c.workspace.resetPaste=empty;
 for(const [key,value] of Object.entries(sample))c.$(key).value=value;
 const query=c.document.querySelector;
 c.document.querySelector=s=>s==='[name=level]:checked'?{value:'普通'}:query(s);
 section(c,'preview','function getDraft()', 'const model=');
 section(c,'editor','function restoreBodyValue(', 'function validDraft(');
}
test('format and export use only committed text, even with alternatives visible',async()=>{
 const x=edit(),{c,w}=x;
 letterPage(c);x.step();assert.equal(x.visible(),true);
 let pending,model,preview,downloads=0;
 Object.assign(c,{fileName:()=>'synthetic',songReady:Promise.resolve(),personalFonts:{ready:()=>true},
  render:(_,m)=>{preview=m.body},reviewLayout:()=>[],documentCheck:{inspect:()=>true,record(){}},
  docx:async m=>{model=m.body;return {}},download:()=>{downloads++}});
 c.filing.prepare=()=>null;
 c.$('entry').reportValidity=()=>true;
 section(c,'editor',"$('export').onclick=async", "window.addEventListener('keydown'");
 const button=c.$('export');
 button.click=()=>{pending=button.onclick()};
 await w.send('file','export');await pending;
 assert.equal(downloads,1);
 assert.deepEqual(preview,[body]);assert.deepEqual(model,[body]);
 assert.equal(x.visible(),true);
 const style={};
 c.state=()=>style;c.officeFaces.valid=key=>key==='合成字体';
 section(c,'editor','function changed(e)',"$('entry').addEventListener('input',changed)");
 section(c,'marks-ui','function setTypography(', 'function selectionFace(');
 Object.assign(c.formatUI,{typography:()=>({}),setTypography:c.setTypography});
 const revision=c.revision;
 await w.send('body','合成字体');
 assert.equal(style.typography.body,'合成字体');assert.equal(c.revision,revision+1);
 x.tab();assert.deepEqual(x.writes,[]);assert.equal(c.getDraft().body,body);
});
test('preview toggle and vetoed template switch leave the same draft untouched',async()=>{
 const x=edit();x.step();
 const stamp=x.c.projectUI.stamp;
 await x.w.send('view','toggle');assert.equal(x.w.state.paper,true);
 x.w.state.blocked=true;
 assert.equal(await x.w.send('template',notice),false);
 assert.equal(x.w.state.paper,true);
 await x.w.send('view','toggle');assert.equal(x.w.state.paper,false);
 assert.equal(x.c.projectUI.kind,letter);assert.equal(x.c.projectUI.stamp,stamp);
 assert.equal(x.el.value,body);assert.deepEqual(x.writes,[]);
});
test('a new committed input supersedes even an uncancellable old provider',async()=>{
 const x=edit(true);x.step();x.step();const pending=x.step();
 await roundTrip(x.w);
 const text=body+'新', fresh='请复核新项。';
 x.c.letterContextCompletion.suggest=()=>({suffix:fresh,alternatives:[fresh]});
 x.el.value=text;x.el.selectionStart=x.el.selectionEnd=text.length;x.c.revision++;
 x.input();x.step();assert.equal(x.visible(),true);
 x.reply();await pending;
 assert.equal(x.el.value,text);
 x.tab();assert.deepEqual(x.writes,[fresh]);
});
test('same text and revision, different restored letter cannot inherit old alternative',()=>{
 const x=edit();letterPage(x.c);x.step();
 const {c}=x, identity=c.letterIdentity, revision=c.revision;
 const oldChoice=x.el.panel.children[2].children[0];
 c.restore({...c.getDraft(),subject:'合成主题乙'});
 assert.notEqual(c.letterIdentity,identity);assert.equal(c.revision,revision);
 assert.equal(c.getDraft().subject,'合成主题乙');assert.equal(c.getDraft().body,body);
 oldChoice.listeners.click();
 assert.deepEqual(x.writes,[]);
});
test('template round trip before debounce cannot show a stale suggestion',async()=>{
 const x=edit();
 await roundTrip(x.w);x.step();
 assert.equal(x.el.value,body);
 assert.equal(x.visible(),false);
});
test('template round trip after display cannot consume Tab for a stale suggestion',async()=>{
 const x=edit();x.step();assert.equal(x.visible(),true);
 await roundTrip(x.w);
 assert.equal(x.el.value,body);
 x.tab();assert.deepEqual(x.writes,[]);
});
test('late asynchronous reply after template round trip must not reappear',async()=>{
 const x=edit(true);x.step();x.step();const pending=x.step();
 await roundTrip(x.w);x.reply();await pending;
 assert.equal(x.el.value,body);assert.equal(x.visible(),false);
});
