// Run from the integrated checkout root. Real launch/session/home and completion
// controllers with a synthetic DOM, read-only draft, and delayed WebKit reply.
'use strict';
const assert = require('node:assert/strict');
const {webcrypto} = require('node:crypto');
const fs = require('node:fs');
const vm = require('node:vm');
const source = file => fs.readFileSync('src/' + file + '.js', 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));
const nothing = () => {};

async function run() {
 const listeners = new Map(), calls = [], delivered = [];
 const hostClasses = new Set(), surface = new Map();
 let resolveOffer, reviewCancels = 0;
 const doc = {
  addEventListener(type, fn) {
   if (!listeners.has(type)) listeners.set(type, []);
   listeners.get(type).push(fn);
  },
  querySelector: () => null, querySelectorAll: () => [],
  documentElement: {dataset:{},classList:{contains:key=>hostClasses.has(key)}},
  body: {classList:{add:nothing, remove:nothing, contains:()=>false},dataset:{},
   children:[], matches:()=>false, append:fn=>fn()}
 };
 const emit = (type,target) => listeners.get(type).forEach(fn=>fn({target}));
 class Element {
  isConnected = true;
  focus() { doc.activeElement = this; }
  blur() { doc.activeElement = doc.body; }
  addEventListener() {}
  setAttribute() {}
  querySelector() { return null; }
 }
 class Area extends Element {}
 let search;
 const root = new Element(), field = new Area(), back = new Element();
 const sheets = new Element();
 sheets.setAttribute = (key,value)=>surface.set(key,value);
 root.contains = el => el === search;
 const text = '请复查照明设施';
 Object.assign(field,{id:'body',value:text,selectionStart:text.length,selectionEnd:text.length});
 const row = {id:'other',version:'second',kind:'工作联系函',source:'shelf'};
 const ctx = vm.createContext({
  document:doc, location:{hash:''}, crypto:webcrypto,
  addEventListener:nothing, HTMLElement:Element, HTMLTextAreaElement:Area,
  setTimeout, clearTimeout, clearInterval, AbortController, requestAnimationFrame:fn=>fn(),
  $:id=>id==='body'?field:id==='sheets'?sheets:id==='laGoHome'?back:new Element(), matchMedia:()=>({addEventListener:nothing}),
  createLetterThumbnails:()=>({}),
  createLetterCenterStore:()=>({
   list:async()=>[row],resolve:async()=>({body:text}),touch:nothing,
   async recordSave(key,raw,time,prior,commit){commit({id:'r-current',version:'second'})},
   status:()=>({persistent:true,issues:[]})
  }),
  mountLetterCenter:()=>{
   search = new Element();
   return {update:nothing,destroy(){search.isConnected=false}};
  },
  letterFinishWrites:async()=>'',
  pending:false,activeSaves:0,wordSession:{},filing:{},proofCenter:{},pdfPosition:null,
  previewSync:{flush:nothing},photoDrafts:{},revision:0,projectUI:{active:false},
  zoom:nothing,ready:()=>true,openValidatedDraft:d=>{field.value=d.body;return true},
  letterPersonal:{cancelReview(){reviewCancels++}},
  letterCompletionPolicy:{hasKind:()=>true,resolveInline:()=>null,validSuffix:()=>true},
  letterFormFields:{owns:el=>el===field,contextFor:()=>({kind:row.kind,title:false,heading:''})},
  webkit:{messageHandlers:{letterSemantic:{postMessage(message) {
   calls.push(message);
   if (message.action==='suggest') return new Promise(resolve=>{resolveOffer=resolve});
   return true;
  }}}}
 });
 ctx.window = ctx;
 const templates = {
  laCenterView:()=>vm.runInContext(source('document-center/home'),ctx),
  laEditorView:()=>{
   for (const part of ['inline-completion','semantic-completion','document-center/session'])
    vm.runInContext(source(part),ctx);
  }
 };
 templates.laEditorView.getElementById = ()=>null;
 doc.getElementById = id => id==='documentRoot'?root:templates[id]?
  {content:templates[id],remove(){delete templates[id]}}:null;
 doc.importNode = content=>content;
 const prefs = {languages:{'zh-Hans-CN':['中文','zh']},aliases:{},counts:[]};
 vm.runInContext(source('document-center/strings'),ctx);
 vm.runInContext(source('document-center/launch').replace('/*CENTER_LANGUAGES*/null',JSON.stringify(prefs)),ctx);
 await settle();
 const route = ctx.letterDocumentCenter;
 assert.equal(route.state().loaded,false);
 assert.equal(ctx.letterCompletion,undefined);
 assert.equal(await route.action('open',row.id),true);
 assert.equal(back.title,'返回文档中心');
 field.focus();
 const bridge = ctx.letterSemanticCompletion, engine = ctx.letterCompletion;
 const token = bridge.registration();
 assert.equal(bridge.setReady(true,token),token);
 // A composition starting while a write is in progress must also veto leaving.
 const leaving = route.home();
 emit('compositionstart',field);
 assert.equal(await leaving,false);
 assert.equal(await route.home(),false);
 assert.equal(reviewCancels,0);
 emit('compositionend',field);
 const fallback = engine.nativeFallback();
 fallback(field,text.length,64,()=>true,word=>delivered.push(word));
 assert.deepEqual(calls.map(c=>c.action),['suggest']);
 assert.equal(await route.home(),true);
 assert.deepEqual(calls.map(c=>c.action),['suggest','cancel']);
 assert.equal(calls[0].id,calls[1].id);
 assert.equal(reviewCancels,1);
 assert.equal(surface.has('data-la-resumed'),false,'ordinary web sessions retain default page visibility');
 hostClasses.add('macOffice');
 await route.action('resume');
 resolveOffer('维护计划');
 await settle();
 assert.deepEqual(delivered,[]);
 assert.equal(field.value,text);
 // Direct prediction is a separate grant and must invalidate stale callbacks,
 // even when a different draft has exactly the same text and caret position.
 assert.equal(bridge.beginPrediction(token),token);
 const prior = engine.nativePredictor();
 assert.equal(prior(field,text.length).prefix,text);
 assert.equal(await route.home(),true);
 assert.equal(surface.get('data-la-resumed'),'','the native Mac surface must repaint on resume');
 assert.equal(await route.action('open',row.id),true);
 assert.equal(prior(field,text.length),null);
 assert.equal(engine.nativePredictor()(field,text.length).prefix,text);
 assert.equal(field.value,text);
 assert.equal(await route.home(),true);
 // A search box may be removed mid-composition without compositionend.
 const disposed = search;
 emit('compositionstart',search);
 await route.action('resume');
 assert.equal(route.state().home,false);
 assert.equal(disposed.isConnected,false);
 assert.equal(await route.home(),true,'discarded center search must not lock the active editor');
 await route.action('resume');
 emit('compositionstart',field);
 emit('compositionend',disposed);
 assert.equal(await route.home(),false,'a late search event cannot settle an editor composition');
 emit('compositionend',field);
 assert.equal(await route.home(),true);
 // Same text alone must never turn a different file into a resume. Model a
 // declined replacement, and then a genuine save made by this live writer.
 let replacements=0;
 const draft={body:text};
 Object.assign(ctx,{
  revision:1,savedRevision:1,letterWrite:null,unopenedRecovery:false,
  getDraft:()=>draft,openValidatedDraft(){replacements++;return false}
 });
 ctx.projectUI.kind=row.kind;
 Object.assign(ctx.photoDrafts,{active:()=>null,checkWriter:nothing,ownsPhoto:()=>false});
 assert.equal(await route.action('open',row.id),false,'a shelf copy still requires confirmation');
 route.saved('slot',JSON.stringify(draft));
 row.source='recovery';row.id='another-slot';
 assert.equal(await route.action('open',row.id),false,'different slot');
 row.id='r-current';row.version='other';
 assert.equal(await route.action('open',row.id),false,'different version');
 row.version='second';ctx.savedRevision=0;
 assert.equal(await route.action('open',row.id),false,'unsaved edit');
 ctx.savedRevision=1;draft.body+='甲';
 assert.equal(await route.action('open',row.id),false,'changed payload');
 assert.equal(replacements,5);
 draft.body=text;
 assert.equal(await route.action('open',row.id),true);
 assert.equal(replacements,5);
 console.log('PASS synthetic center IME, stale response, same-text replacement and warm return');
}
run().catch(error=>{console.error(error);process.exitCode=1});
